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

// @vitest-environment node
import { afterEach, describe, it, expect, vi } from "vitest";
import { fetchSoundAsset } from "@/composables/edgetx/useCommunitySounds";
import { voiceLabel } from "@/js/edgetx/audio";
import { hash } from "@/js/edgetx/filesystem";
import { packageGroups, unpack } from "@/js/edgetx/archive";
import packs from "@/js/edgetx/communityPacks.json";
import { readFile } from "node:fs/promises";

const asset = { sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", bytes: 3 };
const signal = new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());
describe("Chinese voice packs", () => {
    it("restricts file requests to the fixed gateway and omits credentials", async () => {
        const request = vi.fn(async () => new Response("abc"));
        vi.stubGlobal("fetch", request);
        expect(await (await fetchSoundAsset(asset, "wav", signal)).text()).toBe("abc");
        expect(request).toHaveBeenCalledWith(
            `https://bf.hs-fpv.com/edgetx-voices/v1/${asset.sha256}.wav`,
            expect.objectContaining({ credentials: "omit", redirect: "error", headers: { "X-EdgeTX-Voice": "1" } }),
        );
    });
    it.each(["abcx", "ab", "abd"])("rejects oversize, truncated and tampered content %s", async (body) => {
        vi.stubGlobal("fetch", async () => new Response(body, { headers: { "Content-Length": "3" } }));
        await expect(fetchSoundAsset(asset, "zip", signal)).rejects.toThrow(/大小|完整性/);
    });
    it("does not request paths or invalid sizes from a broken manifest", async () => {
        const request = vi.fn();
        vi.stubGlobal("fetch", request);
        for (const bad of [{ sha256: "../other" }, { bytes: 0 }, { bytes: 1e8 }])
            await expect(fetchSoundAsset({ ...asset, ...bad }, "wav", signal)).rejects.toThrow("清单");
        expect(request).not.toHaveBeenCalled();
    });
    it("respects throttling without retrying", async () => {
        const request = vi.fn(async () => new Response(null, { status: 429 }));
        vi.stubGlobal("fetch", request);
        await expect(fetchSoundAsset(asset, "wav", signal)).rejects.toThrow("频繁");
        expect(request).toHaveBeenCalledTimes(1);
    });
    it("does not release data after cancellation", async () => {
        vi.stubGlobal("fetch", async () => new Response("abc"));
        await expect(fetchSoundAsset(asset, "wav", AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
    });
    it("limits Chinese labels to the correct language and folder", () => {
        expect(voiceLabel("SOUNDS/CN/LY0019.WAV")).toContain("这就对了");
        expect(voiceLabel("SOUNDS/en/ly0019.wav")).toBe("自定义音轨");
        expect(voiceLabel("SOUNDS/cn/model/ly0019.wav")).toBe("模型专属语音");
    });
    const fixtures = process.env.EDGETX_COMMUNITY_FIXTURES;
    it.skipIf(!fixtures).each(packs)("validates every WAV and the preview of $name", async (pack) => {
        const blob = new Blob([new Uint8Array(await readFile(`${fixtures}/${pack.name}.zip`))]);
        expect(await hash(blob)).toBe(pack.archive.sha256);
        expect(blob.size).toBe(pack.archive.bytes);
        const groups = await packageGroups(await unpack(blob));
        expect([...groups.keys()]).toEqual(["SOUNDS/cn"]);
        const files = groups.get("SOUNDS/cn")!;
        expect(files).toHaveLength(pack.tracks);
        expect(files.filter((f) => f.path.includes("/SYSTEM/"))).toHaveLength(pack.system);
        const preview = files.find((f) => f.path === `SOUNDS/cn/${pack.preview.file}`)!;
        expect(await hash(preview.data)).toBe(pack.preview.sha256);
    });
});
