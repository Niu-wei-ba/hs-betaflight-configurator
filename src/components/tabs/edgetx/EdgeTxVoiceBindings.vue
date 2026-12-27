<!--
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
 -->

<template>
    <div class="etx-stack @container/voices" :aria-busy="v.loading">
        <div v-if="!quick" class="etx-row">
            <h3>语音绑定</h3>
            <span v-if="v.ready" class="etx-note"
                >{{ v.board.toUpperCase() }} · EdgeTX {{ v.version }} · {{ v.language }}</span
            >
            <UButton
                v-if="r.can('SOUNDS')"
                color="neutral"
                variant="outline"
                icon="i-lucide-mic"
                class="ms-auto"
                @click="r.current = 1"
                >{{ r.editorDraft ? "继续编辑未保存的语音" : "导入音频或录音" }}</UButton
            >
        </div>
        <div v-if="!r.info || r.scope" class="etx-panel etx-stack">
            <p>请选择包含 RADIO、MODELS 和 SOUNDS 的 SD 卡根目录或完整备份，读取遥控器的开关和模型。</p>
            <div v-if="!quick" class="etx-row">
                <UButton v-if="r.canPick" icon="i-lucide-folder-open" @click="r.connect">选择 SD 卡</UButton>
                <EdgeTxPick label="打开备份 ZIP" accept=".zip" @pick="r.importCard" />
                <EdgeTxPick label="导入只读目录" folder @pick="r.importCard" />
            </div>
        </div>
        <p v-else-if="v.loading" role="status" class="etx-row">
            <UIcon name="i-lucide-loader-circle" class="animate-spin" />{{ v.progress || "正在读取开关和模型…" }}
        </p>
        <div v-else-if="v.error" class="etx-row etx-error" role="alert">
            <span class="flex-1">{{ v.error }}</span>
            <UButton color="neutral" variant="outline" @click="v.load()">重新读取</UButton>
        </div>
        <template v-else-if="v.ready">
            <div v-if="v.staleLabels.length" role="alert" class="etx-error etx-row">
                <span>遥控器或模型配置已变化，已暂停 {{ v.staleLabels.join("、") }} 的草稿。</span>
                <UButton color="neutral" variant="outline" @click="v.discardStale()">清除失效草稿</UButton>
            </div>
            <div v-if="quick" class="etx-row">
                <div class="min-w-0 flex-1">
                    <strong>{{ quick.title }}</strong>
                    <p class="etx-note">
                        {{ v.board.toUpperCase() }} · {{ v.language }} ·
                        {{ reuse ? "使用已有音轨" : "另存为新音轨，保留原文件" }}
                    </p>
                </div>
                <UButton
                    variant="outline"
                    color="neutral"
                    :icon="playIcon('quick')"
                    :loading="loading === 'quick'"
                    @click="preview('quick', quick.source)"
                    >{{ active === "quick" ? "停止" : "试听" }}</UButton
                >
            </div>
            <div class="grid gap-3 @lg/voices:grid-cols-2">
                <div class="min-w-0 space-y-1">
                    <label for="etx-voice-scope" class="font-medium">生效范围</label>
                    <USelectMenu
                        id="etx-voice-scope"
                        v-model="v.scope"
                        :ui="quick ? { content: 'z-3002' } : undefined"
                        value-key="value"
                        :items="v.scopes"
                        placeholder="选择全局或模型"
                        class="w-full"
                        :search-input="{ placeholder: '搜索模型或文件名' }"
                    >
                        <template #empty>没有匹配的模型</template>
                    </USelectMenu>
                    <details v-if="v.unavailable?.length" class="etx-note">
                        <summary class="cursor-pointer">{{ v.unavailable.length }} 个模型无法载入，查看原因</summary>
                        <ul class="list-disc ps-5">
                            <li v-for="reason in v.unavailable" :key="reason">{{ reason }}</li>
                        </ul>
                    </details>
                </div>
                <div class="min-w-0 space-y-1">
                    <label for="etx-voice-control" class="font-medium">开关或按键</label>
                    <USelectMenu
                        id="etx-voice-control"
                        v-model="v.controlId"
                        :ui="quick ? { content: 'z-3002' } : undefined"
                        value-key="value"
                        :items="controls"
                        :disabled="!controls.length"
                        placeholder="选择开关或按键"
                        class="w-full"
                        :search-input="{ placeholder: '搜索开关、按键或名称' }"
                    >
                        <template #empty>没有匹配的开关或按键</template>
                    </USelectMenu>
                </div>
            </div>
            <p v-if="!v.scope" class="etx-note">未识别到当前模型，请手动选择生效范围。</p>
            <p v-else-if="v.paused" class="etx-note">请先清除失效草稿，再按当前配置重新绑定。</p>
            <p v-else-if="!v.control" class="etx-note">当前范围没有可用的开关或按键，请检查模型设置。</p>
            <template v-else>
                <p v-if="v.scope === 'global'" class="etx-note">
                    全局绑定对启用全局功能的模型生效。可编程按键请在单个模型中设置，再复制到其他模型。
                </p>
                <p v-else-if="v.control.kind === 'group'" class="etx-note">互斥组仅播报新选中的按键。</p>
                <template v-if="quick">
                    <div class="etx-row">
                        <label for="etx-voice-state" class="font-medium">触发状态</label>
                        <USelect
                            id="etx-voice-state"
                            v-model="v.trigger"
                            :ui="{ content: 'z-3002' }"
                            :items="states"
                            class="min-w-28 flex-1"
                            placeholder="选择状态"
                        />
                        <UCheckbox v-model="startup" label="启动播报" />
                    </div>
                    <p v-if="current?.path && !quickIssue" class="etx-note">
                        {{ current.changed ? "此状态的草稿" : "此状态已绑定" }} {{ leaf(current.path) }}，{{
                            sameBinding ? "无需重复绑定。" : "加入清单后将更新此状态。"
                        }}
                    </p>
                </template>
                <template v-else>
                    <p v-if="v.maxName === 6" class="etx-note">
                        音轨名最多 6 个字符（不含
                        .wav）。文件名过长时，可在「语音管理」中点击「绑定到开关」自动另存短文件名。
                    </p>
                    <p v-if="!v.options.length" class="etx-note">
                        当前语言没有可用音轨。请在语音管理中选择音频或录音，再点击「绑定到开关」。
                    </p>
                    <div class="etx-panel">
                        <div
                            class="hidden grid-cols-[5rem_1fr_9.5rem_6rem] items-center gap-2 pb-2 text-sm text-muted @xl/voices:grid"
                            aria-hidden="true"
                        >
                            <span>触发状态</span><span>绑定语音</span><span>操作</span><span>启动播报</span>
                        </div>
                        <div
                            v-for="row in v.rows"
                            :key="row.trigger"
                            class="border-default py-3 not-first:border-t last:pb-0"
                        >
                            <div
                                class="grid min-w-0 grid-cols-[1fr_auto] items-center gap-2 @xl/voices:grid-cols-[5rem_1fr_9.5rem_6rem]"
                            >
                                <label :for="'voice-' + row.trigger" class="font-medium">
                                    {{ row.label }}<span v-if="row.changed" class="ms-1 text-xs text-muted">已改</span>
                                </label>
                                <USelectMenu
                                    :id="'voice-' + row.trigger"
                                    :model-value="row.path || silent"
                                    value-key="value"
                                    :items="tracks"
                                    :virtualize="tracks.length > 100"
                                    :aria-label="v.controlId + ' ' + row.label + '绑定语音'"
                                    :placeholder="row.path ? leaf(row.path) : '不播报'"
                                    class="col-span-2 min-w-0 w-full @xl/voices:col-span-1"
                                    :search-input="{ placeholder: '搜索用途或文件名' }"
                                    :filter-fields="['label', 'value']"
                                    @update:model-value="setTrack(row.trigger, $event === silent ? '' : $event)"
                                >
                                    <template #empty>没有匹配的语音</template>
                                </USelectMenu>
                                <div class="col-span-2 flex gap-1 @xl/voices:col-span-1">
                                    <UButton
                                        color="neutral"
                                        size="sm"
                                        variant="outline"
                                        :icon="playIcon(row.trigger)"
                                        :aria-label="
                                            (active === row.trigger ? '停止试听' : '试听') + v.controlId + row.label
                                        "
                                        :loading="loading === row.trigger"
                                        :disabled="!row.path"
                                        @click="preview(row.trigger, row.path)"
                                        >{{ active === row.trigger ? "停止" : "试听" }}</UButton
                                    >
                                    <UButton
                                        color="neutral"
                                        size="sm"
                                        variant="ghost"
                                        icon="i-lucide-x"
                                        :disabled="!row.path"
                                        :aria-label="'清空' + v.controlId + row.label + '绑定'"
                                        @click="setTrack(row.trigger, '')"
                                        >清空</UButton
                                    >
                                </div>
                                <UCheckbox
                                    class="col-start-2 row-start-1 @xl/voices:col-auto @xl/voices:row-auto"
                                    :model-value="row.startup"
                                    :disabled="!row.path"
                                    :aria-label="v.controlId + ' ' + row.label + '启动播报'"
                                    :ui="{ label: '@xl/voices:sr-only' }"
                                    label="启动播报"
                                    @update:model-value="v.set(row.trigger, { startup: $event === true })"
                                />
                            </div>
                            <p v-if="row.issue" class="mt-2 text-error" role="alert">{{ row.issue }}</p>
                        </div>
                    </div>
                    <div v-if="targets.length" class="space-y-1">
                        <label for="etx-voice-copies" class="font-medium">复制到其他模型</label>
                        <USelectMenu
                            id="etx-voice-copies"
                            v-model="v.copies"
                            multiple
                            value-key="value"
                            :items="targets"
                            placeholder="可选，支持多选"
                            class="w-full"
                            :search-input="{ placeholder: '搜索目标模型' }"
                        >
                            <template #empty>没有匹配的目标模型</template>
                        </USelectMenu>
                        <p v-if="v.copies.length" class="etx-note">
                            将 {{ v.controlId }} 已绑定的状态复制到 {{ v.copies.length }} 个模型，未绑定的状态保持不变。
                        </p>
                    </div>
                </template>
                <p class="etx-note">进入对应状态时播报一次。勾选「启动播报」后，开机或切换模型时处于该状态也会播放。</p>
            </template>
            <p v-if="playError" class="etx-error" role="alert">{{ playError }}</p>
            <div v-if="problems.length" class="etx-error" role="alert">
                <p v-for="problem in problems" :key="problem">{{ problem }}</p>
            </div>
            <p v-if="!quick && v.hasDrafts && !v.staleLabels.length" class="etx-note" role="status">
                {{ v.draftLabels.join("、") }} 尚未加入清单。请按开关分别加入。
            </p>
            <EdgeTxProgress v-if="quick && r.busy" />
            <div class="etx-row justify-end">
                <span v-if="v.control" class="etx-note me-auto" aria-live="polite">
                    {{ v.controlId }}
                    {{ quick ? current?.label : `已绑定 ${v.rows.filter((row) => row.path).length} 个状态` }}
                </span>
                <UButton v-if="quick" color="neutral" variant="ghost" :disabled="!!r.busy" @click="emit('close')"
                    >取消</UButton
                >
                <UButton
                    v-else
                    color="neutral"
                    variant="outline"
                    :disabled="!v.dirty && !v.copies.length"
                    @click="v.reset()"
                    >撤销本开关修改</UButton
                >
                <UButton icon="i-lucide-list-plus" :loading="saving" :disabled="!canSave || !!r.busy" @click="save">
                    加入待修改清单
                </UButton>
            </div>
        </template>
    </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { leaf } from "@/js/edgetx/filesystem";
import { useRadio } from "@/stores/edgetx/device";
import { useVoiceBindings } from "@/stores/edgetx/voice";
import EdgeTxPick from "./EdgeTxPick.vue";
import EdgeTxProgress from "./EdgeTxProgress.vue";

const props = defineProps<{ quick?: { source: string | Blob; title: string; name?: string } }>();
const emit = defineEmits<{ close: [saved?: boolean] }>();
const r = useRadio();
const v = useVoiceBindings();
const startup = ref(false);
const saving = ref(false);
const quickError = ref("");
const active = ref("");
const loading = ref("");
const playError = ref("");
let player: HTMLAudioElement | undefined;
let request = 0;
const kindNames = {
    two: "两段开关",
    three: "三段开关",
    momentary: "回弹按键",
    toggle: "切换按键",
    group: "互斥按键",
    multi: "多档开关",
};
const controls = computed(() =>
    v.controls.map(({ id, label, kind }) => ({
        label: [...new Set([id, label, kindNames[kind]])].filter(Boolean).join(" · "),
        value: id,
    })),
);
const targets = computed(() =>
    v.scope === "global" ? [] : v.scopes.filter((s) => s.value !== "global" && s.value !== v.scope),
);
const silent = "silent";
const tracks = computed(() => [{ label: "不播报", value: silent }, ...v.options]);
const states = computed(() => v.rows.map((row) => ({ label: row.label, value: row.trigger })));
const current = computed(() => v.rows.find((row) => row.trigger === v.trigger));
const reuse = computed(() => v.options.some((item) => item.value === props.quick?.source));
const sameBinding = computed(
    () =>
        reuse.value &&
        !current.value?.changed &&
        current.value?.path === props.quick?.source &&
        current.value?.startup === startup.value,
);
const quickIssue = computed(() => (props.quick && v.trigger ? v.quickIssue(v.trigger) : ""));
const problems = computed(() =>
    props.quick
        ? [quickIssue.value || quickError.value].filter(Boolean)
        : v.issues.filter((issue) => !v.rows.some((row) => row.issue === issue)),
);
const canSave = computed(
    () =>
        !v.paused &&
        !!v.control &&
        (props.quick
            ? !!current.value && !quickIssue.value && !sameBinding.value
            : (v.dirty || v.copies.length > 0) && !v.issues.length && !v.rows.some((row) => row.issue)),
);

onMounted(() => {
    if (r.info && !r.scope) void v.load();
});
watch(
    [() => v.scope, () => v.controlId, () => v.trigger, () => current.value?.startup],
    () => {
        stop();
        startup.value = current.value?.startup ?? false;
        quickError.value = "";
    },
    { immediate: true },
);
watch(
    () => r.error,
    (error) => {
        if (error && props.quick && saving.value) quickError.value = error;
    },
    { flush: "sync" },
);

function setTrack(trigger: string, path?: string) {
    if (active.value === trigger || loading.value === trigger) stop();
    v.set(trigger, path ? { path } : { path: "", startup: false });
}
async function save() {
    if (!canSave.value || saving.value || r.busy) return;
    saving.value = true;
    quickError.value = "";
    try {
        const source = props.quick;
        if (source) {
            if (await v.quick(v.trigger, startup.value, source.source, source.name)) emit("close", true);
        } else await v.save();
    } finally {
        saving.value = false;
    }
}

function playIcon(id: string) {
    return active.value === id ? "i-lucide-square" : "i-lucide-play";
}
function stop() {
    request++;
    playError.value = active.value = loading.value = "";
    if (!player) return;
    player.pause();
    URL.revokeObjectURL(player.src);
    player = undefined;
}
async function preview(id: string, source: string | Blob) {
    const replay = active.value !== id;
    stop();
    if (!replay) return;
    const token = request;
    loading.value = id;
    try {
        const file = source instanceof Blob ? source : await v.audio(source);
        if (token !== request) return;
        player = new Audio(URL.createObjectURL(file));
        player.onended = () => {
            if (token === request) stop();
        };
        await player.play();
        if (token !== request) return;
        loading.value = "";
        active.value = id;
    } catch (error) {
        if (token !== request) return;
        stop();
        playError.value = error instanceof Error ? error.message : "无法试听，请检查音频文件。";
    }
}
onUnmounted(stop);
</script>
