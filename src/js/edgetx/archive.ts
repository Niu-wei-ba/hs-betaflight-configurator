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

import { BlobReader, BlobWriter, ZipReader, ZipWriter } from "@zip.js/zip.js";
import { zipSync } from "fflate";
import { checkPath, download, key, leaf, type Edit } from "./filesystem";
import { metadata, pngSize, wavInfo } from "./profiles";

const max = 512 * 1024 * 1024;
export async function unpack(blob: Blob, keepHidden = false) {
    if (blob.size > max) throw Error("ZIP 超过 512 MB，请解压后按目录导入");
    const reader = new ZipReader(new BlobReader(blob), { filenameValidation: "strict", checkSignature: true });
    const output: Edit[] = [];
    let total = 0;
    const seen = new Set<string>();
    try {
        for await (const e of reader.getEntriesGenerator()) {
            const path = checkPath(e.filename.replace(/\/$/, ""));
            total += e.uncompressedSize;
            if (
                e.encrypted ||
                ((e.unixMode ?? 0) & 0o170000) === 0o120000 ||
                seen.has(key(path)) ||
                seen.size >= 20000 ||
                total > max ||
                e.uncompressedSize > Math.max(1048576, e.compressedSize * 300)
            )
                throw Error(`压缩包重复、超限或包含不受支持的条目 ${path}`);
            seen.add(key(path));
            if (!keepHidden && (path.startsWith("__MACOSX/") || leaf(path).startsWith("."))) continue;
            if (e.directory) {
                output.push({ path, data: "dir" });
                continue;
            }
            const data = await e.getData(new BlobWriter(), {
                onprogress(n) {
                    if (n > e.uncompressedSize) throw Error("解压大小异常");
                },
            });
            if (data.size !== e.uncompressedSize) throw Error(`解压大小异常 ${path}`);
            output.push({ path, data });
        }
    } finally {
        await reader.close();
    }
    return output;
}
export function fromFiles(files: File[], stripRoot = false): Edit[] {
    return files.map((data) => ({
        path: checkPath(
            stripRoot && data.webkitRelativePath
                ? data.webkitRelativePath.split("/").slice(1).join("/")
                : data.webkitRelativePath || data.name,
        ),
        data,
    }));
}
export async function packageGroups(edits: Edit[]) {
    const groups = new Map<string, Edit[]>();
    const ids = new Set<string>();
    const files = edits.filter((e) => e.data instanceof Blob && !leaf(e.path).startsWith("."));
    const themeRoot = files.find((e) => /^[^/]+\/theme\.yml$/i.test(e.path))?.path.split("/")[0];
    for (const e of files) {
        const data = e.data as Blob;
        let path = checkPath(e.path);
        const parts = path.split("/");
        if (/^(SOUNDS|THEMES)$/i.test(parts[1]) && !/^(SOUNDS|THEMES)$/i.test(parts[0]))
            path = parts.slice(1).join("/");
        else if (parts[0] === themeRoot) path = `THEMES/${path}`;
        else if (/^[a-z]{2}$/i.test(parts[0]) && /\.wav$/i.test(path)) path = `SOUNDS/${path}`;
        if (ids.has(key(path))) throw Error(`资源路径重复 ${path}`);
        ids.add(key(path));
        const audio = /^SOUNDS\/[a-z]{2}\/(.+\/)?[^/]+\.wav$/i.test(path);
        const theme = /^THEMES\/[^/]+\/(theme\.yml|[^/]+\.(png|txt|wav))$/i.test(path);
        if (!audio && !theme) throw Error(`不允许自动安装此文件 ${path}`);
        if (/\.wav$/i.test(path) && !wavInfo(new DataView(await data.slice(0, 4096).arrayBuffer()), data.size)?.valid)
            throw Error(`音频格式不兼容 ${path}`);
        if (/\.png$/i.test(path) && !pngSize(new DataView(await data.slice(0, 24).arrayBuffer())))
            throw Error(`图片格式不兼容 ${path}`);
        if (/\.yml$/i.test(path)) await metadata(data);
        const group = path.split("/").slice(0, 2).join("/");
        if (!groups.has(group)) groups.set(group, []);
        groups.get(group)!.push({ path, data });
    }
    if (!groups.size) throw Error("未发现语音或主题资源");
    for (const [name, items] of groups)
        if (
            /^themes\//i.test(name) &&
            !items.some((i) => /\/theme\.yml$/i.test(i.path)) &&
            key(name) !== "themes/edgetx"
        )
            throw Error(`缺少 theme.yml ${name}`);
    return groups;
}
export async function exportZip(
    name: string,
    source: () => Promise<Edit[]>,
    stream = false,
    destination?: FileSystemFileHandle,
) {
    const pick = (
        window as Window & { showSaveFilePicker?: (o: { suggestedName: string }) => Promise<FileSystemFileHandle> }
    ).showSaveFilePicker;
    const handle = destination ?? (stream && pick ? await pick.call(window, { suggestedName: name }) : null);
    const entries = (await source()).filter((e) => e.data !== null);
    if (!entries.length) throw Error("没有可导出的文件");
    const total = entries.reduce((n, e) => n + (e.data instanceof Blob ? e.data.size : 0), 0);
    if (!handle && total < 4 * 1024 * 1024) {
        const all: Record<string, Uint8Array> = Object.create(null);
        for (const { path, data } of entries)
            all[checkPath(path) + (data === "dir" ? "/" : "")] =
                data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : new Uint8Array();
        download(new Blob([new Uint8Array(zipSync(all, { level: 0 }))], { type: "application/zip" }), name);
        return;
    }
    if (!handle && total > max) throw Error("请使用桌面 Chrome 或 Edge 流式导出大文件");
    const out = await handle?.createWritable();
    const zip = new ZipWriter(out ?? new BlobWriter("application/zip"), {
        level: 0,
        ...(out ? { preventClose: true } : {}),
    });
    try {
        for (const { path, data } of entries)
            await zip.add(checkPath(path), data instanceof Blob ? new BlobReader(data) : undefined, {
                directory: data === "dir",
            });
        const result = await zip.close();
        if (out) await out.close();
        else download(result as Blob, name);
    } catch (e) {
        await out?.abort().catch(() => {});
        throw e;
    }
}
