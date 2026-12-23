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

import { plan, needsVoiceCheck, configPath, directWav, type Change } from "./changes";
import { key, leaf, hash, type Disk, type Edit } from "./filesystem";
import { editVoiceConfig } from "./voiceCodec";
import {
    GLOBAL,
    readAudio,
    readVoiceCard,
    validateAudio,
    voiceScopes,
    audioIndex,
    type VoiceCard,
    type VoiceScope,
} from "./voiceCard";
import { bindingEdits, conflicts, existing, type Selection } from "./voiceRules";

export interface VoiceChange {
    title: string;
    bindings: Map<string, string>;
    dependencies: Map<string, string>;
    tracks: Map<string, string>;
}

const fingerprint = (scope: VoiceScope) => [key(scope.path), scope.before] as const;

function guardSources(card: VoiceCard, items: Change[]) {
    const actual = new Map(voiceScopes(card).map(fingerprint));
    for (const c of items) {
        const guard = c.voice;
        if (!guard) continue;
        if (
            guard.dependencies.size !== actual.size ||
            [...actual].some(([path, digest]) => guard.dependencies.get(path) !== digest)
        ) {
            throw Error("遥控器或模型配置已更改，请清空待修改清单并重新扫描");
        }
    }
}

export async function stageVoice(
    disk: Disk,
    card: VoiceCard,
    pending: Change[],
    selection: Selection,
    index: Map<string, string>,
    audio?: Edit,
) {
    if (pending.some((c) => configPath.test(c.path) && !c.voice)) throw Error("请先处理清单中的其他遥控器配置修改");
    guardSources(card, pending);
    const { updates, issues } = bindingEdits(card, selection, index);
    if (issues.length) throw Error(issues.join("；"));
    if (!updates.size) throw Error("已是相同绑定，无需重复加入");
    const targets = new Map<string, { file: VoiceScope; meta: VoiceChange }>();
    const edits: Edit[] = audio ? [audio] : [];
    const dependencies = new Map(voiceScopes(card).map(fingerprint));
    for (const [file, patches] of updates) {
        const global = file.id === GLOBAL;
        const text = editVoiceConfig(file.text, global, patches, file.hardware.maxSlots);

        const path = key(file.path);
        const previous = pending.find((c) => key(c.path) === path)?.voice;
        const bindings = new Map(previous?.bindings);
        for (const { trigger, track, startup } of patches) {
            const control = selection.control;
            const state = control.states.find((item) => item.trigger === trigger)!;
            const action = track ? `${track}.wav${startup ? "（含启动）" : ""}` : "解除绑定";
            bindings.set(trigger, `${control.id} ${state.label} · ${action}`);
        }
        targets.set(path, {
            file,
            meta: { title: file.title, bindings, dependencies, tracks: previous?.tracks ?? new Map() },
        });
        edits.push({ path: file.path, data: new Blob([text]) });
    }
    const keep = pending.filter((c) => !targets.has(key(c.path)));
    const result = await plan(disk, edits, keep);
    for (const c of result) {
        const target = targets.get(key(c.path));
        if (target) {
            if (c.before !== target.file.before) throw Error(`配置文件已变化，请重新扫描 ${c.path}`);
            c.voice = target.meta;
        }
    }
    // A recording is always a new file, even if another application used the name during editing.
    if (audio && result.find((c) => key(c.path) === key(audio.path))?.before !== null)
        throw Error("音轨名称已被占用，请重新选择");
    const checked = await validateVoiceChanges(disk, result);
    for (const { meta } of targets.values()) meta.tracks = checked;
    return result;
}

// Validate the final file set again for review/export and for restores that remove a previously added track.
export async function validateVoiceChanges(disk: Disk, items: Change[]) {
    const checked = new Map<string, string>();
    if (!needsVoiceCheck(items)) return checked;
    const bound = items.some((c) => c.voice);
    if (!bound && (disk.scope || !(await disk.list("")).some((e) => e.dir && key(e.path) === "radio"))) return checked;
    const card = await readVoiceCard(disk, items, undefined, !bound);
    guardSources(card, items);
    const removals = new Set(items.filter((c) => c.data === null && directWav.test(c.path)).map((c) => key(c.path)));
    if (removals.size && card.unavailable.length)
        throw Error(`有模型无法检查音轨引用，请先核对 ${card.unavailable.join("、")}`);
    const configs = voiceScopes(card);
    for (const file of configs)
        for (const e of file.entries) {
            const path = key(`${card.folder}/${e.track}.wav`);
            if (removals.has(path)) throw Error(`${file.title} 的 ${e.trigger} 仍引用 ${e.track}.wav，请先解除绑定`);
        }
    if (!bound) return checked;
    const scan = await disk.list(card.folder).catch(async (e) => {
        if ((await disk.read(card.folder)) === null) return [];
        throw e;
    });
    const entries = [...scan];
    const guards = items.filter((c) => c.voice);
    const global = guards.some((c) => key(c.path) === key(card.global.path));
    const folders = new Set<string>();
    for (const model of card.models) {
        if (!global && !guards.some((c) => key(c.path) === key(model.path))) continue;
        folders.add(key(model.name.replaceAll(" ", "_")));
        folders.add(key(model.name));
    }
    for (const folder of scan) {
        if (folder.dir && folders.has(key(leaf(folder.path)))) entries.push(...(await disk.list(folder.path)));
    }
    const tracks = audioIndex(entries, items);
    const seen = new Set<string>();
    for (const item of scan) {
        const id = key(item.path);
        if (seen.has(id)) throw Error(`语音文件或目录重名，请核对 ${item.path}`);
        seen.add(id);
    }
    for (const c of guards) {
        const file = configs.find((s) => key(s.path) === key(c.path));
        if (!file || (await hash(c.data)) !== c.after) throw Error(`待写入配置异常，请重新扫描 ${c.path}`);
        for (const trigger of c.voice!.bindings.keys()) {
            const entry = existing(file, trigger)[0];
            if (!entry) continue;
            const control = file.hardware.controls.find((sw) => sw.states.some((s) => s.trigger === trigger));
            if (!control) throw Error(`${file.title} 无法识别 ${trigger}`);
            const issue = conflicts(card, file, control, trigger, tracks);
            if (issue) throw Error(issue);
            const name = key(`${card.folder}/${entry.track}.wav`);
            const path = tracks.get(name);
            if (!path || !directWav.test(path)) throw Error(`绑定音轨缺失 ${entry.track}.wav`);
            if (!checked.has(name)) {
                const audio = await readAudio(disk, items, path);
                await validateAudio(audio, path);
                checked.set(name, (await hash(audio))!);
            }
            const expected = c.voice!.tracks.get(name);
            if (expected && checked.get(name) !== expected) throw Error(`音轨内容已改变，请清空清单并重新核对 ${path}`);
        }
    }
    return checked;
}
