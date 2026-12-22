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
import { decodeLcd, luaPath, stickMode } from "@/js/edgetx/simulator/radio";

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

it("loads a real 128×64 mono radio module with menu, model, Lua and channel APIs", () => {
    const module = new WebAssembly.Module(readFileSync("libraries/edgetx/edgetx-gx12-simulator.wasm"));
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
    const query = (name: string) => {
        const fn = radio[name];
        if (typeof fn !== "function") throw new TypeError(name);
        return fn();
    };
    expect([query("simuLcdGetWidth"), query("simuLcdGetHeight"), query("simuLcdGetDepth")]).toEqual([128, 64, 1]);
    expect(query("simuGetNumChannels")).toBe(32);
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
    ]) {
        expect(radio[name], name).toBeTypeOf("function");
    }
});
