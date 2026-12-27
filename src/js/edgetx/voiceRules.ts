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

import { key, leaf } from "./filesystem";
import { GLOBAL, trackOf, directTrack, type VoiceCard, type VoiceScope } from "./voiceCard";
import type { VoiceControl } from "./voiceHardware";
import type { VoiceEntry, VoiceEdit } from "./voiceCodec";

export type Binding = { trigger: string; path: string; startup: boolean };
export type BindingRow = Binding & { label: string; issue: string; changed: boolean };

export type Selection = { scope: VoiceScope; control: VoiceControl; rows: Binding[]; copies: string[] };

export function existing(scope: VoiceScope, trigger: string) {
    return scope.entries.filter((e) => e.enabled && e.trigger === trigger);
}

function matching(scope: VoiceScope, state: VoiceControl["states"][number]) {
    return scope.entries.filter(
        (e) => e.enabled && (e.trigger === state.trigger || state.aliases?.includes(e.trigger)),
    );
}

export function currentBinding(
    card: VoiceCard,
    scope: VoiceScope,
    trigger: string,
    index: Map<string, string>,
): Binding {
    const entry = existing(scope, trigger)[0];
    const path = entry?.track ? `${card.folder}/${entry.track}.wav` : "";
    return { trigger, path: index.get(key(path)) ?? path, startup: !!entry?.startup };
}

function automatic(
    card: VoiceCard,
    scope: VoiceScope,
    control: VoiceControl,
    trigger: string,
    index: Map<string, string>,
) {
    if (!scope.name) return;
    const sw = /^(S[A-Z]|SW\d+|FL\d+)([012])$/.exec(trigger);
    const multi = /^6P(\d)(\d)$/.exec(trigger);
    const stem = sw
        ? `${sw[1]}-${["up", "mid", "down"][Number(sw[2])]}`
        : multi
          ? `S${Number(multi[1]) + 1}${Number(multi[2]) + 1}`
          : "";
    if (!stem) return;
    // EdgeTX falls back to spaces only when the underscored model directory is absent.
    const primary = `${card.folder}/${scope.name.replaceAll(" ", "_")}`;
    const dir = index.get(key(primary)) ?? `${card.folder}/${scope.name}`;
    const selected = index.get(key(`${dir}/${stem}.wav`));
    if (selected || !sw || (control.kind !== "group" && control.kind !== "toggle")) return selected;
    // Model audio follows physical press/release, including on latching keys.
    return index.get(key(`${dir}/${sw[1]}-${sw[2] === "0" ? "down" : "up"}.wav`));
}

export function conflicts(
    card: VoiceCard,
    scope: VoiceScope,
    control: VoiceControl,
    trigger: string,
    index: Map<string, string>,
) {
    const state = control.states.find((s) => s.trigger === trigger);
    if (!state) return "无法识别按键状态";
    const global = scope.id === GLOBAL;
    if (global && card.unavailable.length) return `无法检查以下模型的全局冲突 · ${card.unavailable.join("、")}`;
    if (global && !card.models.some((model) => model.hardware.globalsEnabled)) return "当前模型均未启用全局功能";
    if (!global && !scope.hardware.modelEnabled) return `${scope.title} 未启用模型特殊功能`;
    const direct = matching(scope, state);
    const describe = (s: VoiceScope, list: VoiceEntry[]) =>
        `${s.title} · ${control.id} ${state.label} 已触发 ${list.map((e) => `${e.track}.wav`).join("、")}`;
    if (direct.length > 1 || direct.some((e) => e.trigger !== trigger))
        return `${describe(scope, direct)}，请先调整重复或反向条件`;
    if (!global && scope.hardware.globalsEnabled) {
        const list = matching(card.global, state);
        if (list.length) return describe(card.global, list);
    }
    for (const model of global ? card.models : [scope]) {
        if (global && !model.hardware.globalsEnabled) continue;
        // EdgeTX 2.9 still evaluates stored model functions when the menu is hidden.
        if (global && (model.hardware.modelEnabled || model.hardware.series === "2.9")) {
            const list = matching(model, state);
            if (list.length) return describe(model, list);
        }
        const auto = automatic(card, model, control, trigger, index);
        if (auto) return `${model.title} 已有自动播报 ${leaf(auto)}`;
    }
    return "";
}

export function bindingEdits(card: VoiceCard, selection: Selection, index: Map<string, string>) {
    const { scope, control, rows, copies } = selection;
    const updates = new Map<VoiceScope, VoiceEdit[]>();
    const issues = new Set<string>();
    for (const id of new Set([scope.id, ...copies])) {
        const copy = id !== scope.id;
        const dest = copy ? card.models.find((m) => m.id === id) : scope;
        if (!dest || (copy && scope.id === GLOBAL)) {
            issues.add("请选择有效的目标模型");
            continue;
        }
        const other = dest.hardware.controls.find((c) => c.id === control.id);
        if (!other || other.kind !== control.kind || other.group !== control.group) {
            issues.add(`${dest.title} · ${control.id} 按键类型或分组不一致，请重新选择`);
            continue;
        }
        const edits: VoiceEdit[] = [];
        const slots = [...dest.free];
        // Copy only assigned states. An empty source must never erase a target model's binding.
        for (const row of rows) {
            const state = other.states.find((s) => s.trigger === row.trigger);
            if (!state) {
                issues.add(`${dest.title} 不支持 ${row.trigger}`);
                continue;
            }
            const entries = existing(dest, row.trigger);
            const original = entries[0];
            if (!row.path) {
                if (!copy)
                    for (const e of entries)
                        edits.push({ slot: e.slot, trigger: e.trigger, track: "", startup: false });
                continue;
            }
            const track = trackOf(row.path);
            const title = `${dest.title} · ${control.id} ${state.label}`;
            if (!directTrack(card, row.path) || !index.has(key(row.path))) {
                issues.add(`${title} 找不到可用音轨 ${leaf(row.path)}`);
                continue;
            }
            const conflict = conflicts(card, dest, other, row.trigger, index);
            if (conflict) {
                issues.add(copy ? `${title} 绑定 ${leaf(row.path)} 与现有播报冲突 · ${conflict}` : conflict);
                continue;
            }
            if (original && key(original.track) === key(track) && original.startup === row.startup) continue;
            if (copy && original) {
                issues.add(`${title} 已绑定 ${original.track}.wav，请先解除或取消选择此模型`);
                continue;
            }
            const slot = original?.slot ?? slots.shift();
            if (slot === undefined) {
                issues.add(`${dest.title} 没有空闲的特殊功能位置`);
                continue;
            }
            edits.push({ slot, trigger: row.trigger, track, startup: row.startup });
        }
        if (edits.length) updates.set(dest, edits);
    }
    return { updates, issues: [...issues] };
}
