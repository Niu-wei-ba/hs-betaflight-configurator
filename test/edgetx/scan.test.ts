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
import { describe, expect, it, vi } from "vitest";
import { Imported, type Edit } from "@/js/edgetx/filesystem";
import { scan, updateScan } from "@/js/edgetx/profiles";
import { encode } from "@/js/edgetx/audio";

const hello = "SOUNDS/cn/SYSTEM/hello.wav";
const valid = encode(new Float32Array(100), 16000, 100, 0, 0).blob;
const broken = new Blob(["invalid"]);
const splash = "IMAGES/splash.png";
const png = new Blob([new Uint32Array([0x474e5089, 0x0a1a0a0d, 0x0d000000, 0x52444849, 0xe0010000, 0x40010000])]);

describe("EdgeTX refresh after verified writes", () => {
    it("does not reopen audio or traverse the card for script changes, but manual scans revalidate all 1048 tracks", async () => {
        const disk = new Imported(
            Array.from({ length: 1048 }, (_, i) => ({ path: i ? `SOUNDS/cn/${i}.wav` : hello, data: valid })),
        );
        const read = vi.spyOn(disk, "read"),
            list = vi.spyOn(disk, "list"),
            progress = vi.fn();
        const initial = await scan(disk);
        expect(read).toHaveBeenCalledTimes(1048);
        read.mockClear();
        list.mockClear();
        const installed = await updateScan(
            disk,
            initial,
            [
                { path: "SCRIPTS", data: "dir" },
                { path: "SCRIPTS/TELEMETRY/HSFind.lua", data: new Blob(["lua"]) },
                { path: "LOGS", data: "dir" },
            ],
            progress,
        );
        const removed = await updateScan(
            disk,
            installed,
            [{ path: "SCRIPTS/TELEMETRY/HSFind.lua", data: null }],
            progress,
        );
        expect(removed.audio).toBe(initial.audio);
        expect(removed.entries.map((e) => e.path)).toContain("LOGS");
        expect(progress).not.toHaveBeenCalled();
        expect(read).not.toHaveBeenCalled();
        expect(list).not.toHaveBeenCalled();
        await scan(disk);
        expect(read).toHaveBeenCalledTimes(1048);
    });
    it("uses only the changed headers, even for equal-sized replacements and case-insensitive paths", async () => {
        const invalid = new Blob([new Uint8Array(valid.size)]);
        const disk = new Imported([
            { path: hello, data: invalid },
            { path: "SOUNDS/cn/a.wav", data: broken },
            { path: "SOUNDS/cn/b.wav", data: valid },
        ]);
        const initial = await scan(disk);
        const report = vi.fn(),
            read = vi.spyOn(disk, "read");
        const fixed = await updateScan(disk, initial, [{ path: hello.toUpperCase(), data: valid }], report);
        expect(fixed.warnings).toEqual(["音频格式异常 SOUNDS/cn/a.wav"]);
        expect(initial.warnings).toHaveLength(2);
        expect(report).toHaveBeenLastCalledWith("检查语音", 1, 1);
        report.mockClear();
        const deleted = await updateScan(disk, fixed, [{ path: hello, data: null }], report);
        expect(deleted.warnings).toContain("cn 缺少开机语音");
        expect(report).not.toHaveBeenCalled();
        const batch = await updateScan(
            disk,
            deleted,
            [
                { path: hello, data: valid },
                { path: "SOUNDS/cn/a.wav", data: valid },
            ],
            report,
        );
        expect(batch.warnings).toEqual([]);
        expect(report).toHaveBeenLastCalledWith("检查语音", 2, 2);
        expect(read).not.toHaveBeenCalled();
    });
    it("keeps unrelated image hints and warnings and removes obsolete entries after a language move", async () => {
        const disk = new Imported([
            { path: hello, data: valid },
            { path: splash, data: png },
            { path: "RADIO/radio.yml", data: new Blob(["board: GX12\nttsLanguage: en"]) },
        ]);
        const initial = await scan(disk);
        expect(initial.conflict).toBe(true);
        const read = vi.spyOn(disk, "read");
        const moved = await updateScan(disk, initial, [
            { path: "SOUNDS/en", data: "dir" },
            { path: "SOUNDS/en/SYSTEM", data: "dir" },
            { path: "SOUNDS/en/SYSTEM/hello.wav", data: valid },
            ...["SOUNDS/cn/SYSTEM/hello.wav", "SOUNDS/cn/SYSTEM", "SOUNDS/cn"].map((path) => ({ path, data: null })),
        ]);
        expect(moved).toMatchObject({ language: "en", languages: ["en"], conflict: true });
        const report = vi.fn();
        const replaced = await updateScan(disk, moved, [{ path: splash, data: broken }], report);
        expect(replaced).toMatchObject({ hint: "128x64", warnings: [`图片尺寸异常 ${splash}`] });
        expect(report).not.toHaveBeenCalled();
        expect(read).not.toHaveBeenCalled();
    });
    it("updates only the changed theme and invalidates active radio settings", async () => {
        const radio = "RADIO/radio.yml",
            theme = "THEMES/A/theme.yml";
        const base: Edit[] = [
            { path: radio, data: new Blob(["selectedTheme: New"]) },
            { path: theme, data: broken },
            { path: "THEMES/B/theme.yml", data: broken },
            { path: hello, data: valid },
        ];
        const first = await scan(new Imported(base));
        const patch = { path: theme, data: new Blob(["summary:\n  name: New"]) };
        const disk = new Imported([base[0], patch, ...base.slice(2)]);
        const read = vi.spyOn(disk, "read");
        const edited = await updateScan(disk, first, [patch]);
        expect(edited.theme).toBe("A");
        expect(edited.warnings).toEqual(["B 主题配置无法读取"]);
        expect(read.mock.calls.flat().every((p) => p === theme)).toBe(true);
        const deleted = await updateScan(new Imported([patch, ...base.slice(2)]), edited, [
            { path: radio, data: null },
        ]);
        expect(deleted.theme).toBe("");
    });
});
