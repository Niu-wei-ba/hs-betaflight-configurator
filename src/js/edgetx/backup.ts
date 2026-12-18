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

import { exportZip, unpack } from "./archive";
import { checkPath, hash, key, type Edit } from "./filesystem";
import type { Backup, Snapshot } from "./changes";

const manifest = ".edgetx-restore.json";
export function backupFiles(b: Backup): Edit[] {
    const files: Edit[] = [];
    const items = b.items.map(({ path, before, after, bytes, original }) => {
        if (key(path.split("/")[0]) === manifest) throw Error("路径与恢复清单冲突");
        if (original !== null) files.push({ path, data: original });
        return { path, before, after, bytes };
    });
    files.push({ path: manifest, data: new Blob([JSON.stringify({ ...b, items })]) });
    return files;
}
export async function readBackup(files: Edit[]): Promise<Backup | undefined> {
    const index = files.find((e) => e.path === manifest);
    if (!index) return;
    const invalid = () => Error("备份清单或文件校验失败");
    if (!(index.data instanceof Blob) || index.data.size > 16 * 1024 * 1024) throw invalid();
    const b = JSON.parse(await index.data.text()) as Backup;
    if (!Array.isArray(b.items) || b.items.length > 20000 || typeof b.name !== "string" || typeof b.scope !== "string")
        throw invalid();
    const contents = new Map(files.map((e) => [e.path, e.data]));
    const seen = new Set<string>();
    const items: Snapshot[] = [];
    for (const { path, before, after, bytes } of b.items) {
        const id = key(checkPath(path));
        const original = contents.get(path) ?? null;
        if (
            seen.has(id) ||
            id === manifest ||
            (await hash(original)) !== before ||
            !(after === null || after === "dir" || (typeof after === "string" && /^[a-f0-9]{64}$/.test(after)))
        )
            throw invalid();
        seen.add(id);
        items.push({ path, before, after, bytes, original, data: null });
    }
    return { ...b, items };
}
export async function saveBackup(b: Backup, dest: FileSystemFileHandle, report: (s: string, n: number) => void) {
    report("正在保存备份 ZIP，请勿断开设备", 25);
    await exportZip(dest.name, async () => backupFiles(b), true, dest);
    report("正在回读并校验备份，尚未写卡", 40);
    const copy = await readBackup(await unpack(await dest.getFile(), true));
    if (
        !copy ||
        copy.id !== b.id ||
        copy.items.length !== b.items.length ||
        copy.items.some(
            (e, i) => e.path !== b.items[i].path || e.before !== b.items[i].before || e.after !== b.items[i].after,
        )
    )
        throw Error("备份校验失败，已停止写入");
}
