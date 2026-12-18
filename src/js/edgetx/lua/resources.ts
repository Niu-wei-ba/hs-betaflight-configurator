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
import { assetPath, catalog, verifiedCatalog, type ScriptEntry, type ScriptFile } from "./catalog";
import publicKey from "./public.json";
import hs from "./hsfind/index.json";
import telemetry from "./hsfind/telemetry.lua?raw";
import widget from "./hsfind/widget.lua?raw";

export const bundled = catalog([hs])[0];
const sources: Record<string, string> = { "telemetry.lua": telemetry, "widget.lua": widget };
const images = import.meta.glob<string>("./hsfind/previews/*.png", {
    query: "?inline",
    import: "default",
    eager: true,
});
export function preview(a: ScriptEntry, size: string) {
    return a === bundled
        ? images[`./hsfind/previews/${size}.png`]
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
    const res = await request("catalog/index.json", signal);
    const items = await verifiedCatalog(await res.json(), publicKey);
    const next = items.find((i) => i.id === bundled.id);
    if (!next || next.version.localeCompare(bundled.version, "en", { numeric: true }) <= 0)
        return catalog([bundled, ...items.filter((i) => i.id !== bundled.id)]);
    return items;
}
export async function loadFile(a: ScriptEntry, f: ScriptFile, signal: AbortSignal) {
    const data = a === bundled ? new Blob([sources[f.source]]) : await (await request(assetPath(a, f), signal)).blob();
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
