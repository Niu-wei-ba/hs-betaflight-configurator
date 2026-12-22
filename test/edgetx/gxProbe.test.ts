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
import { describe, expect, it } from "vitest";
import {
    parseProbeFrame,
    probeControls,
    probeDecoder,
    probeEvent,
    type ProbeFrame,
} from "@/js/edgetx/simulator/gxProbe";

// Captured from GXProbe.lua under Lua 5.3 with synthetic inputs and no SH field.
const values = "-1024,-256,128,1024,1024,0,-1024,1024,-1024,0,-1024,-";
const line = `GX,1234,0,${values}`;
const axes = [-1024, -256, 128, 1024];
const switches = [1, 0, -1, 1, -1, 0, -1, null];

describe("GXProbe.lua stream", () => {
    it("preserves split frames, same-tick down/up and a rotary event in a single read", () => {
        const frames: ProbeFrame[] = [];
        const feed = probeDecoder((frame) => frames.push(frame));
        for (const byte of line) feed(byte);
        expect(frames).toHaveLength(0);
        feed(`\nGX,1239,98,${values}\r\nGX,1239,34,${values}\nGX,1241,40`);
        feed(`99,${values}\nGX,1251,0,${values}\r`);
        expect(frames[0]).toEqual({ time: 1234, event: 0, axes, switches });
        expect(frames.map((f) => [f.time, probeEvent(f.event)])).toEqual([
            [1234, undefined],
            [1239, { key: "ENT", kind: "down" }],
            [1239, { key: "ENT", kind: "up" }],
            [1241, { kind: "wheel", steps: -1 }],
        ]);
        feed("\n");
        expect(frames.at(-1)?.time).toBe(1251);
    });

    it("discards overlong records through the next newline, then accepts a valid frame after clock rollover", () => {
        const frames: ProbeFrame[] = [];
        const feed = probeDecoder((frame) => frames.push(frame));
        feed(`VCP ready\nGX,4294967295,0,${values}\n`);
        feed(" ".repeat(300));
        feed(`${line}\n\nGX,13,98,\nGX,0,0,${values}\n`);
        expect(frames.map((frame) => frame.time)).toEqual([4294967295, 0]);
    });

    it("does not turn malformed time, key or channel fields into control inputs", () => {
        for (const bad of [
            line.slice(0, -2),
            `${line},0`,
            line.replace("GX", "GX12"),
            `GX,4294967296,1,${values}`,
            `GX,1,65536,${values}`,
            `GX,1,98.9,${values}`,
            ...["", "--1", "NaN", "1e3", "2049", "-2049", "0\0"].map((value) => line.replace("-256", value)),
        ]) {
            expect(parseProbeFrame(bad), bad).toBeNull();
        }
    });

    it("keeps key events when a stick is missing without fabricating stick values", () => {
        const frame = parseProbeFrame(`GX,7,109,${values.replace("-256", "-")}`)!;
        expect(probeEvent(frame.event)).toEqual({ key: "SYS", kind: "down" });
        expect(probeControls(frame, 2)).toBeUndefined();
    });
});

describe("GX12 logical stick sources to ADC order", () => {
    // EdgeTX input_mapping.cpp defines the four permutations of Rud / Ele / Thr / Ail.
    it.each([
        [1, [0, 1536, 2304, 4096]],
        [2, [0, 2304, 1536, 4096]],
        [3, [4096, 1536, 2304, 0]],
        [4, [4096, 2304, 1536, 0]],
    ] as const)("maps mode %i without moving switches", (mode, sticks) => {
        expect(probeControls(parseProbeFrame(line)!, mode)).toEqual({ sticks, switches });
    });

    it("clamps overshoot and distinguishes center from unavailable controls", () => {
        const frame = parseProbeFrame("GX,1,0,-1080,0,1200,1.5,-512,511,512,-511,0,-,-1024,1024")!;
        expect(probeControls(frame, 1)).toEqual({
            sticks: [0, 2048, 4096, 2051],
            switches: [-1, 0, 1, 0, 0, null, -1, 1],
        });
    });
});

describe("EdgeTX monochrome events", () => {
    // Raw EnumKeys IDs and EVT_KEY_FIRST, LONG, REPT, BREAK from hal/key_driver.h and keys.h.
    it.each([
        ["RTN", 1],
        ["ENT", 2],
        ["PAGE−", 3],
        ["PAGE+", 4],
        ["MDL", 11],
        ["TELE", 12],
        ["SYS", 13],
    ] as const)("recognizes the complete %s hold sequence", (key, id) => {
        expect([0x60, 0x80, 0x40, 0x40, 0x20].map((flag) => probeEvent(flag | id))).toEqual(
            ["down", "long", "repeat", "repeat", "up"].map((kind) => ({ key, kind })),
        );
    });

    it("keeps wheel direction and ignores refresh, entry, color-screen and invalid events", () => {
        expect(probeEvent(0x1003)).toEqual({ kind: "wheel", steps: -1 });
        expect(probeEvent(0x1004)).toEqual({ kind: "wheel", steps: 1 });
        for (const code of [0, 0x1000, 0x1001, 0x1002, 0x602, 0x6262, 0x6f, 0xe2, -158, 98.9]) {
            expect(probeEvent(code), String(code)).toBeUndefined();
        }
    });
});
