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

import { computed, ref, shallowRef, watch } from "vue";
import { defineStore } from "pinia";
import { useRadio } from "./device";
import { key, type Edit } from "@/js/edgetx/filesystem";
import {
    audioIndex,
    directTrack,
    freshTrack,
    readAudio,
    readVoiceCard,
    validateAudio,
    voiceOptions,
    voiceScopes,
    type VoiceCard,
} from "@/js/edgetx/voiceCard";
import { bindingEdits, conflicts, currentBinding, type Binding, type BindingRow } from "@/js/edgetx/voiceRules";
import { stageVoice } from "@/js/edgetx/voiceChanges";
import { convert, decode } from "@/js/edgetx/audio";

interface Draft extends Binding {
    title: string;
    scope: string;
    control: string;
    before: string;
    radioBefore: string;
}

export const useVoiceBindings = defineStore("edgetx-voice", () => {
    const radio = useRadio();
    const card = shallowRef<VoiceCard>();
    const scope = ref(""),
        controlId = ref(""),
        trigger = ref("");
    const copies = ref<string[]>([]);
    const drafts = ref(new Map<string, Draft>());
    const error = ref(""),
        loading = ref(false);
    const ready = computed(() => !!card.value && !loading.value && !error.value);
    const board = computed(() => card.value?.global.hardware.board ?? "");
    const version = computed(() => card.value?.global.hardware.version ?? "");
    const language = computed(() => card.value?.language ?? "");
    const maxName = computed(() => card.value?.global.hardware.maxName);
    // A numbered file can point at a different model after a firmware upgrade or a rescan.
    const stale = computed(() => {
        const snapshot = card.value;
        if (!snapshot || !drafts.value.size) return [];
        const files = new Map(voiceScopes(snapshot).map((s) => [s.id, s.before]));
        return [...drafts.value].filter(
            ([, d]) => d.radioBefore !== snapshot.global.before || d.before !== files.get(d.scope),
        );
    });
    const staleLabels = computed(() => [...new Set(stale.value.map(([, d]) => d.title))]);
    const staleScopes = computed(() => new Set(stale.value.map(([, d]) => d.scope)));
    const paused = computed(() => staleScopes.value.has(scope.value));
    const scopes = computed(() =>
        card.value
            ? voiceScopes(card.value).map((s) => ({
                  label: s.title + (s.id === card.value?.active ? " · 当前模型" : ""),
                  value: s.id,
              }))
            : [],
    );
    const file = computed(() => card.value && voiceScopes(card.value).find((s) => s.id === scope.value));
    const controls = computed(() => file.value?.hardware.controls ?? []);
    const control = computed(() => controls.value.find((sw) => sw.id === controlId.value));
    const index = computed(() => audioIndex(radio.entries, radio.changes));
    const options = computed(() => (card.value ? voiceOptions(card.value, index.value) : []));
    const hasDrafts = computed(() => drafts.value.size > 0);
    const progress = ref("");
    const unavailable = computed(() => card.value?.unavailable ?? []);
    const draftLabels = computed(() => [...new Set([...drafts.value.values()].map((d) => d.title))]);
    const draftId = (state: string) => `${scope.value}/${state}`;
    const rows = computed<BindingRow[]>(() => {
        const sw = control.value,
            source = file.value,
            snapshot = card.value;
        if (!sw || !source || !snapshot) return [];
        return sw.states.map((state) => {
            const draft = paused.value ? undefined : drafts.value.get(draftId(state.trigger));
            const val = draft ?? currentBinding(snapshot, source, state.trigger, index.value);
            const issue = val.path ? conflicts(snapshot, source, sw, state.trigger, index.value) : "";
            return { ...val, label: state.label, issue, changed: !!draft };
        });
    });
    const dirty = computed(() => rows.value.some((row) => row.changed));
    const selection = computed(() => {
        const sw = control.value,
            source = file.value;
        return sw && source ? { scope: source, control: sw, rows: rows.value, copies: copies.value } : undefined;
    });
    const issues = computed(() => {
        const request = selection.value,
            source = card.value;
        if (!request || !source) return [];
        const reasons = bindingEdits(source, request, index.value).issues;
        if (copies.value.length && !rows.value.some((r) => r.path)) reasons.push("请先选择要复制的语音");
        if (
            copies.value.some(
                (id) =>
                    staleScopes.value.has(id) ||
                    [...drafts.value.values()].some((d) => d.scope === id && d.control === controlId.value),
            )
        )
            reasons.push("目标模型的此开关仍有草稿，请先处理草稿");
        return reasons;
    });

    watch(
        controls,
        (list) => {
            if (!list.some((sw) => sw.id === controlId.value)) controlId.value = list[0]?.id ?? "";
        },
        { flush: "sync" },
    );
    watch(
        control,
        (sw) => {
            if (!sw?.states.some((s) => s.trigger === trigger.value)) trigger.value = sw?.states[0]?.trigger ?? "";
        },
        { flush: "sync" },
    );
    watch(
        [scope, controlId],
        () => {
            copies.value = [];
        },
        { flush: "sync" },
    );
    watch(
        hasDrafts,
        (value) => {
            radio.voiceDraft = value;
        },
        { flush: "sync" },
    );

    function discardAll() {
        drafts.value.clear();
        copies.value = [];
    }
    function discardStale() {
        for (const [id] of stale.value) drafts.value.delete(id);
    }
    function reset() {
        for (const row of rows.value) drafts.value.delete(draftId(row.trigger));
        copies.value = [];
    }
    function set(state: string, patch: Partial<Pick<Binding, "path" | "startup">>) {
        const source = file.value,
            snapshot = card.value,
            row = rows.value.find((r) => r.trigger === state);
        if (!ready.value || paused.value || !source || !snapshot || !row) return;
        trigger.value = state;
        const path = patch.path ?? row.path;
        const startup = !!path && (patch.startup ?? row.startup);
        const old = currentBinding(snapshot, source, state, index.value);
        if (key(old.path) === key(path) && old.startup === startup) drafts.value.delete(draftId(state));
        else
            drafts.value.set(draftId(state), {
                path,
                startup,
                trigger: state,
                scope: scope.value,
                control: controlId.value,
                before: source.before,
                radioBefore: snapshot.global.before,
                title: `${source.name} · ${controlId.value}`,
            });
    }

    let epoch = 0;
    async function load() {
        const id = ++epoch,
            disk = radio.disk;
        if (!radio.info || radio.scope) {
            loading.value = false;
            card.value = undefined;
            return;
        }
        loading.value = true;
        progress.value = "";
        error.value = "";
        try {
            const snapshot = await readVoiceCard(disk, radio.changes, (title, i, total) => {
                if (id === epoch) progress.value = `${title} ${i} / ${total}`;
            });
            if (id !== epoch || radio.disk !== disk) return;
            if (copies.value.length) {
                const previous = card.value;
                const before = new Map(previous?.models.map((m) => [m.id, m.before]));
                const changed = [scope.value, ...copies.value].some(
                    (id) => !snapshot.models.some((m) => m.id === id && m.before === before.get(id)),
                );
                if (changed || previous?.global.before !== snapshot.global.before) copies.value = [];
            }
            card.value = snapshot;
            if (!voiceScopes(snapshot).some((s) => s.id === scope.value)) scope.value = snapshot.active;
        } catch (e) {
            if (id === epoch) {
                card.value = undefined;
                error.value = (e as Error).message;
            }
        } finally {
            if (id === epoch) loading.value = false;
        }
    }
    watch(
        () => radio.disk,
        () => {
            epoch++;
            card.value = undefined;
            loading.value = false;
            error.value = "";
            scope.value = controlId.value = trigger.value = "";
            discardAll();
        },
        { flush: "sync" },
    );
    watch(
        [
            () => radio.info,
            () =>
                radio.changes
                    .filter((c) => c.voice)
                    .map((c) => c.after)
                    .join("/"),
        ],
        () => {
            if (radio.current === 8 || card.value) void load();
        },
    );

    function audio(path: string) {
        return readAudio(radio.disk, radio.changes, path);
    }
    function quickIssue(state: string) {
        if (!card.value || !file.value || !control.value) return "";
        return conflicts(card.value, file.value, control.value, state, index.value);
    }
    async function submit(quick?: { state: string; startup: boolean; source: string | Blob; name?: string }) {
        const original = selection.value,
            snapshot = card.value;
        if (!original || !snapshot || !ready.value || paused.value) return false;
        const disk = radio.disk;
        const pending = radio.changes;
        let done = false;
        await radio.run(
            "检查语音绑定…",
            async () => {
                let addition: Edit | undefined;
                const request = { ...original };
                if (quick) {
                    const { state, startup, source, name } = quick;
                    if (!request.control.states.some((s) => s.trigger === state)) throw Error("请选择开关状态");
                    let path: string;
                    if (typeof source === "string" && directTrack(snapshot, source)) path = source;
                    else {
                        let wav = typeof source === "string" ? await audio(source) : source;
                        try {
                            await validateAudio(wav, name || "录音");
                        } catch {
                            const buf = await decode(wav);
                            wav = (
                                await convert(buf, {
                                    start: 0,
                                    end: buf.duration,
                                    rate: 16000,
                                    volume: 100,
                                    fadeIn: 0,
                                    fadeOut: 0,
                                })
                            ).blob;
                        }
                        path = freshTrack(snapshot, index.value, name || (typeof source === "string" ? source : ""));
                        addition = { path, data: wav };
                    }
                    request.rows = [{ trigger: state, path, startup, label: "", issue: "", changed: true }];
                    request.copies = [];
                } else if (issues.value.length) throw Error(issues.value.join("；"));
                const tracks = addition ? audioIndex(radio.entries, [...pending, addition]) : index.value;
                const next = await stageVoice(disk, snapshot, pending, request, tracks, addition);
                if (disk !== radio.disk || pending !== radio.changes || card.value !== snapshot)
                    throw Error("配置已改变，请重新检查绑定");
                for (const row of request.rows) drafts.value.delete(`${request.scope.id}/${row.trigger}`);
                copies.value = [];
                radio.changes = next;
                radio.message = next.length
                    ? "语音绑定已加入待修改清单，请查看并应用。"
                    : "绑定已还原，暂无待写入修改。";
                done = true;
            },
            false,
        );
        return done;
    }
    const save = () => submit();
    const quick = (state: string, startup: boolean, source: string | Blob, name?: string) =>
        submit({ state, startup, source, name });
    return {
        scope,
        controlId,
        trigger,
        copies,
        progress,
        unavailable,
        loading,
        error,
        ready,
        board,
        version,
        language,
        maxName,
        staleLabels,
        paused,
        discardStale,
        scopes,
        controls,
        control,
        options,
        rows,
        dirty,
        hasDrafts,
        draftLabels,
        issues,
        load,
        audio,
        quickIssue,
        save,
        quick,
        set,
        reset,
        discardAll,
    };
});
