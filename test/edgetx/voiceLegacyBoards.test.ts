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
import { describe, expect, it } from "vitest";
import { voiceBoard, voiceSeries } from "@/js/edgetx/voiceBoards";
import { voiceHardware } from "@/js/edgetx/voiceHardware";

const calibration = { mid: 3077, spanNeg: 16420, spanPos: 29786 };
const multi = { type: "multipos_switch" };

describe.each(["2.8.0", "2.8.5", "2.9.4"])("EdgeTX %s hardware", (semver) => {
    it("maps the Boxer six-position control to POT3 and ignores reserved switch slots", () => {
        const hardware = voiceHardware({
            board: "boxer",
            semver,
            switchConfig: {
                SA: { type: "2pos" },
                SB: { type: "3pos" },
                SD: { type: "3pos" },
                SF: { type: "toggle" },
                SG: { type: "2pos" },
                SH: { type: "toggle" },
            },
            potsConfig: { POT3: multi, P1: multi },
            calib: { POT3: calibration, P1: calibration },
        });
        expect(hardware.maxName).toBe(6);
        expect(hardware.controls.map((c) => c.id)).toEqual(["SA", "SB", "SD", "SF", "POT3"]);
        expect(hardware.controls.flatMap((c) => c.states.map((s) => s.trigger))).toEqual([
            "SA0",
            "SA2",
            "SB0",
            "SB1",
            "SB2",
            "SD0",
            "SD2",
            "SF2",
            "SF0",
            "6P20",
            "6P21",
            "6P22",
            "6P23",
            "6P24",
            "6P25",
        ]);
    });

    it("keeps the TX16S 6POS and extension pot numbers independent of sliders and FLEX", () => {
        const { controls } = voiceHardware({
            board: "tx16s",
            semver,
            switchConfig: { SA: { type: "none" }, FL1: { type: "3pos" } },
            flexSwitches: { FL1: { channel: "S1" } },
            potsConfig: { S1: { type: "switch" }, "6POS": multi, EXT1: multi, LS: multi },
            calib: { "6POS": calibration, EXT1: calibration, LS: calibration },
        });
        expect(controls.map((c) => c.states[0].trigger)).toEqual(["6P10", "6P30"]);
    });

    it("exposes the T-Pro E through J keys only in a model and uses firmware switch IDs", () => {
        const radio = {
            board: "tpro",
            semver,
            switchConfig: { SA: { type: "3pos" }, SE: { type: "2pos" }, SF: { type: "toggle" } },
        };
        expect(voiceHardware(radio).controls.map((c) => c.id)).toEqual(["SA"]);
        const { controls } = voiceHardware(radio, { functionSwitchConfig: 2050, functionSwitchGroup: 0 });
        expect(controls.slice(1).flatMap((c) => c.states.map((s) => s.trigger))).toEqual(["SE2", "SE0", "SJ2", "SJ0"]);
    });

    it("allows eight characters only on 212-pixel radios", () => {
        for (const board of ["x9d", "x9d+", "x9d+2019", "x9e"]) expect(voiceBoard(board, semver).maxName).toBe(8);
        for (const board of ["x9lite", "tx16s", "el18", "nv14"]) expect(voiceBoard(board, semver).maxName).toBe(6);
    });

    it("rejects newer radio layouts even when the switch names overlap", () => {
        for (const board of ["gx12", "t14", "pocket", "t20", "tx16smk3", "tprov2", "v12", "prototype"]) {
            expect(() => voiceBoard(board, semver)).toThrow("机型");
        }
    });
});

it("restricts the old T-Lite F4 identifier to its matching firmware", () => {
    expect(() => voiceBoard("tlitef4", "2.8.5")).toThrow("机型");
    expect(voiceBoard("tlitef4", "2.9.4").switches).toBe("ABCD");
});

it("keeps patch numbers mandatory, accepts release suffixes and rejects invalid configuration versions", () => {
    expect(voiceSeries(" 2.8.1-rc1 ")).toBe("2.8");
    expect(voiceSeries("2.9.4+vendor")).toBe("2.9");
    for (const version of [undefined, 2.8, "2.8", "2.9.x", "2.9.4abc", "2.7.5", "2.90.0", "3.2.0"]) {
        expect(() => voiceSeries(version)).toThrow("配置版本");
    }
});
