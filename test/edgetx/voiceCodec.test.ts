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
import { editVoiceConfig, readVoiceConfig } from "@/js/edgetx/voiceCodec";

const model = 'semver: 2.12.6\nheader: \n   name: "Model 1"\n';
const binding = { slot: 3, trigger: "SB2", track: "fm-ang", startup: false };
const row = '   3:\n      swtch: "SB2"\n      func: PLAY_TRACK\n      def: "fm-ang,1,!1x"\n';
const section = `customFn: \n${row}`;
const other = '   0:\n      swtch: "SA0"\n      func: VOLUME\n      def: "P1,1"\n';
const disabled = '   4:\n      swtch: "SA0"\n      func: PLAY_TRACK\n      def: "armed,0,1x"\n';

describe("EdgeTX special functions", () => {
    it("adds a model track and removes the last track without changing any unrelated bytes", () => {
        const original = `${model}# 留下注释\nmoduleData: \n   0:\n      type: TYPE_NONE\n`;
        const text = editVoiceConfig(original, false, [binding]);
        expect(text).toBe(original + section);
        expect(editVoiceConfig(text, false, [{ ...binding, track: "" }])).toBe(original);
    });

    it("updates an existing voice in place, preserving unknown fields and comments", () => {
        const original = `${model + section.trimEnd()}  # label\n      extension: "verbatim"\n${other}${disabled}inputs: []\n`;
        const updated = editVoiceConfig(original, false, [
            { ...binding, trigger: "SW12", track: "armed", startup: true },
        ]);
        expect(updated).toBe(original.replace("SB2", "SW12").replace("fm-ang,1,!1x", "armed,1,1x"));
        expect(() => editVoiceConfig(original, false, [{ ...binding, track: "" }])).toThrow(/额外设置/);
    });

    it("recognizes older two-field defs and padded names, and preserves active repeat intervals", () => {
        const original = model + section.replace("fm-ang,1,!1x", "start\\x00\\x00,9") + disabled;
        const { entries, free } = readVoiceConfig(original, false, 5);
        expect(entries).toEqual([
            { ...binding, track: "start", enabled: true, startup: true, repeat: 9 },
            { slot: 4, trigger: "SA0", track: "armed", enabled: false, startup: true },
        ]);
        expect(free).toEqual([0, 1, 2]);
        const changed = editVoiceConfig(original, false, [{ ...binding, startup: true }]);
        expect(changed).toContain('"fm-ang,1,9"');
        expect(editVoiceConfig(changed, false, [binding])).toContain('"fm-ang,1,!1x"');
    });

    it("adds and removes sparse rows in the same edit without disturbing the next section", () => {
        const original = `${model + section + other + disabled}next: "unchanged"\n`;
        const edited = editVoiceConfig(original, false, [
            { ...binding, track: "" },
            { ...binding, slot: 63, trigger: "6P05" },
            { ...binding, slot: 1, trigger: "!FL10", startup: true },
        ]);
        expect(edited).toContain(other + disabled);
        expect(edited.endsWith('next: "unchanged"\n')).toBe(true);
        const { entries, free } = readVoiceConfig(edited, false);
        expect(entries.map((e) => e.trigger)).toEqual(["SA0", "6P05", "!FL10"]);
        expect(free).toContain(3);
        expect(free).toHaveLength(60);
    });

    it.each(["", "customFn:", "customFn: {}", "customFn:  # plugin"])(
        "uses an empty section %j without requiring a trailing newline",
        (suffix) => {
            const result = editVoiceConfig(model + suffix, false, [binding]);
            expect(readVoiceConfig(result, false).entries).toEqual([{ ...binding, enabled: true }]);
            expect(result.match(/^customFn:/gm)).toHaveLength(1);
        },
    );

    it("excludes disabled and non-track slots even when there is no room left", () => {
        const full = `${model}customFn:\n${other}${disabled.replace("4:", "1:")}`;
        expect(readVoiceConfig(full, false, 2).free).toEqual([]);
        for (const slot of [0, 1, 2, -1, 0.5]) {
            expect(() => editVoiceConfig(full, false, [{ ...binding, slot }], 2)).toThrow();
        }
    });

    it("keeps empty PLAY_TRACK placeholders reserved and inactive when editing a different position", () => {
        const original = model + section.replace("fm-ang,1", ",1");
        const { entries, free } = readVoiceConfig(original, false);
        expect(entries[0]).toMatchObject({ slot: 3, track: "", enabled: false });
        expect(free).not.toContain(3);
        expect(editVoiceConfig(original, false, [{ ...binding, slot: 0, trigger: "SB0" }])).toContain(original);
        expect(() => editVoiceConfig(original, false, [{ ...binding, track: "" }])).toThrow();
    });

    it("rejects a stale deletion, a duplicate edit and an out-of-bounds row", () => {
        expect(() => editVoiceConfig(model + section, false, [{ ...binding, track: "", trigger: "SA2" }])).toThrow();
        expect(() => editVoiceConfig(model, false, [binding, binding])).toThrow();
        expect(() => readVoiceConfig(model + section, false, 3)).toThrow();
    });

    it.each(["../armed", "foo,1,9", 'a"b', "123456789", "abc\n"])("rejects unsafe track %j", (track) => {
        expect(() => editVoiceConfig(model, false, [{ ...binding, track }])).toThrow();
    });

    it.each(["", "SB3", "6P06", "SW10\n", 'SB1"'])("rejects unsafe trigger %j", (trigger) => {
        expect(() => editVoiceConfig(model, false, [{ ...binding, trigger }])).toThrow();
    });

    it.each([
        section + row,
        section + section,
        "customFn: []\n",
        section.replace("3:", "03:"),
        section.replace("!1x", "bad"),
        "a: &a 1\nb: *a\n",
        "---\nmodel: 2\n",
    ])("refuses malformed or ambiguous configurations %j", (suffix) => {
        expect(() => editVoiceConfig(model + suffix, false, [binding])).toThrow();
    });
});

describe("EdgeTX global radio checksum", () => {
    const radio = 'semver: 2.12.6\nboard: gx12\nttsLanguage: "cn"\nlabel: "上档"\n';
    // Independent reference vectors computed with binascii.crc_hqx(utf8, 65535).
    it.each([
        ["\n", 60492, 60232],
        ["\r\n", 9454, 31819],
    ] as const)("checks and rewrites the CRC across UTF-8 bytes using %j", (eol, before, after) => {
        const body = radio.replaceAll("\n", eol);
        const original = `checksum: ${before}${eol}${body}`;
        const expected = `checksum: ${after}${eol}${body}${section.replaceAll("\n", eol)}`;
        expect(editVoiceConfig(original, true, [binding])).toBe(expected);
        expect(editVoiceConfig(body, true, [binding])).toBe(expected);
        expect(editVoiceConfig(expected, true, [{ ...binding, track: "" }])).toBe(original);
        expect(editVoiceConfig(expected, true, [binding])).toBe(expected);
        expect(() => readVoiceConfig(original.replace("上档", "下档"), true)).toThrow(/校验码/);
        expect(() => editVoiceConfig(original, false, [binding])).toThrow(/校验码/);
    });

    it("preserves extra blank lines excluded from the firmware checksum", () => {
        const input = `checksum: 60492\n\n${radio}`;
        const output = `checksum: 60232\n\n${radio}${section}`;
        expect(editVoiceConfig(input, true, [binding])).toBe(output);
        expect(editVoiceConfig(`\n${radio}`, true, [binding])).toBe(output);
    });
});
