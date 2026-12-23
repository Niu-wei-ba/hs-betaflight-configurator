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

import { voiceBoard } from "./voiceBoards";

type Config = Record<string, unknown>;
type Board = ReturnType<typeof voiceBoard>;

export type VoiceControl = {
    id: string;
    label: string;
    kind: "two" | "three" | "momentary" | "toggle" | "group" | "multi";
    states: { trigger: string; label: string; aliases?: string[] }[];
    group?: string;
};

function record(value: unknown): Config {
    if (value === undefined) return {};
    if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("无法识别开关配置");
    return value as Config;
}

function name(value: unknown) {
    return typeof value === "string" ? value.trim() : "";
}

function integer(value: unknown, max: number) {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) {
        throw Error("开关配置数值无效");
    }
    return value;
}

// EdgeTX FEATURE_ENABLED treats a model's ON/OFF as an override of the radio's disable bit.
function enabled(disabled: unknown, override: unknown) {
    const inherit = disabled === undefined || integer(disabled, 1) === 0;
    if (override === undefined || override === "GLOBAL") return inherit;
    if (override === "ON" || override === "OFF") return override === "ON";
    throw Error("无法识别模型的特殊功能设置");
}

function state(prefix: string, position: number, label: string, positions: number[]) {
    return {
        trigger: prefix + position,
        label,
        aliases: positions.filter((other) => other !== position).map((other) => `!${prefix}${other}`),
    };
}

function makeSwitch(id: string, config: Config, threePosition: boolean, group?: number): VoiceControl | undefined {
    const type = name(config.type).toUpperCase();
    if (type === "NONE") return;
    const label = name(config.name);

    if (type === "3POS" && threePosition) {
        const states = ["上", "中", "下"].map((text, index) => state(id, index, text, [0, 1, 2]));
        return { id, label: label || id, kind: "three", states };
    }
    // Some firmware defaults (e.g. X9E SH) declare 3POS on two-state GPIOs.
    if (type !== "2POS" && type !== "TOGGLE" && !(type === "3POS" && group === undefined)) {
        throw Error(`无法识别 ${id} 的开关类型`);
    }
    // getSwitch() also reads a 3-position slot's middle as DOWN in 2POS/TOGGLE mode.
    const positions = threePosition ? [0, 1, 2] : [0, 2];
    const low = (text: string) => state(id, 0, text, positions);
    const high = (text: string) => {
        const result = state(id, 2, text, positions);
        if (threePosition) result.aliases.push(`${id}1`);
        return result;
    };
    if (group) {
        return { id, label: label || `第 ${group} 组`, kind: "group", group: String(group), states: [high("选中")] };
    }
    // TOGGLE follows both physical edges. A programmable 2POS switch latches on the press edge.
    if (type === "TOGGLE") {
        return { id, label: label || id, kind: "momentary", states: [high("按下"), low("松开")] };
    }
    if (group === 0) {
        return { id, label: label || id, kind: "toggle", states: [high("开启"), low("关闭")] };
    }
    return { id, label: label || id, kind: "two", states: [low("上"), high("下")] };
}

function programmable(profile: Board, switches: Config, model: Config): VoiceControl[] {
    const result: VoiceControl[] = [];
    if (!profile.buttons) return result;

    const ids = Array.from({ length: profile.buttons }, (_, i) => `SW${i + 1}`);
    for (const letter of profile.custom) ids.push(`S${letter}`);

    // EdgeTX 2.10/2.11 packs one two-bit field per key, with group flags in the upper bits.
    const legacy = profile.legacy;
    if (legacy && model.functionSwitchConfig === undefined) return result;
    const custom = record(model.customSwitches);
    const names = record(model.switchNames);
    const types = legacy ? integer(model.functionSwitchConfig, 65535) : 0;
    const groups = legacy ? integer(model.functionSwitchGroup, 65535) : 0;
    for (const [index, id] of ids.entries()) {
        let cfg: Config;
        let group: number;
        if (legacy) {
            const type = ["NONE", "TOGGLE", "2POS"][(types >>> (2 * index)) & 3];
            cfg = { type, name: record(names[index]).val };
            group = (groups >>> (2 * index)) & 3;
        } else {
            if (!Object.hasOwn(custom, id)) continue;
            cfg = record(custom[id]);
            if (cfg.type === "GLOBAL") {
                cfg = record(switches[id]);
                group = 0;
            } else {
                group = cfg.group === undefined ? 0 : integer(cfg.group, ids.length / 2);
            }
        }
        const control = makeSwitch(id, cfg, false, group);
        if (control) result.push(control);
    }
    // Selecting one member also releases the previous member. An existing release
    // announcement on any peer can therefore overlap with the selected announcement.
    for (const control of result) {
        if (!control.group) continue;
        for (const other of result) {
            if (control.group === other.group && control !== other) {
                control.states[0].aliases?.push(`${other.id}0`, `!${other.id}2`);
            }
        }
    }
    return result;
}

// StepsCalibData overlays three little-endian calibration words with a count
// and up to five ordered thresholds. Missing calibration must not invent six positions.
function positions(calib: Config) {
    const bytes: number[] = [];
    for (const word of [calib.mid, calib.spanNeg, calib.spanPos]) {
        if (typeof word !== "number" || !Number.isInteger(word) || word < -32768 || word > 32767) return 0;
        bytes.push(word & 255, (word >>> 8) & 255);
    }
    const [count, ...steps] = bytes;
    if (count < 1 || count > steps.length) return 0;
    for (let i = 0; i < count; i++) {
        if (steps[i] <= (steps[i - 1] || 0) || steps[i] > 128) return 0;
    }
    return count + 1;
}

function analogControls(profile: Board, radio: Config, switches: Config) {
    const controls: VoiceControl[] = [];
    const pots = record(radio.potsConfig);
    const calib = record(radio.calib);
    const flex = record(radio.flexSwitches);
    const channels = new Set<string>();
    for (let i = 1; i <= profile.flex; i++) {
        const id = `FL${i}`;
        const channel = name(record(flex[id]).channel);
        if (!channel || !profile.analogs.includes(channel) || record(pots[channel]).type !== "switch") continue;
        if (channels.has(channel)) throw Error(`${channel} 分配了多个开关`);
        channels.add(channel);
        if (!Object.hasOwn(switches, id)) continue;
        const control = makeSwitch(id, record(switches[id]), true);
        if (control) controls.push(control);
    }
    for (const [index, id] of profile.analogs.entries()) {
        const pot = record(pots[id]);
        if (pot.type !== "multipos_switch") continue;
        const count = positions(record(calib[id]));
        if (!count) continue;
        const indexes = Array.from({ length: count }, (_, i) => i);
        const states = indexes.map((i) => state(`6P${index}`, i, `第 ${i + 1} 档`, indexes));
        controls.push({ id, label: name(pot.name) || `共 ${count} 档`, kind: "multi", states });
    }
    return controls;
}

export function voiceHardware(radio: Config, model?: Config) {
    const board = name(radio.board).toLowerCase();
    const version = name(radio.semver);
    const profile = voiceBoard(board, version);
    const switches = record(radio.switchConfig);
    const controls: VoiceControl[] = [];
    let recognized = false;
    for (const letter of profile.switches) {
        const id = `S${letter}`;
        if (!Object.hasOwn(switches, id)) continue;
        recognized = true;
        if (profile.custom.includes(letter)) continue;
        const control = makeSwitch(id, record(switches[id]), profile.threePosition.includes(letter));
        if (control) controls.push(control);
    }
    if (!recognized) throw Error("无法识别遥控器的开关配置");
    controls.push(...analogControls(profile, radio, switches));
    if (model) controls.push(...programmable(profile, switches, model));

    const globals = enabled(radio.radioGFDisabled, model?.radioGFDisabled);
    const noGlobals = model?.noGlobalFunctions;
    return {
        board,
        version,
        controls,
        globalsEnabled: globals && (noGlobals === undefined || integer(noGlobals, 1) === 0),
        modelEnabled: enabled(radio.modelSFDisabled, model?.modelSFDisabled),
        maxName: profile.maxName,
        maxSlots: 64,
    };
}
