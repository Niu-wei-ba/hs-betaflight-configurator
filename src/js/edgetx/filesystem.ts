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

export type Entry = { path: string; dir: boolean; size: number };
export type Data = Blob | "dir" | null;
export type Edit = { path: string; data: Data };
export const leaf = (path: string) => path.split("/").pop() ?? "";
export const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const join = (a: string, b: string) => (a ? `${a}/${b}` : b);
export const key = (path: string) => path.normalize("NFC").toLowerCase();
export const under = (path: string, root: string) =>
    !root || key(path) === key(root) || key(path).startsWith(`${key(root)}/`);
export function checkPath(path: string) {
    if (
        path.length > 1024 ||
        path
            .split("/")
            .some(
                (p) =>
                    !p ||
                    p.length > 255 ||
                    /[. ]$|[\\:*?"<>|]/.test(p) ||
                    [...p].some((c) => c.charCodeAt(0) < 32) ||
                    /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p),
            )
    )
        throw Error(`无效路径 ${path}`);
    return path;
}
export const isAudioPath = (path: string) => /\.(wav|mp3|ogg|m4a|flac|aac|opus)$/i.test(path);
export function namePart(name: string) {
    if (name.includes("/")) throw Error("请输入单个文件名");
    return checkPath(name);
}
export function sizeLabel(n: number) {
    return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`;
}
export async function hash(data: Data) {
    if (!(data instanceof Blob)) return data;
    const sum = await crypto.subtle.digest("SHA-256", await data.arrayBuffer());
    return Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function download(blob: Blob, name: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = leaf(name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export interface Disk {
    name: string;
    scope: string;
    list(path: string): Promise<Entry[]>;
    read(path: string): Promise<Data>;
    put(path: string, data: Data): Promise<void>;
}
type Handle = FileSystemDirectoryHandle & {
    values(): AsyncIterable<FileSystemHandle>;
    requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
};
export const picker = () =>
    (window as Window & { showDirectoryPicker?: (o: { mode: "read" }) => Promise<Handle> }).showDirectoryPicker;
export const scopes = [
    "SOUNDS",
    "IMAGES",
    "THEMES",
    "RADIO",
    "MODELS",
    "SCRIPTS",
    "FIRMWARE",
    "WIDGETS",
    "LOGS",
    "SCREENSHOTS",
    "TEMPLATES",
    "BACKUP",
];
export class Card implements Disk {
    readonly name: string;
    readonly scope: string;
    static async open(handle: Handle) {
        // Volumes are sometimes labelled RADIO. Prefer SD card contents over the volume name.
        if (scopes.includes(handle.name.toUpperCase())) {
            let roots = 0;
            for await (const entry of handle.values()) {
                if (
                    (entry.kind === "file" && key(entry.name) === "edgetx.sdcard.version") ||
                    (entry.kind === "directory" && scopes.includes(entry.name.toUpperCase()) && ++roots >= 2)
                )
                    return new Card(handle, true);
            }
        }
        return new Card(handle, false);
    }
    private constructor(
        private root: Handle,
        full: boolean,
    ) {
        this.name = root.name;
        this.scope = full ? "" : (scopes.find((s) => key(s) === key(this.name)) ?? "");
    }
    async backupTarget() {
        const choose = window as Window & {
            showDirectoryPicker?: (o: { mode: "readwrite"; id: string }) => Promise<FileSystemDirectoryHandle>;
        };
        if (!choose.showDirectoryPicker) throw Error("当前浏览器无法选择备份目录，请导出修改 ZIP");
        const dir = await choose.showDirectoryPicker({ mode: "readwrite", id: "edgetx-backups" });
        if ((await this.root.resolve(dir)) !== null) throw Error("请将备份保存到授权目录之外的电脑文件夹");
        const name = `EdgeTX-${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomUUID().slice(0, 8)}.zip`;
        return { label: `${dir.name}/${name}`, create: () => dir.getFileHandle(name, { create: true }) };
    }
    async permission() {
        if ((await this.root.requestPermission({ mode: "readwrite" })) !== "granted")
            throw Error("未获得写入权限，可导出 ZIP。");
    }
    private async directory(path: string) {
        if (path) checkPath(path);
        if (!under(path, this.scope)) throw Error("超出授权目录");
        let handle: FileSystemDirectoryHandle = this.root;
        for (const part of path
            .split("/")
            .slice(this.scope ? 1 : 0)
            .filter(Boolean))
            handle = await handle.getDirectoryHandle(part);
        return handle as Handle;
    }
    async list(path: string) {
        const items: Entry[] = [];
        for await (const h of (await this.directory(path)).values()) {
            const dir = h.kind === "directory";
            items.push({
                path: join(path, h.name),
                dir,
                size: dir ? 0 : (await (h as FileSystemFileHandle).getFile()).size,
            });
        }
        return items;
    }
    async read(path: string): Promise<Data> {
        checkPath(path);
        if (key(path) === key(this.scope)) return "dir";
        try {
            const d = await this.directory(parent(path));
            try {
                return await (await d.getFileHandle(leaf(path))).getFile();
            } catch (e) {
                if ((e as Error).name !== "TypeMismatchError") throw e;
                await d.getDirectoryHandle(leaf(path));
                return "dir";
            }
        } catch (e) {
            if ((e as Error).name === "NotFoundError") return null;
            throw e;
        }
    }
    async put(path: string, data: Data) {
        checkPath(path);
        if (key(path) === key(this.scope)) throw Error("无法修改授权根目录");
        const d = await this.directory(parent(path)),
            name = leaf(path);
        if (data === null) return d.removeEntry(name);
        if (data === "dir") {
            await d.getDirectoryHandle(name, { create: true });
            return;
        }
        const file = await d.getFileHandle(name, { create: true });
        const stream = await file.createWritable();
        try {
            await stream.write(data);
            await stream.close();
        } catch (e) {
            await stream.abort().catch(() => {});
            throw e;
        }
    }
}

export class Imported implements Disk {
    readonly scope = "";
    readonly name = "本地副本 · 仅导出";
    private entries = new Map<string, Edit>();
    constructor(files: Edit[] = []) {
        for (const file of files) {
            checkPath(file.path);
            for (let dir = parent(file.path); dir; dir = parent(dir)) {
                if (this.entries.get(key(dir))?.data instanceof Blob) throw Error(`目录冲突 ${dir}`);
                this.entries.set(key(dir), { path: dir, data: "dir" });
            }
            const old = this.entries.get(key(file.path));
            if (old && (old.data !== "dir" || file.data !== "dir")) throw Error(`重复路径 ${file.path}`);
            this.entries.set(key(file.path), file);
        }
    }
    async list(path: string) {
        return [...this.entries.values()]
            .filter((e) => key(parent(e.path)) === key(path))
            .map((e) => ({ path: e.path, dir: e.data === "dir", size: e.data instanceof Blob ? e.data.size : 0 }));
    }
    async read(path: string) {
        return this.entries.get(key(path))?.data ?? null;
    }
    async put(): Promise<void> {
        throw Error("请导出文件后手动复制");
    }
}
export async function walk(disk: Disk, path: string, recursive = true): Promise<Entry[]> {
    const all: Entry[] = [];
    for (const entry of await disk.list(path)) {
        all.push(entry);
        if (entry.dir && recursive) all.push(...(await walk(disk, entry.path)));
    }
    return all;
}
export async function filesAt(disk: Disk, path: string): Promise<Edit[]> {
    const original = path ? await disk.read(path) : "dir";
    if (original === null) throw Error(`找不到 ${path}`);
    const edits: Edit[] = path ? [{ path, data: original }] : [];
    if (original === "dir")
        for (const e of await walk(disk, path)) {
            const data = e.dir ? "dir" : await disk.read(e.path);
            if (!data) throw Error(`文件已移除 ${e.path}`);
            edits.push({ path: e.path, data });
        }
    return edits;
}
