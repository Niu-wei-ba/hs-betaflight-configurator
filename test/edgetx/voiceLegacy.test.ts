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
import { encode } from "@/js/edgetx/audio";
import { Imported } from "@/js/edgetx/filesystem";
import { audioIndex, freshTrack, readVoiceCard, voiceOptions } from "@/js/edgetx/voiceCard";
import { stageVoice, validateVoiceChanges } from "@/js/edgetx/voiceChanges";
import { editVoiceConfig, readVoiceConfig } from "@/js/edgetx/voiceCodec";
import { conflicts } from "@/js/edgetx/voiceRules";

const settings = "RADIO/radio.yml";
const primary = "MODELS/model00.yml";
const other = "MODELS/model01.yml";
const wav = encode(new Float32Array(128), 16000, 100, 0, 0).blob;
const path = "SOUNDS/cn/disarm.wav";
const longPath = "SOUNDS/cn/startup.wav";
const stem = 'header: \n   name: "Racer"\n';
const previous = 'customFn: \n   7:\n      swtch: "SB2"\n      func: PLAY_TRACK\n      def: "armed,9"\n';
const binding = { slot: 7, trigger: "SB2", track: "disarm", startup: true };

function boxer(version: string, second = version, extra = "") {
    const radio = `semver: ${version}
board: boxer
currModel: 0
ttsLanguage: "cn"
switchConfig:
   SA:
      type: 2pos
   SB:
      type: 3pos
   SC:
      type: 3pos
   SF:
      type: toggle
potsConfig:
   POT3:
      type: multipos_switch
calib:
   POT3:
      mid: 773
      spanNeg: 5388
      spanPos: 9758
`;
    return new Imported([
        { path: "edgetx.sdcard.version", data: new Blob(["2.8"]) },
        { path: settings, data: new Blob([radio]) },
        { path: primary, data: new Blob([`semver: ${version}\n`, stem, previous, extra]) },
        { path: other, data: new Blob([`semver: ${second}\n`, stem]) },
        { path, data: wav },
        { path: longPath, data: wav },
    ]);
}

describe.each(["2.8.1", "2.8.5", "2.9.4"])("Boxer %s", (version) => {
    it("uses seconds as the second field and preserves sparse slots and unrelated bytes", () => {
        const base = `semver: ${version}\n${stem}${previous}noGlobalFunctions: 1\n`.replaceAll("\n", "\r\n");
        const changed = editVoiceConfig(base, false, [binding]);
        expect(changed).toBe(base.replace("armed,9", "disarm,9"));
        const once = editVoiceConfig(changed, false, [{ ...binding, startup: false }]);
        expect(once).toBe(changed.replace("disarm,9", "disarm,!1x"));
        expect(editVoiceConfig(once, false, [{ ...binding, track: "" }])).toBe(
            base.replace(previous.replaceAll("\n", "\r\n"), ""),
        );
    });

    it("stages model, copied and global tracks using the firmware field count and the actual POT3 index", async () => {
        const disk = boxer(version);
        const card = await readVoiceCard(disk);
        const index = audioIndex(await disk.list(card.folder), []);
        expect(card.active).toBe(primary);
        expect(voiceOptions(card, index).map((o) => o.value)).toEqual([path]);
        const short = freshTrack(card, index, longPath);
        expect(short).toBe("SOUNDS/cn/startu.wav");
        index.set(short.toLowerCase(), short);
        expect(freshTrack(card, index, longPath)).toMatch(/\/vo\d{4}\.wav$/);
        const scope = card.models[0];
        const control = scope.hardware.controls.find((c) => c.id === "POT3")!;
        expect(control.states.map((s) => s.trigger)).toEqual(["6P20", "6P21", "6P22", "6P23", "6P24", "6P25"]);
        const rows = [{ trigger: "6P25", path, startup: false }];
        const staged = await stageVoice(disk, card, [], { scope, control, rows, copies: [other] }, index);
        const updated = await readVoiceCard(disk, staged);
        const global = updated.global;
        const all = await stageVoice(
            disk,
            updated,
            staged,
            {
                scope: global,
                control: global.hardware.controls.find((c) => c.id === "SA")!,
                rows: [{ trigger: "SA0", path, startup: true }],
                copies: [],
            },
            index,
        );
        await validateVoiceChanges(disk, all);
        expect(all.map((c) => c.path).sort()).toEqual([primary, other, settings]);
        const final = await readVoiceCard(disk, all);
        for (const model of final.models) expect(model.text).toContain('def: "disarm,!1x"');
        expect(final.global.text).toContain('def: "disarm,1x"');
        expect(final.global.text).toMatch(/^checksum: \d+\n/);
        expect(final.global.hardware.version).toBe(version);
        expect((await readVoiceCard(disk)).global.entries).toEqual([]);
    });

    it("does not interpret an enabled flag as a repeat interval on old firmware", () => {
        const input = `semver: ${version}\n${stem}${previous.replace("armed,9", "armed,0,!1x")}`;
        expect(() => readVoiceConfig(input, false)).toThrow(/播放音轨/);
    });
});

it("keeps the explicit enabled flag from 2.10 onward even with a two-field input", () => {
    const source = `semver: 2.10.5\n${stem}${previous}`;
    expect(editVoiceConfig(source, false, [binding])).toContain('"disarm,1,9"');
});

it("protects existing model playback hidden by the 2.9 special functions menu setting", async () => {
    const card = await readVoiceCard(boxer("2.9.4", "2.9.4", "modelSFDisabled: OFF\n"));
    const { global } = card;
    const control = global.hardware.controls.find((c) => c.id === "SB")!;
    expect(conflicts(card, global, control, "SB2", new Map())).toContain("armed.wav");
});

it("accepts an older 2.8 Boxer model on 2.9, but rejects a 2.10 model and malformed version strings", async () => {
    const card = await readVoiceCard(boxer("2.9.4", "2.8.5"));
    expect(card.models.map((m) => m.path)).toEqual([primary, other]);
    for (const version of ["2.10.5", "2.9.4oops", "2.7.1"]) {
        const mixed = await readVoiceCard(boxer("2.9.4", version));
        expect(mixed.models.map((m) => m.path)).toEqual([primary]);
        expect(mixed.unavailable[0]).toContain("model01.yml");
    }
});
