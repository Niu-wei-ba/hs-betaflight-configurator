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
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeColorLcd, decodeLcd, luaPath, stickMode, touchPoint } from "@/js/edgetx/simulator/radio";

describe("GX12 stick mode", () => {
    it.each([0, 1, 2, 3])("converts radio.yml value %i to the displayed mode", (mode) => {
        const yaml = `# stickMode: 3\r\noldStickMode: 2\r\nstickMode: ${mode}\r\ntimezone: 8\r\n`;
        expect(stickMode(yaml)).toBe(mode + 1);
    });

    it.each([
        null,
        "",
        "# stickMode: 1",
        "stickMode: -1",
        "stickMode: 4",
        "stickMode: 23",
        "stickMode: 2.5",
        "stickMode: 1x",
    ])("keeps the default throttle side when the value is missing or invalid (%j)", (yaml) =>
        expect(stickMode(yaml)).toBe(1),
    );
});

describe("TX16S tool files", () => {
    it("preserves internal spaces and accepts up to 32 ASCII characters", () => {
        const name = `HS TOOL-${"A".repeat(24)}`;
        expect(luaPath(`${name}.LUA`, "TOOLS", "tx16s")).toBe(`/SCRIPTS/TOOLS/${name}.lua`);
        expect(() => luaPath(`${name}X.lua`, "TOOLS", "tx16s")).toThrow();
        expect(() => luaPath("A.lua", "TELEMETRY", "tx16s")).toThrow();
    });
    it.each([".lua", " abc.lua", "end .lua", "X.LUA.lua", "../bad.lua", "a/b.lua", "a\\b.lua", "a\0b.lua"])(
        "rejects invalid tool path %j",
        (name) => expect(() => luaPath(name, "TOOLS", "tx16s")).toThrow(),
    );
});

describe("GX12 virtual SD script names", () => {
    it("preserves basename case and normalizes the extension in each script directory", () => {
        expect(luaPath("A.LUA", "TOOLS")).toBe("/SCRIPTS/TOOLS/A.lua");
        expect(luaPath("W_1-mN.LuA", "TELEMETRY")).toBe("/SCRIPTS/TELEMETRY/W_1-mN.lua");
    });

    it.each([
        "HSFind",
        ".lua",
        "1234567.lua",
        "../A.lua",
        "a\\B.lua",
        "/A.lua",
        "A.lua.lua",
        "Axlua",
        "A.luac",
        "A.lua\n",
        "A\0.lua",
        " A.lua",
        "a b.lua",
        "飞.lua",
        "Ａ.lua",
    ])("rejects invalid names without extracting or truncating a valid substring (%j)", (name) => {
        expect(() => luaPath(name, "TOOLS")).toThrow();
    });
});

describe("GX12 monochrome framebuffer", () => {
    it("maps vertical bits across page boundaries, clears old pixels and honors array views", () => {
        const frame = new Uint8Array(1026).subarray(1, -1);
        frame[0] = 0x81;
        frame[127] = 0x80;
        frame[128] = 0x01;
        frame[128 + 37] = 0x24;
        frame[1023] = 0x80;
        const buffer = new Uint8ClampedArray(32770).fill(42);
        const pixels = buffer.subarray(1, -1);
        decodeLcd(frame, pixels);

        const expected = new Uint8ClampedArray(32768);
        for (const [x, y] of [
            [0, 0],
            [0, 7],
            [127, 7],
            [0, 8],
            [37, 10],
            [37, 13],
            [127, 63],
        ]) {
            expected[(y * 128 + x) * 4 + 3] = 255;
        }
        expect(pixels.findIndex((value, i) => value !== expected[i])).toBe(-1);
        expect([buffer[0], buffer.at(-1)]).toEqual([42, 42]);

        frame.fill(0);
        decodeLcd(frame, pixels);
        expect(pixels.some(Boolean)).toBe(false);
    });

    it.each([
        [1023, 32768],
        [1025, 32768],
        [1024, 32767],
        [1024, 32769],
    ])("rejects a mismatched %i-byte frame or %i-byte pixel view", (frameSize, pixelSize) => {
        expect(() => decodeLcd(new Uint8Array(frameSize), new Uint8ClampedArray(pixelSize))).toThrow();
    });
});

describe("TX16S color framebuffer", () => {
    const frameSize = 480 * 272 * 2;
    const pixelSize = 480 * 272 * 4;

    it("decodes little-endian RGB565 across row boundaries and overwrites stale RGBA pixels", () => {
        const frame = new Uint8Array(frameSize + 2).subarray(1, -1);
        const buffer = new Uint8ClampedArray(pixelSize + 2).fill(42);
        const pixels = buffer.subarray(1, -1);
        const expected = new Uint8ClampedArray(pixelSize);
        for (let i = 3; i < pixelSize; i += 4) expected[i] = 255;

        for (const [x, y, lo, hi, r, g, b] of [
            [0, 0, 0x00, 0xf8, 248, 0, 0],
            [1, 0, 0xe0, 0x07, 0, 252, 0],
            [479, 0, 0x1f, 0x00, 0, 0, 248],
            [0, 1, 0x21, 0x08, 8, 4, 8],
            [153, 192, 0x6c, 0xb3, 176, 108, 96],
            [0, 271, 0xff, 0xff, 248, 252, 248],
            [479, 271, 0x00, 0x80, 128, 0, 0],
        ]) {
            const index = y * 480 + x;
            frame.set([lo, hi], index * 2);
            expected.set([r, g, b, 255], index * 4);
        }
        decodeColorLcd(frame, pixels);
        expect(pixels.findIndex((value, i) => value !== expected[i])).toBe(-1);
        expect([buffer[0], buffer.at(-1)]).toEqual([42, 42]);
    });

    it.each([
        [frameSize - 1, pixelSize],
        [frameSize + 1, pixelSize],
        [frameSize, pixelSize - 1],
        [frameSize, pixelSize + 1],
    ])("rejects a mismatched %i-byte frame or %i-byte pixel view", (bytes, rgbaBytes) => {
        expect(() => decodeColorLcd(new Uint8Array(bytes), new Uint8ClampedArray(rgbaBytes))).toThrow();
    });
});

describe("TX16S touchscreen", () => {
    const rect = { left: 14.25, top: -8.5, width: 960, height: 816 };
    it.each([
        [0, 0, 0, 0],
        [1.99, 2.99, 0, 0],
        [2, 3, 1, 1],
        [480, 408, 240, 136],
        [959.9, 815.9, 479, 271],
        [960, 816, 479, 271],
        [-100, 904, 0, 271],
        [1024, -200, 479, 0],
    ])("maps offset (%d, %d) to pixel (%i, %i) when zoomed or dragged outside", (dx, dy, x, y) => {
        expect(touchPoint(rect, rect.left + dx, rect.top + dy)).toEqual({ x, y });
    });

    it("retains the last pixel at fractional CSS coordinates on a reduced display", () => {
        const small = { left: 3, top: 5, width: 240, height: 136 };
        expect(touchPoint(small, 242.75, 140.75)).toEqual({ x: 479, y: 271 });
    });
});

it.each([
    ["gx12", 128, 64, 1],
    ["tx16s", 480, 272, 16],
] as const)(
    "loads the real %s module with a %i×%i %i-bit LCD, menu, model, Lua and channel APIs",
    (model, width, height, depth) => {
        const module = new WebAssembly.Module(readFileSync(`libraries/edgetx/edgetx-${model}-simulator.wasm`));
        const imports: WebAssembly.Imports = {};
        // Query the target's static capabilities without starting firmware threads or mounting an SD card.
        for (const entry of WebAssembly.Module.imports(module)) {
            const group = (imports[entry.module] ??= {});
            group[entry.name] =
                entry.kind === "memory"
                    ? new WebAssembly.Memory({ initial: 256, maximum: 256, shared: true })
                    : () => {
                          throw new Error(`Unexpected I/O: ${entry.name}`);
                      };
        }
        const radio = new WebAssembly.Instance(module, imports).exports;
        const query = (name: string, ...args: number[]) => {
            const fn = radio[name];
            if (typeof fn !== "function") throw new TypeError(name);
            return fn(...args);
        };
        expect([query("simuLcdGetWidth"), query("simuLcdGetHeight"), query("simuLcdGetDepth")]).toEqual([
            width,
            height,
            depth,
        ]);
        expect(query("simuGetNumChannels")).toBe(32);
        expect(query("simuGetCapability", 6), "CRSF telemetry").toBe(1);
        for (const name of [
            "simuSetKey",
            "simuSetSwitch",
            "simuRotaryEncoderEvent",
            "simuCreateDefaults",
            "simuFatfsSetPaths",
            "simuLuaReloadPermanentScripts",
            "simuSendTelemetry",
            "simuCopyChannelOutputs",
            "simuLcdCopy",
            ...(model === "tx16s" ? ["simuTouchDown", "simuTouchUp"] : []),
        ]) {
            expect(radio[name], name).toBeTypeOf("function");
        }
    },
);
