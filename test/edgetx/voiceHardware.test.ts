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
import { voiceHardware, type VoiceControl } from "@/js/edgetx/voiceHardware";

const radio = {
    board: "gx12",
    semver: "2.12.6",
    switchConfig: {
        SA: { type: "TOGGLE", name: "Arm" },
        SB: { type: "3POS" },
        SC: { type: "NONE" },
        SG: { type: "TOGGLE" },
        SW1: { type: "2POS" },
        SW2: { type: "2POS" },
    },
};

const six = { mid: 773, spanNeg: 5388, spanPos: 9758 };
const pot = { type: "multipos_switch" };

function triggers(controls: VoiceControl[]) {
    return controls.flatMap((control) => control.states.map((s) => s.trigger));
}

describe("EdgeTX configuration and switch sources", () => {
    it("never offers model buttons globally, even when the radio defines their default types", () => {
        const { controls } = voiceHardware(radio);
        expect(triggers(controls)).toEqual(["SB0", "SB1", "SB2", "SG2", "SG0"]);
        expect(controls[0].states[1].aliases).toEqual(["!SB0", "!SB2"]);
        expect(controls[1].states).toMatchObject([
            { trigger: "SG2", label: "按下", aliases: ["!SG0"] },
            { trigger: "SG0", label: "松开", aliases: ["!SG2"] },
        ]);
    });

    it("follows model types, ignores stale GLOBAL overrides, and detects release announcements by group peers", () => {
        const customSwitches = {
            SW1: { type: "2POS", group: 1 },
            SW2: { type: "2POS", group: 1 },
            SW3: { type: "TOGGLE", group: 0 },
            SW4: { type: "2POS", group: 0 },
            SW5: { type: "NONE", group: 1 },
            SW6: { type: "2POS", group: 4 },
            SA: { type: "GLOBAL", group: 4, name: "Old" },
            SD: { type: "NONE" },
        };
        const { controls } = voiceHardware(radio, { customSwitches });
        const keys = controls.slice(2);
        expect(keys.map((c) => c.kind)).toEqual(["group", "group", "momentary", "toggle", "group", "momentary"]);
        expect(triggers(keys)).toEqual(["SW12", "SW22", "SW32", "SW30", "SW42", "SW40", "SW62", "SA2", "SA0"]);
        expect(keys[0].states[0].aliases).toEqual(["!SW10", "SW20", "!SW22"]);
        expect(keys[5]).toMatchObject({ id: "SA", label: "Arm" });
        expect(keys[5].group).toBeUndefined();
    });

    it("decodes legacy masks and numbering without consuming the group-always-on bits as keys", () => {
        const old = { ...radio, semver: "2.11.5" };
        expect(triggers(voiceHardware(old).controls)).toContain("SA2");
        const { controls } = voiceHardware(old, {
            functionSwitchConfig: 2074,
            functionSwitchGroup: 4101,
            switchNames: { 5: { val: "F6" } },
        });
        expect(triggers(controls.filter((c) => c.id.startsWith("SW")))).toEqual([
            "SW12",
            "SW22",
            "SW32",
            "SW30",
            "SW62",
            "SW60",
        ]);
        expect(controls.at(-1)).toMatchObject({ label: "F6", kind: "toggle", id: "SW6" });
    });

    it("respects board-specific physical limits and optional switches instead of inventing them", () => {
        const switchConfig = {
            SA: { type: "3pos" },
            SE: { type: "2pos" },
            SI: { type: "toggle" },
            SJ: { type: "2pos" },
        };
        const base = { ...radio, switchConfig };
        expect(triggers(voiceHardware({ ...base, board: "x7access" }).controls)).toEqual([
            "SA0",
            "SA1",
            "SA2",
            "SI2",
            "SI0",
        ]);
        expect(triggers(voiceHardware({ ...base, board: "pocket" }).controls)).toEqual(["SA0", "SA2", "SE0", "SE2"]);
        expect(
            voiceHardware({ ...base, board: "tx16s", switchConfig: { SA: { type: "2POS" } } }).controls[0].states[1]
                .aliases,
        ).toContain("SA1");
    });

    it.each(["2.11.0", "2.11.5", "2.12.6"])(
        "recognizes V16 switches and the P2 six-position control on %s",
        (semver) => {
            const { controls } = voiceHardware({
                board: "v16",
                semver,
                switchConfig: { SA: { type: "3pos" }, SF: { type: "2pos" }, SH: { type: "toggle" } },
                potsConfig: { P2: pot },
                calib: { P2: six },
            });
            expect(triggers(controls)).toEqual([
                "SA0",
                "SA1",
                "SA2",
                "SF0",
                "SF2",
                "SH2",
                "SH0",
                "6P10",
                "6P11",
                "6P12",
                "6P13",
                "6P14",
                "6P15",
            ]);
        },
    );

    it("uses the actual FLEX input order, including H17's changed ADC order in 3.x", () => {
        const base = { ...radio, board: "h17", potsConfig: { P2: pot }, calib: { P2: six } };
        const positions = (semver: string) =>
            triggers(voiceHardware({ ...base, semver }).controls.filter((c) => c.kind === "multi"));
        expect(positions("2.12.6")).toEqual(["6P10", "6P11", "6P12", "6P13", "6P14", "6P15"]);
        expect(positions("3.0.0-rc1")).toEqual(["6P40", "6P41", "6P42", "6P43", "6P44", "6P45"]);
    });

    it("omits disabled, uncalibrated, impossible and disconnected analog controls", () => {
        const base = {
            ...radio,
            board: "tx16s",
            semver: "3.1.0",
            switchConfig: { SA: { type: "NONE" }, FL1: { type: "3POS" }, FL2: { type: "2POS" } },
            potsConfig: { P1: pot, P2: pot, P3: { type: "switch" }, SL1: pot, SL2: pot, P4: pot },
            flexSwitches: { FL1: { channel: "P3" }, FL2: { channel: "P2" } },
            calib: { P1: { mid: 1023, spanNeg: 1008, spanPos: 1008 }, P2: six, SL2: { ...six, spanNeg: 0 }, P4: six },
        };
        expect(triggers(voiceHardware(base).controls)).toEqual([
            "FL10",
            "FL11",
            "FL12",
            "6P10",
            "6P11",
            "6P12",
            "6P13",
            "6P14",
            "6P15",
        ]);
        const duplicate = { FL1: { channel: "P3" }, FL2: { channel: "P3" } };
        expect(() => voiceHardware({ ...base, flexSwitches: duplicate })).toThrow("多个开关");
    });

    it("keeps legacy function name limits and differentiates model and global feature overrides", () => {
        const base = { ...radio, board: "tx16s", semver: "2.10.5", radioGFDisabled: 1, modelSFDisabled: 1 };
        expect(voiceHardware(base)).toMatchObject({
            maxName: 6,
            maxSlots: 64,
            modelEnabled: false,
            globalsEnabled: false,
        });
        expect(voiceHardware({ ...base, board: "x9d+2019" }).maxName).toBe(8);
        expect(voiceHardware(base, { radioGFDisabled: "ON", modelSFDisabled: "GLOBAL" })).toMatchObject({
            modelEnabled: false,
            globalsEnabled: true,
        });
        expect(voiceHardware(radio, { radioGFDisabled: "ON", noGlobalFunctions: 1 })).toMatchObject({
            globalsEnabled: false,
        });
        expect(voiceHardware(radio, { modelSFDisabled: "OFF" })).toMatchObject({
            modelEnabled: false,
            globalsEnabled: true,
        });
    });

    it.each([
        { board: "prototype" },
        { board: "v16", semver: "2.10.5" },
        { semver: "2.10.5" },
        { semver: "3.8.0" },
        { semver: "2.12.bad" },
        { switchConfig: {} },
        { switchConfig: { SB: { type: "broken" } } },
        { switchConfig: [] },
        { radioGFDisabled: 2 },
    ])("refuses unknown hardware or malformed settings %j", (change) => {
        expect(() => voiceHardware({ ...radio, ...change })).toThrow();
    });

    it("does not interpret malformed button settings as switches", () => {
        expect(() =>
            voiceHardware({ ...radio, semver: "2.11.5" }, { functionSwitchConfig: 3, functionSwitchGroup: 0 }),
        ).toThrow();
        expect(() => voiceHardware(radio, { customSwitches: { SW1: { type: "TOGGLE", group: -1 } } })).toThrow();
        expect(() => voiceHardware(radio, { radioGFDisabled: "yes" })).toThrow();
    });
});
