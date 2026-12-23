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

import { remote } from "@/composables/edgetx/useCatalog";
import { hash } from "../filesystem";
import { assetPath, catalog, catalogPath, verifiedCatalog, type ScriptEntry, type ScriptFile } from "./catalog";
import publicKey from "./public.json";
import wingman from "./wingman/index.json";
import hs from "./hsfind/index.json";
import telemetry from "./hsfind/telemetry.lua?raw";
import widget from "./hsfind/widget.lua?raw";

export const builtins = catalog([hs, wingman]);
export const bundled = builtins[0];
const wingFiles = import.meta.glob<string>(["./wingman/*.lua", "./wingman/*.txt"], {
    query: "?raw",
    import: "default",
});
const wingMedia = import.meta.glob<string>("./wingman/*.{png,wav}", { query: "?inline", import: "default" });
export async function wingAsset(name: string) {
    const id = `./wingman/${name}`;
    if (Object.hasOwn(wingFiles, id)) return new Blob([await wingFiles[id]()]);
    if (!Object.hasOwn(wingMedia, id)) throw Error(`资源缺失 ${name}`);
    const uri = await wingMedia[id]();
    const raw = atob(uri.split(",")[1]);
    return new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], {
        type: name.endsWith(".wav") ? "audio/wav" : "image/png",
    });
}
const sources: Record<string, string> = { "telemetry.lua": telemetry, "widget.lua": widget };
const images = import.meta.glob<string>("./{hsfind,wingman}/previews/*.png", {
    query: "?inline",
    import: "default",
    eager: true,
});
export function preview(a: ScriptEntry, size: string) {
    return builtins.includes(a)
        ? images[`./${a.id}/previews/${size}.png`]
        : remote(`lua/${a.id}/${a.version}/previews/${size}.png`);
}
async function request(path: string, signal: AbortSignal) {
    const res = await fetch(remote(`lua/${path}`), {
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
        cache: "no-cache",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
    });
    if (!res.ok) throw Error("下载失败，请检查网络后重试");
    return res;
}
export async function online(signal: AbortSignal) {
    const res = await request(catalogPath, signal);
    const items = await verifiedCatalog(await res.json(), publicKey);
    return catalog([
        ...builtins.map((local) => {
            const next = items.find((item) => item.id === local.id);
            return next && next.version.localeCompare(local.version, "en", { numeric: true }) > 0 ? next : local;
        }),
        ...items.filter((item) => !builtins.some((local) => local.id === item.id)),
    ]);
}
export async function loadFile(a: ScriptEntry, f: ScriptFile, signal: AbortSignal) {
    const data =
        a === builtins[1]
            ? await wingAsset(f.source)
            : a === bundled
              ? new Blob([sources[f.source]])
              : await (await request(assetPath(a, f), signal)).blob();
    if (data.size !== f.bytes || (await hash(data)) !== f.sha256)
        throw Error(`文件完整性校验失败，已阻止安装 ${f.path}`);
    return data;
}
export function instructions(a: ScriptEntry) {
    return [
        `${a.name} v${a.version}`,
        a.license,
        a.requirements,
        ...a.variants.flatMap((v) => [v.screens.join(" / "), ...v.files.map((f) => f.path), ...v.steps]),
        ...a.guide.map((g) => `${g.title}\n${g.text}`),
    ].join("\n\n");
}
