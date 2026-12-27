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

import { isMap, isScalar, parseDocument, type YAMLMap } from "yaml";
import { usesTwoFieldTracks, voiceSeries } from "./voiceBoards";

export interface VoiceEdit {
    slot: number;
    trigger: string;
    track: string;
    startup: boolean;
}

export interface VoiceEntry extends VoiceEdit {
    enabled: boolean;
    repeat?: number;
}

export interface VoiceConfig {
    data: Record<string, unknown>;
    entries: VoiceEntry[];
    free: number[];
}

type Patch = { from: number; to: number; value: string };
type Row = { start: number; map: YAMLMap };

const checksumLine = /^checksum: (\d{1,5})(?:\r?\n)+/;
const maxFunctions = 64;

// EdgeTX sdcard_yaml.cpp skips the checksum line, including its CR/LF, before CRC-16/CCITT.
function checksum(body: string) {
    let crc = 0xffff;
    for (const byte of new TextEncoder().encode(body)) {
        crc ^= byte << 8;
        for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
    }
    return crc;
}

function parseEntry(slot: number, row: YAMLMap, twoFields: boolean): VoiceEntry {
    const trigger = row.get("swtch");
    const definition = row.get("def");
    // Older configurations have no enabled flag. Companion may pad the name with NULs.
    const parts = typeof definition === "string" && /^([^,\0]*)\0*,(?:([01]),)?(!?1x|\d{1,3})$/.exec(definition);
    if (!parts || (twoFields && parts[2] !== undefined) || typeof trigger !== "string" || !trigger)
        throw Error(`无法识别第 ${slot + 1} 项播放音轨设置`);
    const [, track, flag, mode] = parts;
    return {
        slot,
        trigger,
        track,
        // playCustomFunctionFile ignores empty names. Keep the placeholder slot occupied.
        enabled: flag !== "0" && trigger !== "NONE" && track.length > 0,
        startup: mode !== "!1x",
        ...(Number(mode) > 0 ? { repeat: Number(mode) } : {}),
    };
}

function parseConfig(text: string, global: boolean, maxSlots: number) {
    if (!Number.isInteger(maxSlots) || maxSlots < 1 || maxSlots > maxFunctions) throw Error("特殊功能数量无效");
    if (!text || text.length > 1024 * 1024 || /[\uFFFD\uFEFF]|\r(?!\n)/.test(text)) throw Error("配置内容或编码无效");
    const doc = parseDocument(text, { stringKeys: true, prettyErrors: false });
    const root = doc.contents;
    if (!isMap(root) || root.flow || doc.errors.length || doc.warnings.length) throw Error("配置 YAML 格式无效");
    let data: Record<string, unknown>;
    try {
        data = doc.toJS({ maxAliasCount: 0 });
    } catch {
        throw Error("配置包含不支持的 YAML 引用");
    }
    if (Object.hasOwn(data, "checksum")) {
        const header = checksumLine.exec(text);
        if (
            !global ||
            !header ||
            header[0].length >= 31 ||
            checksum(text.slice(header[0].length)) !== Number(header[1])
        ) {
            throw Error("配置校验码错误，请重新读取原始文件");
        }
    }
    const twoFields = usesTwoFieldTracks(voiceSeries(data.semver));
    const custom = root.items.find(({ key }) => isScalar(key) && key.value === "customFn");
    const section = custom?.value;
    if (section && !isMap(section) && !(isScalar(section) && section.value === null && !section.source)) {
        throw Error("无法识别特殊功能列表");
    }
    const rows = new Map<number, Row>();
    const entries: VoiceEntry[] = [];
    if (isMap(section)) {
        if (section.flow && section.items.length) throw Error("不支持行内特殊功能列表");
        for (const { key, value } of section.items) {
            const index = isScalar(key) ? String(key.value) : "";
            const slot = Number(index);
            if (
                !/^(0|[1-9]\d?)$/.test(index) ||
                slot >= maxSlots ||
                rows.has(slot) ||
                !key.range ||
                !isMap(value) ||
                value.flow
            ) {
                throw Error("特殊功能位置或格式无效");
            }
            rows.set(slot, { start: key.range[0], map: value });
            const func: unknown = value.get("func");
            if (func === "PLAY_TRACK") entries.push(parseEntry(slot, value, twoFields));
        }
    }
    const free = Array.from({ length: maxSlots }, (_, i) => i).filter((i) => !rows.has(i));
    return { config: { data, entries, free }, root, custom, rows, twoFields };
}

export function readVoiceConfig(text: string, global: boolean, maxSlots = maxFunctions): VoiceConfig {
    return parseConfig(text, global, maxSlots).config;
}

function replaceField(map: YAMLMap, key: string, value: string): Patch {
    const node = map.get(key, true);
    if (!isScalar(node) || !node.range) throw Error("无法修改此播放音轨设置");
    return { from: node.range[0], to: node.range[1], value: JSON.stringify(value) };
}

function lineStart(text: string, pos: number) {
    return text.lastIndexOf("\n", pos - 1) + 1;
}

function lineEnd(text: string, pos: number) {
    const next = text.indexOf("\n", pos);
    return next === -1 ? text.length : next + 1;
}

// EdgeTX 2.8/2.9 read everything after the first comma as the repeat mode.
// An extra enable flag would turn a one-shot announcement into a one-second loop.
function trackDefinition(twoFields: boolean, edit: VoiceEdit, original?: VoiceEntry) {
    const mode = original?.repeat && edit.startup === original.startup ? original.repeat : edit.startup ? "1x" : "!1x";
    return twoFields ? `${edit.track},${mode}` : `${edit.track},1,${mode}`;
}

function formatNewRows(edits: VoiceEdit[], indent: string, eol: string, twoFields: boolean) {
    const sub = indent + indent;
    return edits
        .map((edit) =>
            [
                `${indent}${edit.slot}:`,
                `${sub}swtch: "${edit.trigger}"`,
                `${sub}func: PLAY_TRACK`,
                `${sub}def: "${trackDefinition(twoFields, edit)}"`,
            ].join(eol),
        )
        .join(eol);
}

// Splice source ranges rather than stringifying the entire file: EdgeTX's YAML reader
// expects a limited syntax, and unrelated fields can have firmware-specific formatting.
export function editVoiceConfig(
    text: string,
    global: boolean,
    edits: readonly VoiceEdit[],
    maxSlots = maxFunctions,
): string {
    const { config, root, custom, rows, twoFields } = parseConfig(text, global, maxSlots);
    const patches: Patch[] = [];
    const additions: VoiceEdit[] = [];
    const seen = new Set<number>();
    let removed = 0;
    for (const edit of edits) {
        const { slot, trigger, track, startup } = edit;
        if (seen.has(slot)) throw Error("同一特殊功能位置被重复修改");
        seen.add(slot);
        const row = rows.get(slot);
        const original = config.entries.find((e) => e.slot === slot);
        if (row && !original?.enabled) throw Error("该位置已有其他功能或已停用的语音");
        if (!row && !config.free.includes(slot)) throw Error("没有可用的特殊功能位置");
        if (!track) {
            if (!row || track !== "" || original?.trigger !== trigger) throw Error("找不到要解除的语音绑定");
            if (row.map.items.length !== 3 || !row.map.range) throw Error("该语音含额外设置，无法安全解除");
            patches.push({ from: lineStart(text, row.start), to: row.map.range[1], value: "" });
            removed++;
            continue;
        }
        if (typeof track !== "string" || !/^[a-zA-Z0-9_-]{1,8}$/.test(track)) throw Error("音轨文件名无效");
        if (typeof trigger !== "string" || !/^!?(?:S[A-Z][0-2]|(?:SW|FL)\d[0-2]|6P\d[0-5])$/.test(trigger)) {
            throw Error("开关触发条件无效");
        }
        if (!row) {
            additions.push(edit);
            continue;
        }
        if (trigger !== original?.trigger) patches.push(replaceField(row.map, "swtch", trigger));
        if (track !== original?.track || startup !== original.startup) {
            patches.push(replaceField(row.map, "def", trackDefinition(twoFields, edit, original)));
        }
    }
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const headerStart = custom?.key.range?.[0];
    if (removed === rows.size && removed && !additions.length && headerStart !== undefined) {
        patches.push({ from: lineStart(text, headerStart), to: lineEnd(text, headerStart), value: "" });
    }
    if (additions.length) {
        const section = custom?.value;
        const first = rows.values().next().value;
        const indent = first ? text.slice(lineStart(text, first.start), first.start) : "   ";
        let from = root.range[1];
        if (headerStart !== undefined) {
            from = isMap(section) && section.items.length ? section.range[1] : lineEnd(text, headerStart);
            if (isMap(section) && section.flow)
                patches.push({ from: section.range[0], to: section.range[1], value: "" });
        }
        const separator = text[from - 1] === "\n" ? "" : eol;
        const header = custom ? "" : `customFn: ${eol}`;
        patches.push({
            from,
            to: from,
            value: separator + header + formatNewRows(additions, indent, eol, twoFields) + eol,
        });
    }
    if (!patches.length) return text;
    let result = text;
    for (const p of patches.sort((a, b) => b.from - a.from)) {
        result = result.slice(0, p.from) + p.value + result.slice(p.to);
    }
    if (global) {
        // Preserve all original line breaks; firmware skips any blank lines after the checksum, too.
        const rest = result.startsWith("checksum: ") ? result.replace(/^checksum: \d+/, "") : eol + result;
        const crc = checksum(rest.replace(/^(?:\r?\n)+/, ""));
        result = `checksum: ${crc}${rest}`;
    }
    const updated = readVoiceConfig(result, global, maxSlots);
    for (const { slot, trigger, track, startup } of edits) {
        const entry = updated.entries.find((e) => e.slot === slot);
        if (
            track
                ? !entry?.enabled || entry.track !== track || entry.trigger !== trigger || entry.startup !== startup
                : !updated.free.includes(slot)
        ) {
            throw Error("语音绑定回读校验失败");
        }
    }
    return result;
}
