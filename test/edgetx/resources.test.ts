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
import { describe, it, expect, vi } from "vitest";
import { zipSync } from "fflate";
import { AudioConflict, apply, plan, restore, type Backup, type Status } from "@/js/edgetx/changes";
import { Card, checkPath, key, Imported, type Data, type Disk } from "@/js/edgetx/filesystem";
import { background, scan, screenOf, color, wavInfo } from "@/js/edgetx/profiles";
import { backupFiles, readBackup } from "@/js/edgetx/backup";
import { encode, track, voiceLabel } from "@/js/edgetx/audio";
import { unpack, packageGroups } from "@/js/edgetx/archive";

const bytes = (s: string) => new Blob([s]);
function drive() {
    const fs = new Map<string, Data>([
        ["radio", "dir"],
        ["radio/radio.yml", bytes("old")],
    ]);
    const disk: Disk = {
        name: "test",
        scope: "",
        list: async () => [],
        read: async (path) => fs.get(key(path)) ?? null,
        put: vi.fn(async (path: string, data: Data) => {
            fs.set(key(path), data);
        }),
    };
    const backups: Backup[] = [],
        records: Status[] = [];
    const log = {
        save: async (b: Backup) => {
            backups.push(b);
        },
        record: async (s: Status) => {
            records.push(s);
        },
    };
    return { disk, fs, backups, records, log };
}
const updates = [
    { path: "RADIO/radio.yml", data: bytes("new") },
    { path: "IMAGES/new.png", data: bytes("photo") },
];
describe("card transactions", () => {
    it("backs up every original before touching the card, then reverts additions and changes", async () => {
        const { disk, backups, records, log, fs } = drive();
        const pending = await plan(disk, updates);
        await apply(disk, pending, vi.fn(), log);
        expect(records.at(-1)).toMatchObject({ done: 3, state: "complete" });
        expect(await (fs.get("radio/radio.yml") as Blob).text()).toBe("new");
        await apply(disk, await plan(disk, await restore(disk, backups[0])), vi.fn(), log);
        expect(await (fs.get("radio/radio.yml") as Blob).text()).toBe("old");
        expect(fs.get("images")).toBeNull();
        expect(fs.get("images/new.png")).toBeNull();
    });
    it("round trips a portable backup including additions and detects corrupted originals", async () => {
        const { disk, backups, log } = drive();
        await apply(disk, await plan(disk, updates), vi.fn(), log);
        const files = backupFiles(backups[0]);
        const restored = await readBackup(files);
        expect(await restore(disk, restored!)).toContainEqual({ path: "IMAGES/new.png", data: null });
        files[0].data = bytes("broken");
        await expect(readBackup(files)).rejects.toThrow();
    });
    it("prevents partial writes when another app changes a later file", async () => {
        const { disk, log, fs } = drive(),
            pending = await plan(disk, updates);
        fs.set("radio/radio.yml", bytes("other"));
        await expect(apply(disk, pending, vi.fn(), log)).rejects.toThrow(/变化/);
        expect(disk.put).not.toHaveBeenCalled();
    });
    it("does not start when the backup quota is exhausted", async () => {
        const { disk, log } = drive();
        log.save = async () => {
            throw Error("QuotaExceeded");
        };
        await expect(apply(disk, await plan(disk, updates), vi.fn(), log)).rejects.toThrow("QuotaExceeded");
        expect(disk.put).not.toHaveBeenCalled();
    });
    it.each(["unplug", "mismatch"])("keeps source file on failed copy %s", async (reason) => {
        const { disk, log, records, fs } = drive();
        const list = await plan(disk, [
            { path: "RADIO/radio.yml", data: null },
            { path: "copy.yml", data: bytes("old") },
        ]);
        disk.put = async () => {
            if (reason === "unplug") throw Error("unplug");
            fs.set("copy.yml", bytes("bad"));
        };
        await expect(apply(disk, list, vi.fn(), log)).rejects.toThrow();
        expect(records.at(-1)).toMatchObject({ state: "stopped", done: 0 });
        expect(await (fs.get("radio/radio.yml") as Blob).text()).toBe("old");
    });
    it("previews a conflicting sound without writing and rejects stale choices", async () => {
        const { disk, fs, log, backups } = drive();
        const path = "SOUNDS/cn/SYSTEM/hello.wav";
        for (const dir of ["sounds", "sounds/cn", "sounds/cn/system"]) fs.set(dir, "dir");
        fs.set(key(path), bytes("original"));
        await apply(disk, await plan(disk, [{ path, data: bytes("first") }]), vi.fn(), log);
        fs.set(key(path), bytes("later"));
        const conflict = await restore(disk, backups[0], path).catch((e: unknown) => e);
        if (!(conflict instanceof AudioConflict)) throw Error("Expected audio conflict");
        expect(await conflict.current.text()).toBe("later");
        expect(await conflict.original.text()).toBe("original");
        const pending = await conflict.prepare(disk, []);
        expect(disk.put).toHaveBeenCalledTimes(1);
        await expect(conflict.prepare(disk, pending)).rejects.toThrow(/同路径/);
        fs.set(key(path), bytes("another edit"));
        await expect(conflict.prepare(disk, [])).rejects.toThrow(/文件已变化/);
        await expect(apply(disk, pending, vi.fn(), log)).rejects.toThrow();
        expect(disk.put).toHaveBeenCalledTimes(1);
        fs.set(key(path), bytes("later"));
        await apply(disk, pending, vi.fn(), log);
        expect(await (backups[1].items[0].original as Blob).text()).toBe("later");
        expect(await (fs.get(key(path)) as Blob).text()).toBe("original");
    });
    it("does not undo files modified since the write", async () => {
        const { disk, log, backups, fs } = drive();
        await apply(disk, await plan(disk, updates), vi.fn(), log);
        fs.set("radio/radio.yml", bytes("manual"));
        await expect(restore(disk, backups[0])).rejects.toThrow(/冲突/);
    });
    it("refuses out-of-scope targets, duplicate FAT names and file/directory conflicts", async () => {
        const { disk } = drive();
        disk.scope = "RADIO";
        await expect(plan(disk, updates)).rejects.toThrow();
        await expect(plan(disk, [updates[0], { ...updates[0], path: "radio/RADIO.YML" }])).rejects.toThrow();
        await expect(plan(disk, [{ path: "RADIO/radio.yml/foo", data: bytes("x") }])).rejects.toThrow();
    });
});
describe("media and profiles", () => {
    it.each([
        ["T15 Pro", "480x320"],
        ["TX15", "480x320"],
        ["TX16S", "480x272"],
        ["TX16S MK3", "800x480"],
        ["EL18", "320x480"],
        ["PA01", "320x240"],
        ["Boxer", "128x64"],
        ["X9D+ 2019", "212x64"],
    ])("recognizes %s", (model, expected) => {
        expect(screenOf(model)).toBe(expected);
        expect(color(expected)).toBe(!expected.endsWith("x64"));
    });
    it.each([
        ["Radio", ["edgetx.sdcard.version"], ""],
        ["RADIO", ["SOUNDS", "MODELS"], ""],
        ["RADIO", ["radio.yml"], "RADIO"],
        ["SOUNDS", ["cn", "en"], "SOUNDS"],
    ] as const)("distinguishes %s with %j from a volume label", async (name, names, expected) => {
        const handle = {
            name,
            async *values() {
                for (const part of names) yield { name: part, kind: part.includes(".") ? "file" : "directory" };
            },
        };
        const disk = await Card.open(handle as unknown as Parameters<typeof Card.open>[0]);
        expect(disk.scope).toBe(expected);
    });
    it("recognizes the GX12 board identifier and rejects contradictory screen evidence", async () => {
        const config = { path: "RADIO/radio.yml", data: bytes("board: gx12") };
        expect(await scan(new Imported([config]))).toMatchObject({ model: "GX12", hint: "128x64", conflict: false });
        const header = new Uint32Array([0x474e5089, 0x0a1a0a0d, 0x0d000000, 0x52444849, 0xe0010000, 0x40010000]);
        expect(
            await scan(new Imported([config, { path: "IMAGES/splash.png", data: new Blob([header]) }])),
        ).toMatchObject({ hint: "", conflict: true });
    });
    it("maps the default theme name from radio.yml without theme.yml", async () => {
        const disk = new Imported([
            { path: "THEMES/EdgeTX", data: "dir" },
            { path: "RADIO/radio.yml", data: bytes("selectedTheme: EdgeTX Default") },
        ]);
        expect((await scan(disk)).theme).toBe("EdgeTX");
    });
    it("rejects truncated WAV payloads even when fmt looks correct", async () => {
        const data = encode(new Float32Array(5000), 16000, 100, 0, 0).blob;
        await expect(packageGroups([{ path: "SOUNDS/cn/SYSTEM/hello.wav", data: data.slice(0, -2) }])).rejects.toThrow(
            /音频/,
        );
    });
    it("does not infer a model from bundled wallpapers, respects the actual default theme path", async () => {
        const p = "THEMES/EdgeTX/";
        const disk = new Imported(
            ["background_480x320.png", "background_480x272.png", "background.png"].map((file) => ({
                path: p + file,
                data: bytes("damaged"),
            })),
        );
        const result = await scan(disk);
        expect(result.hint).toBe("");
        expect(result.themes[0].name).toBe("EdgeTX Default");
        expect(result.warnings).toHaveLength(3);
        expect(background("EdgeTX", "480x320", result.entries)).toBe(`${p  }background_480x320.png`);
        expect(background("EdgeTX", "800x480", result.entries)).toBe(`${p  }background.png`);
    });
    it.each([
        [0.02, 100, 0.95],
        [1, 100, 0.95],
        [0.1, 50, 0.475],
        [0, 100, 0],
    ])("normalizes peak %s before applying volume %s", async (peak, volume, expected) => {
        const { blob, clipped } = encode(new Float32Array([-peak, peak]), 16000, volume, 0, 0);
        const view = new DataView(await blob.arrayBuffer());
        expect(clipped).toBe(false);
        expect(view.getInt16(44, true) / 32767).toBeCloseTo(-expected, 4);
        expect(view.getInt16(46, true) / 32767).toBeCloseTo(expected, 4);
    });
    it("uses valid mono PCM and clips rather than wrapping signed values", async () => {
        const { blob, clipped } = encode(new Float32Array([-1, 0, 1]), 32000, 150, 0, 0);
        const view = new DataView(await blob.arrayBuffer());
        expect(clipped).toBe(true);
        expect(view.getInt16(44, true)).toBe(-32767);
        expect(view.getInt16(48, true)).toBe(32767);
        expect(view.getUint32(40, true)).toBe(6);
        expect(wavInfo(view)).toMatchObject({ bits: 16, channels: 1, rate: 32000, codec: 1, valid: true });
        view.setUint16(22, 2, true);
        expect(wavInfo(view)?.valid).toBe(false);
    });
    it("labels by path without guessing custom recordings", () => {
        expect(voiceLabel("SOUNDS/cn/althld.wav")).toBe("定高");
        expect(voiceLabel("SOUNDS/en/SYSTEM/0101.wav")).toBe("数字 200");
        expect(voiceLabel("SOUNDS/cn/plane/althld.wav")).toBe("模型专属语音");
        expect(voiceLabel("SOUNDS/cn/unknown.wav")).toBe("自定义音轨");
    });
    it("distinguishes system prompt names from custom tracks", async () => {
        const data = encode(new Float32Array(100), 16000, 100, 0, 0).blob;
        expect(() => track("lowbatt")).toThrow();
        const groups = await packageGroups([{ path: "SOUNDS/cn/SYSTEM/lowbatt.wav", data }]);
        expect(groups.size).toBe(1);
        expect(track("hello")).toBe("hello.wav");
    });
});
describe("untrusted imports", () => {
    it.each(["../RADIO/a", "SOUNDS/../../x", "C:/x", "A/./foo", "a//b", "a\\b", "/root", "nul.txt", "end."])(
        "rejects %s",
        (p) => expect(() => checkPath(p)).toThrow(),
    );
    it.each(["RADIO/radio.yml", "MODELS/model1.yml", "THEMES/New/main.lua", "SOUNDS/cn/evil.txt", "THEMES/t/evil.png"])(
        "does not auto-install %s",
        async (path) => {
            await expect(packageGroups([{ path, data: bytes("junk") }])).rejects.toThrow();
        },
    );
    it("refuses a ZIP that aliases another path on FAT", async () => {
        const archive = zipSync({ "THEMES/a/theme.yml": new Uint8Array(2), "themes/A/theme.yml": new Uint8Array(4) });
        await expect(unpack(new Blob([new Uint8Array(archive)]))).rejects.toThrow();
    });
    it("rejects wrong CRC even with a valid central directory", async () => {
        const archive = zipSync({ "file.txt": new Uint8Array(24) }, { level: 0 });
        archive[38] ^= 1;
        await expect(unpack(new Blob([new Uint8Array(archive)]))).rejects.toThrow();
    });
});

const samples = process.env.EDGETX_FIXTURES;
describe.skipIf(!samples)("official release fixtures", () => {
    async function entries(id: string) {
        const { readFile } = await import("node:fs/promises");
        return unpack(new Blob([new Uint8Array(await readFile(`${samples}/${id}.zip`))]));
    }
    it.each([
        ["v2.10.5", "2.10"],
        ["v2.11.5", "2.11.5"],
    ])("reads legacy %s backgrounds", async (id, expected) => {
        const info = await scan(new Imported(await entries(id)));
        expect(info.version).toBe(expected);
        expect(background("EdgeTX", "480x272", info.entries)).toBe("THEMES/EdgeTX/background.png");
    });
    it.each(["bw128x64", "bw212x64", "c320x240", "c320x480", "c480x272", "c480x320", "c800x480"])(
        "loads %s without requiring a model",
        async (id) => {
            const info = await scan(new Imported(await entries(id)));
            expect(info.known).toBe(true);
            expect(info.version).toBe("2.12.3");
            expect(info.model).toBe("");
            if (id === "c480x320") expect(info.themes.find((t) => t.folder === "EdgeTX")?.sizes).toHaveLength(5);
        },
        20000,
    );
    it.each([
        ["cn", 337],
        ["en", 747],
        ["themes", 66],
    ] as const)(
        "imports %s without changing the official file names",
        async (id, count) => {
            const files = await entries(id);
            if (id !== "themes") {
                const audio = files.filter((f) => /\.wav$/i.test(f.path));
                expect(
                    audio.filter(
                        (f) =>
                            !/[一-龥]/.test(voiceLabel(f.path)) ||
                            /^(其他|模型专属语音|自定义音轨)/.test(voiceLabel(f.path)),
                    ),
                ).toEqual([]);
            }
            const bundles = await packageGroups(files);
            expect(id === "themes" ? bundles.size : bundles.get(`SOUNDS/${  id}`)?.length).toBe(count);
        },
        30000,
    );
});
