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

import { checkPath, hash, key, parent, under, type Disk, type Data, type Edit } from "./filesystem";

export type Change = Edit & { before: string | null; after: string | null; bytes: number };
export type Snapshot = Change & { original: Data };
export type Backup = { id: string; name: string; scope: string; time: number; items: Snapshot[] };
export type Status = { id: string; done: number; state: "writing" | "complete" | "stopped"; error?: string };
export const sensitive = (p: string) =>
    /^(RADIO|MODELS|FIRMWARE|SCRIPTS|WIDGETS)(\/|$)|^edgetx\.sdcard\.version$/i.test(p);
export async function plan(disk: Disk, edits: Edit[], existing: Change[] = []) {
    const changes = new Map(existing.map((e) => [key(e.path), e]));
    const explicit = new Set<string>();
    async function add(edit: Edit, implicit = false) {
        const { path, data } = edit;
        checkPath(path);
        if (!under(path, disk.scope) || key(path) === key(disk.scope)) throw Error(`目标超出可写范围 ${path}`);
        const id = key(path);
        if (!implicit && explicit.has(id)) throw Error(`批量操作目标重复 ${path}`);
        if (!implicit) explicit.add(id);
        const previous = changes.get(id);
        if (previous) {
            if (data === "dir" && previous.data === "dir") return;
            throw Error(`请先移除同路径的待修改项 ${path}`);
        }
        const dir = parent(path);
        if (dir && key(dir) !== key(disk.scope) && data !== null) await add({ path: dir, data: "dir" }, true);
        const old = await disk.read(path);
        if (old !== null && data !== null && (old === "dir") !== (data === "dir"))
            throw Error(`文件与目录冲突 ${path}`);
        const before = await hash(old),
            after = await hash(data);
        if (before !== after) changes.set(id, { path, data, before, after, bytes: old instanceof Blob ? old.size : 0 });
    }
    for (const edit of edits) await add(edit);
    const list = [...changes.values()];
    for (const e of list) {
        for (let d = parent(e.path); d; d = parent(d)) {
            const p = changes.get(key(d));
            if (p && p.data !== "dir" && e.data !== null) throw Error(`目录操作冲突 ${d}`);
        }
    }
    return list.sort((a, b) =>
        a.data === null
            ? b.data === null
                ? b.path.length - a.path.length
                : 1
            : b.data === null
              ? -1
              : a.path.length - b.path.length,
    );
}
let database: Promise<IDBDatabase> | undefined;
function db() {
    return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("edgetx-backup", 1);
        req.onupgradeneeded = () => {
            for (const name of ["backups", "progress"]) req.result.createObjectStore(name, { keyPath: "id" });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    }));
}
async function request<T>(table: string, fn: (store: IDBObjectStore) => IDBRequest<T>, write = false) {
    const connection = await db();
    return new Promise<T>((resolve, reject) => {
        const tx = connection.transaction(table, write ? "readwrite" : "readonly");
        const op = fn(tx.objectStore(table));
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(tx.error ?? Error("本地备份存储不可用"));
    });
}
export const historyList = () => request<Backup[]>("backups", (s) => s.getAll());
export const progressList = () => request<Status[]>("progress", (s) => s.getAll());
export async function forget(id: string) {
    await request("backups", (s) => s.delete(id), true);
    await request("progress", (s) => s.delete(id), true);
}
export const journal = {
    async save(b: Backup) {
        await request("backups", (s) => s.add(b), true);
        const copy = await request<Backup>("backups", (s) => s.get(b.id));
        if (copy.items.length !== b.items.length) throw Error("备份数量异常");
        for (const [i, item] of copy.items.entries())
            if (item.path !== b.items[i].path || (await hash(item.original)) !== b.items[i].before)
                throw Error(`备份校验失败 ${item.path}`);
    },
    async record(p: Status) {
        await request("progress", (s) => s.put(p), true);
    },
};
async function check(disk: Disk, c: Change) {
    const value = await disk.read(c.path);
    if ((await hash(value)) !== c.before) throw Error(`原文件已发生变化，请重新扫描 ${c.path}`);
    return value;
}
export async function apply(disk: Disk, items: Change[], report: (s: string) => void, log = journal) {
    const id = crypto.randomUUID();
    const snapshots: Snapshot[] = [];
    for (const c of items) {
        report(`备份 ${c.path}`);
        const old = await check(disk, c);
        // Files returned by a handle become unreadable when the underlying file changes.
        const original = old instanceof Blob ? new Blob([await old.arrayBuffer()]) : old;
        snapshots.push({ ...c, data: null, original });
    }
    await log.save({ id, scope: disk.scope, name: disk.name, time: Date.now(), items: snapshots });
    let done = 0;
    try {
        await log.record({ id, done, state: "writing" });
        for (const c of items) {
            report(`写入 ${done + 1} / ${items.length} · ${c.path}`);
            await check(disk, c);
            await disk.put(c.path, c.data);
            if ((await hash(await disk.read(c.path))) !== c.after) throw Error(`回读校验失败 ${c.path}`);
            done++;
            await log.record({ id, done, state: done === items.length ? "complete" : "writing" });
        }
    } catch (e) {
        const error = String(e);
        await log.record({ id, done, state: "stopped", error }).catch(() => {});
        throw Error(`已完成 ${done} / ${items.length}，请检查备份记录。${error}`);
    }
}
export async function restore(disk: Disk, b: Backup, only?: string) {
    if (key(b.scope) !== key(disk.scope)) throw Error("请重新选择备份时授权的目录范围");
    const edits: Edit[] = [];
    for (const c of b.items) {
        if (only && key(only) !== key(c.path)) continue;
        if ((await hash(c.original)) !== c.before) throw Error(`备份损坏 ${c.path}`);
        const current = await hash(await disk.read(c.path));
        if (current === c.before) continue;
        if (current !== c.after) throw Error(`恢复冲突，请先导出备份单独处理 ${c.path}`);
        edits.push({ path: c.path, data: c.original });
    }
    return edits;
}
