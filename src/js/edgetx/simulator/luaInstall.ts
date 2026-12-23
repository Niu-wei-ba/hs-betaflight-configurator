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

import type { Change } from "../changes";
import { hash, key, leaf, parent, type Disk, type Edit } from "../filesystem";
import { catalog, type ScriptEntry, type Variant } from "../lua/catalog";
import { prepareScript, variantFor } from "../lua/installer";
import { loadFile } from "../lua/resources";
import { simulatorDisk } from "./virtualCard";
import { luaPath, radios, type RadioModel } from "./radio";

type Progress = (label: string, percent: number) => void;

export function simulatorVariant(entry: ScriptEntry, model: RadioModel): Variant | undefined {
    if (!Object.hasOwn(radios, model)) return;
    const { width, height } = radios[model];
    const variant = variantFor(entry, `${width}x${height}`);
    if (!variant) return;
    const { type } = variant;
    if (type === "WIDGETS") return model === "tx16s" ? variant : undefined;
    if (type !== "TOOLS" && !(model === "gx12" && type === "TELEMETRY")) return;
    const main = variant.files.some(({ path }) => {
        if (parent(path) !== `SCRIPTS/${type}` || !path.endsWith(".lua")) return false;
        try {
            return luaPath(leaf(path), type, model) === `/${path}`;
        } catch {
            return false;
        }
    });
    return main ? variant : undefined;
}

// OPFS distinguishes case, while the radio treats two spellings as one SD card path.
async function caseConflicts(disk: Disk, variant: Variant, logs: boolean) {
    const expected = new Map<string, string>();
    const dirs = new Set([""]);
    function include(path: string) {
        for (let p = path; p; p = parent(p)) {
            const spelling = expected.get(key(p));
            if (spelling && spelling !== p) throw Error(`脚本目录大小写冲突 · ${p}`);
            expected.set(key(p), p);
            dirs.add(parent(p));
        }
    }
    if (logs) include("LOGS");
    for (const { path } of variant.files) {
        include(path);
        if (/\.lua$/i.test(path)) include(`${path}c`);
    }

    const removals: Change[] = [];
    for (const dir of dirs) {
        if (dir && (await disk.read(dir)) !== "dir") continue;
        for (const { path, dir: isFolder, size } of await disk.list(dir)) {
            const target = expected.get(key(path));
            if (!target || target === path) continue;
            if (isFolder || dirs.has(target) || target === "LOGS") throw Error(`虚拟卡目录大小写冲突 · ${path}`);
            if (variant.bundle) throw Error(`虚拟卡安装包文件大小写冲突 · ${path}`);
            if (size > 32 * 1024 * 1024) throw Error(`虚拟卡同名文件过大 · ${path}`);
            const before = await hash(await disk.read(path));
            removals.push({ path, before, after: null, bytes: size, data: null });
        }
    }
    return removals;
}

async function writeChanges(disk: Disk, changes: Change[], signal: AbortSignal, report: Progress) {
    const undo: Edit[] = [];
    if (changes.reduce((n, c) => n + c.bytes, 0) > 64 * 1024 * 1024)
        throw Error("虚拟卡上需要替换的文件过大，已取消安装。");
    try {
        for (const [index, change] of changes.entries()) {
            signal.throwIfAborted();
            const { path, before, after, data } = change;
            const previous = await disk.read(path);
            if ((await hash(previous)) !== before) throw Error(`虚拟卡文件已变化 · ${path}`);
            // OPFS File objects become stale after createWritable().close().
            const original = previous instanceof Blob ? new Blob([await previous.arrayBuffer()]) : previous;
            signal.throwIfAborted();
            undo.push({ path, data: original });
            await disk.put(path, data);
            if ((await hash(await disk.read(path))) !== after) throw Error(`虚拟卡回读校验失败 · ${path}`);
            report(
                `写入并校验虚拟卡 ${index + 1} / ${changes.length}`,
                50 + Math.round((50 * (index + 1)) / changes.length),
            );
        }
        signal.throwIfAborted();
    } catch (cause) {
        const failed: string[] = [];
        for (const { path, data } of undo.reverse()) {
            try {
                const expected = await hash(data);
                if ((await hash(await disk.read(path))) === expected) continue;
                await disk.put(path, data);
                if ((await hash(await disk.read(path))) !== expected) failed.push(path);
            } catch {
                failed.push(path);
            }
        }
        if (failed.length) throw Error(`安装中断，未能还原虚拟卡文件 · ${failed.join("、")}`, { cause });
        if (signal.aborted) signal.throwIfAborted();
        throw Error(`虚拟卡安装失败，已撤销本次修改。${cause instanceof Error ? cause.message : ""}`, { cause });
    }
}

// The caller holds the simulator card lock with the firmware filesystem worker stopped.
export async function installSimulatorLua(
    model: RadioModel,
    entry: ScriptEntry,
    signal: AbortSignal,
    report: Progress,
    confirmReplace: (paths: string[]) => boolean,
): Promise<Variant> {
    signal.throwIfAborted();
    catalog([entry]);
    const variant = simulatorVariant(entry, model);
    if (!variant) throw Error("此脚本暂不支持当前模拟机型。");
    const contents: Blob[] = [];
    report("正在获取脚本…", 0);
    for (const file of variant.files) {
        signal.throwIfAborted();
        contents.push(await loadFile(entry, file, signal));
        report(
            `校验脚本文件 ${contents.length} / ${variant.files.length}`,
            Math.round((45 * contents.length) / variant.files.length),
        );
    }
    signal.throwIfAborted();
    report("正在检查虚拟卡…", 50);
    const disk = await simulatorDisk(model);
    const { changes, conflicts } = await prepareScript(disk, entry, variant, [], contents);
    const aliases = await caseConflicts(disk, variant, entry.logs);
    conflicts.push(...aliases.map(({ path }) => path));
    signal.throwIfAborted();
    if (conflicts.length && !confirmReplace(conflicts))
        throw new DOMException("已取消替换虚拟卡上的同名文件。", "AbortError");

    const pending = changes.filter((c) => c.before !== c.after).concat(aliases);
    await writeChanges(disk, pending, signal, report);
    if (!pending.length) report("虚拟卡上的文件已是最新版本", 100);
    return variant;
}
