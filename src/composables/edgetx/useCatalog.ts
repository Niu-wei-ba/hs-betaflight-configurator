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

import { ref, onUnmounted } from "vue";
import { hash } from "@/js/edgetx/filesystem";
const cdn = "https://download.hs-fpv.com/edgetx/";
export type Asset = {
    id: string;
    version: string;
    name: string;
    official: string;
    author: string;
    path?: string;
    preview?: string;
    sha256?: string;
    bytes?: number;
    sizes?: string[];
    license?: string;
    source?: string;
};
export const remote = (path: string) => {
    if (!/^[a-z0-9_./-]+$/i.test(path) || path.includes("..") || path.startsWith("/")) throw Error("无效资源路径");
    return cdn + path;
};
export function useCatalog() {
    const sounds = ref<Asset[]>([]),
        themes = ref<Asset[]>([]);
    const controller = new AbortController();
    onUnmounted(() => controller.abort());
    async function get(path: string) {
        const res = await fetch(remote(path), {
            credentials: "omit",
            referrerPolicy: "no-referrer",
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
        });
        if (!res.ok) throw Error("资源暂不可用，请从官方源下载后导入。");
        return res;
    }
    async function reload() {
        const catalog = (await (await get("catalog/index.json")).json()) as { sounds: Asset[]; themes: Asset[] };
        for (const a of [...catalog.sounds, ...catalog.themes]) {
            if (
                !a.official.startsWith("https://github.com/EdgeTX/") ||
                (a.source && !a.source.startsWith("https://github.com/EdgeTX/"))
            )
                throw Error("资源来源异常");
            for (const path of [a.path, a.preview, a.license]) if (path) remote(path);
        }
        sounds.value = catalog.sounds;
        themes.value = catalog.themes;
    }
    async function fetchAsset(a: Asset) {
        if (!a.path || !a.sha256 || !a.bytes || a.bytes > 150e6) throw Error("此资源请使用官方源下载");
        const data = await (await get(a.path)).blob();
        if (data.size !== a.bytes || (await hash(data)) !== a.sha256) throw Error("文件完整性校验失败，已阻止安装。");
        return data;
    }
    return { sounds, themes, reload, fetchAsset };
}
