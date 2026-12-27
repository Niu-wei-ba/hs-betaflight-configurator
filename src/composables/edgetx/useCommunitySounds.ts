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

import { onUnmounted, ref } from "vue";
import { hash, download } from "@/js/edgetx/filesystem";
import { remote } from "./useCatalog";
import packs from "@/js/edgetx/communityPacks.json";
import type { useRadio } from "@/stores/edgetx/device";

type Pack = (typeof packs)[number];
const endpoint = "https://bf.hs-fpv.com/edgetx-voices/v1/";
export function packTitle(pack: Pack) {
    return pack.name.endsWith("语音包") ? pack.name : `${pack.name}语音包`;
}
export async function fetchSoundAsset(asset: Pack["archive"], ext: "wav" | "zip", signal: AbortSignal, viaCos = false) {
    const { sha256, bytes } = asset;
    if (
        !/^[a-f0-9]{64}$/.test(sha256) ||
        !Number.isSafeInteger(bytes) ||
        bytes <= 0 ||
        bytes > (ext === "wav" ? 512 * 1024 : 16 * 1024 * 1024)
    )
        throw Error("语音包清单异常");
    const filename = `${sha256}.${ext}`;
    const res = await fetch(viaCos ? remote(`voices/v1/${filename}`) : endpoint + filename, {
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "no-referrer",
        headers: viaCos ? undefined : { "X-EdgeTX-Voice": "1" },
        signal,
    });
    if (res.status === 429) throw Error("语音请求过于频繁，请稍后重试");
    if (res.status !== 200 || !res.body) throw Error("语音资源暂不可用，请稍后重试");
    const reader = res.body.getReader();
    const buffer = new Uint8Array(bytes);
    let offset = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (offset + value.length > bytes) throw Error("语音资源超出预期大小");
            buffer.set(value, offset);
            offset += value.length;
        }
    } finally {
        await reader.cancel().catch(() => {});
    }
    const blob = new Blob([buffer], { type: ext === "wav" ? "audio/wav" : "application/zip" });
    if (offset !== bytes || (await hash(blob)) !== sha256) throw Error("语音资源完整性校验失败，请重新下载");
    signal.throwIfAborted();
    return blob;
}

export function useCommunitySounds(r: ReturnType<typeof useRadio>) {
    const cache = new Map<string, Blob>();
    const controller = new AbortController();
    const playing = ref("");
    let player: HTMLAudioElement | undefined;
    function stop() {
        if (!player) return;
        player.onended = player.onerror = null;
        player.pause();
        URL.revokeObjectURL(player.src);
        player = undefined;
        playing.value = "";
    }
    onUnmounted(() => {
        controller.abort();
        stop();
        cache.clear();
    });
    async function load(pack: Pack, preview: boolean) {
        const asset = preview ? pack.preview : pack.archive;
        const blob =
            cache.get(asset.sha256) ??
            (await fetchSoundAsset(
                asset,
                preview ? "wav" : "zip",
                AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
                pack.cos,
            ));
        controller.signal.throwIfAborted();
        cache.set(asset.sha256, blob);
        return blob;
    }
    function preview(pack: Pack) {
        const same = playing.value === pack.id;
        stop();
        if (same) return;
        void r.run(
            `加载${pack.name}试听…`,
            async () => {
                const blob = await load(pack, true);
                player = new Audio(URL.createObjectURL(blob));
                playing.value = pack.id;
                player.onended = stop;
                player.onerror = stop;
                try {
                    await player.play();
                } catch {
                    stop();
                    throw Error("无法播放试听，请重新点击试听");
                }
            },
            false,
        );
    }
    function archive(pack: Pack, install: boolean) {
        stop();
        void r.run(`下载并校验 ${pack.name}…`, async () => {
            const blob = await load(pack, false);
            if (install) await r.ingest(blob);
            else download(blob, `${packTitle(pack)}.zip`);
        });
    }
    return { packs, playing, preview, archive };
}
