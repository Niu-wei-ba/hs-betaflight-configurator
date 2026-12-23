/*
 * This file is part of Betaflight.
 *
 * Betaflight is free software. You can redistribute this software
 * and/or modify this software under the terms of the GNU General
 * Public License as published by the Free Software Foundation,
 * either version 3 of the License, or (at your option) any later
 * version.
 *
 * Betaflight is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
 *
 * See the GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public
 * License along with this software.
 *
 * If not, see <http://www.gnu.org/licenses/>.
 */

import { hash, key, under, parent, type Disk, type Edit } from "../filesystem";
import { plan, type Backup, type Change } from "../changes";
import { validateFiles, type ScriptEntry, type Variant } from "./catalog";

export const variantFor = (entry: ScriptEntry, screen: string) =>
    entry.variants.find((v) => v.screens.includes(screen));
export const inScope = (disk: Disk, v: Variant) => v.files.every((f) => under(f.path, disk.scope));
const caches = (v: Variant) => v.files.filter((f) => /\.lua$/i.test(f.path)).map((f) => `${f.path}c`);
export async function inspect(disk: Disk, v: Variant) {
    validateFiles(v);
    if (!inScope(disk, v)) throw Error("请授权 SD 卡根目录或对应的脚本目录");
    const files = [];
    for (const f of v.files) {
        const data = await disk.read(f.path);
        if (data === "dir") throw Error(`目标位置存在同名目录 ${f.path}`);
        if (data && data.size > 32 * 1024 * 1024) throw Error(`同名文件过大，请在文件管理中检查 ${f.path}`);
        const actual = await hash(data);
        const old = f.history.find((h) => h.sha256 === actual);
        const conflict = !!actual && actual !== f.sha256 && !old;
        const modified =
            conflict &&
            data &&
            f.source.endsWith(".lua") &&
            (await data.slice(0, 160).text()).toLowerCase().includes("hs finder");
        files.push({ ...f, actual, old: old?.version, conflict, modified });
    }
    const missing = files.filter((f) => !f.actual).length;
    let cacheOnly = false;
    if (missing === files.length) {
        for (const path of caches(v))
            if ((await disk.read(path)) instanceof Blob) {
                cacheOnly = true;
                break;
            }
    }
    const removed =
        v.bundle &&
        !files.some(
            (f) => f.actual && /^(WIDGETS\/WINGMAN\/|SCRIPTS\/(WINGMAN\/|TELEMETRY\/WingMn\.lua))/.test(f.path),
        );
    const state = files.some((f) => f.conflict)
        ? files.some((f) => f.modified)
            ? "本地已修改"
            : "同名冲突"
        : (missing === files.length || removed) && !cacheOnly
          ? "未安装"
          : files.some((f) => f.old)
            ? "可更新"
            : missing
              ? "文件缺失"
              : "已安装";
    return { state, files, version: files.find((f) => f.old)?.old };
}
export type Installed = Awaited<ReturnType<typeof inspect>>;
export function isolated(changes: Change[], pending: Change[]) {
    for (const c of changes)
        if (pending.some((p) => under(p.path, c.path) || under(c.path, p.path)))
            throw Error(`与待修改清单冲突，请先处理 ${c.path}`);
    return changes;
}
async function cleanFolder(disk: Disk, v: Variant, edits: Edit[]) {
    if (v.type !== "WIDGETS") return;
    const dir = parent(v.files.find((f) => f.path.endsWith("/main.lua"))!.path);
    if (
        (await disk.read(dir)) === "dir" &&
        (await disk.list(dir)).every((e) => !e.dir && edits.some((d) => key(d.path) === key(e.path) && d.data === null))
    ) {
        edits.push({ path: dir, data: null });
    }
}
export async function prepareScript(
    disk: Disk,
    entry: ScriptEntry,
    v: Variant,
    pending: Change[],
    contents: Blob[] | null,
) {
    if (!entry.variants.includes(v)) throw Error("脚本与安装版本不匹配");
    if (v.bundle && entry.id !== "wingman") throw Error("无效安装包");
    const state = await inspect(disk, v);
    if (v.bundle) {
        const unknown = state.files.filter((f) => f.conflict);
        if (unknown.length) throw Error(`发现改动或未知版本，请先备份并核对 ${unknown.map((f) => f.path).join("、")}`);
    }
    const edits: Edit[] = [];
    if (contents) {
        for (const [i, f] of v.files.entries()) {
            const blob = contents[i];
            if (!blob || blob.size !== f.bytes || (await hash(blob)) !== f.sha256)
                throw Error(`脚本校验失败 ${f.path}`);
            edits.push({ path: f.path, data: blob });
        }
        if (entry.logs && !disk.scope) edits.push({ path: "LOGS", data: "dir" });
    } else {
        if (state.files.some((f) => f.conflict) || !state.files.some((f) => f.actual))
            throw Error("无法确认脚本归属，请在文件管理中核对");
        for (const f of state.files) {
            if (!f.actual) continue;
            // Shared cores and sounds can still be required by the standalone apps.
            if (v.bundle && !/^(WIDGETS\/WINGMAN\/|SCRIPTS\/(WINGMAN\/|TELEMETRY\/WingMn\.lua))/.test(f.path))
                continue;
            edits.push({ path: f.path, data: null });
        }
    }
    const extra: string[] = [];
    for (const path of caches(v)) {
        if (v.bundle && !contents && !edits.some((e) => `${e.path}c` === path)) continue;
        const data = await disk.read(path);
        if (data === "dir") throw Error(`编译缓存路径被目录占用 ${path}`);
        if (data) {
            const src = state.files.find((f) => `${f.path}c` === path);
            if (!src?.actual || src.conflict) {
                if (!contents) continue;
                extra.push(path);
            }
            edits.push({ path, data: null });
        }
    }
    if (v.bundle && extra.length) throw Error(`请核对来源不明的缓存 ${extra.join("、")}`);
    if (!contents) await cleanFolder(disk, v, edits);
    const changes = await plan(disk, edits);
    for (const [i, f] of state.files.entries()) {
        const c = changes.find((c) => c.path === f.path);
        if ((!c && contents && f.actual !== f.sha256) || (c && c.before !== f.actual))
            throw Error(`文件发生变化，请重新检查 ${f.path}`);
        if (!v.bundle && !c && contents && state.state === "已安装")
            changes.push({ path: f.path, before: f.sha256, after: f.sha256, bytes: f.bytes, data: contents[i] });
    }
    return {
        changes: isolated(changes, pending),
        conflicts: [...extra, ...state.files.filter((f) => f.conflict).map((f) => f.path)],
        state,
    };
}
export function related(b: Backup, v: Variant) {
    return b.items.some((i) => v.files.some((f) => key(f.path) === key(i.path)));
}
export async function recoverScript(disk: Disk, v: Variant, b: Backup, pending: Change[]) {
    validateFiles(v);
    if (!inScope(disk, v) || !related(b, v) || key(b.scope) !== key(disk.scope))
        throw Error("请选择当前脚本的备份和原授权范围");
    const allowed = new Set([...v.files.map((f) => f.path), ...caches(v)].map(key));
    const conflicts: string[] = [],
        edits: Edit[] = [];
    const expected = new Map<string, string | null>();
    for (const item of b.items) {
        const id = key(item.path);
        if (!allowed.has(id)) {
            if ((item.before === "dir" && !item.after) || (!item.before && item.after === "dir")) continue;
            throw Error("此备份含有其他文件，请前往备份恢复");
        }
        if (item.original === "dir" || (await hash(item.original)) !== item.before) throw Error("备份内容损坏");
        const current = await hash(await disk.read(item.path));
        if (current === "dir") throw Error(`目标位置存在目录 ${item.path}`);
        if (current === item.before) continue;
        if (current !== item.after) {
            if (v.bundle) throw Error(`文件在备份后已更改，停止恢复 ${item.path}`);
            conflicts.push(item.path);
        }
        expected.set(id, current);
        edits.push({ path: item.path, data: item.original });
    }
    if (!edits.length) throw Error("已经是备份前的状态");
    for (const path of caches(v)) {
        if (!allowed.has(key(path)) || expected.has(key(path)) || !edits.some((e) => key(`${e.path}c`) === key(path)))
            continue;
        if (b.items.some((i) => key(i.path) === key(path) && i.before)) continue;
        const current = await hash(await disk.read(path));
        if (current && current !== "dir") {
            expected.set(key(path), current);
            edits.push({ path, data: null });
            conflicts.push(path);
        }
    }
    if (b.items.some((i) => i.before === null && i.after === "dir" && v.files.some((f) => parent(f.path) === i.path)))
        await cleanFolder(disk, v, edits);
    const changes = await plan(disk, edits);
    for (const c of changes)
        if (expected.has(key(c.path)) && c.before !== expected.get(key(c.path))) throw Error("文件已变化，请重试");
    return { changes: isolated(changes, pending), conflicts };
}
