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
    <div class="etx-stack">
        <div class="etx-row">
            <h3>语音管理</h3>
            <UButton color="neutral" variant="outline" @click="newTrack">新增音轨</UButton>
            <EdgeTxPick label="批量转换" multiple accept="audio/*" @pick="batch" />
            <EdgeTxPick
                label="语音包 ZIP"
                accept=".zip"
                @pick="(files) => r.run('读取语音包…', () => r.ingest(files))"
            />
        </div>
        <p v-if="!r.language || custom" class="etx-note">
            在上方选择语音语言后即可写入。新增音轨后，在遥控器的特殊功能中选择「播放音轨」。
        </p>
        <div class="etx-grid">
            <div class="etx-panel etx-stack">
                <div class="etx-row">
                    <UInput
                        class="max-w-full"
                        v-model="query"
                        aria-label="搜索语音"
                        placeholder="搜索用途或文件名"
                    /><USelect aria-label="语音类别" v-model="group" :items="groups" class="w-32 max-w-full" />
                </div>
                <div class="etx-list etx-voices">
                    <button
                        v-for="e in filtered"
                        :key="e.path"
                        class="etx-row"
                        :class="{ chosen: key(e.path) === key(target) }"
                        @click="select(e.path)"
                    >
                        <code>{{ e.path.slice(base.length) }}</code
                        ><span>{{ label(e.path) }}</span>
                    </button>
                </div>
                <p>{{ filtered.length }} 个音频</p>
                <div class="etx-row">
                    <UButton
                        v-for="n in ['hello', 'bye']"
                        :key="n"
                        color="neutral"
                        variant="outline"
                        @click="select(base + 'SYSTEM/' + n + '.wav')"
                        >{{ n === "hello" ? "开机语音" : "关机语音" }}</UButton
                    >
                </div>
                <p class="etx-note">
                    批量转换按文件名匹配当前分类。选「系统提示」或「数字播报」时写入
                    SYSTEM，其他分类写入语言目录。全部转好后可导出 ZIP。
                </p>
            </div>
            <div class="etx-panel etx-stack">
                <h3>{{ label(target) }}</h3>
                <label v-if="custom"
                    >文件名 <UInput class="max-w-full" v-model="name" maxlength="6" placeholder="track1" />.wav</label
                >
                <code>{{ r.language ? target : "请选择语言" }}</code>
                <EdgeTxPreview v-if="original" :path="target" />
                <div class="etx-row">
                    <EdgeTxPick
                        label="导入音频"
                        accept="audio/*,.wav,.mp3,.m4a,.flac,.ogg"
                        @pick="(files) => load(files[0])"
                    />
                    <UButton v-if="state === 'inactive'" icon="i-lucide-mic" @click="r.run('申请麦克风权限…', start)"
                        >录音</UButton
                    >
                    <template v-else
                        ><UButton @click="pause">{{ state === "paused" ? "继续" : "暂停" }}</UButton
                        ><UButton color="error" @click="stop">停止录音</UButton></template
                    >
                </div>
                <template v-if="source">
                    <p>{{ meta }} · {{ source.duration.toFixed(2) }} 秒</p>
                    <div class="etx-trim" @pointerdown="begin" @pointermove="drag" @lostpointercapture="active = null">
                        <canvas ref="wave" class="etx-wave" width="850" height="130" aria-label="音频波形" />
                        <div
                            class="etx-selection"
                            :style="{ left: position('start'), right: 100 - (p.end / source.duration) * 100 + '%' }"
                        ></div>
                        <button
                            v-for="side in sides"
                            :key="side"
                            type="button"
                            role="slider"
                            class="etx-handle"
                            :class="side"
                            :aria-label="side === 'start' ? '选区起点' : '选区终点'"
                            :aria-valuenow="p[side]"
                            :aria-valuetext="p[side].toFixed(3) + ' 秒'"
                            :aria-valuemin="limits(side)[0]"
                            :aria-valuemax="limits(side)[1]"
                            :style="{ left: position(side) }"
                            @pointerdown.stop="begin($event, side)"
                            @keydown="step($event, side)"
                        >
                            <UIcon name="i-lucide-grip-vertical" />
                        </button>
                    </div>
                    <div class="etx-row">
                        <label v-for="side in sides" :key="side"
                            >{{ side === "start" ? "开始" : "结束" }} (秒)
                            <UInput
                                type="number"
                                class="w-24"
                                :model-value="Number(p[side].toFixed(3))"
                                :min="limits(side)[0]"
                                :max="limits(side)[1]"
                                step="0.001"
                                @change="editTime($event, side)"
                            />
                        </label>
                        <strong>已选 {{ (p.end - p.start).toFixed(3) }} 秒</strong>
                        <UButton variant="outline" @click="trim">去首尾静音</UButton>
                        <UButton
                            variant="ghost"
                            @click="
                                p.start = 0;
                                p.end = source.duration;
                            "
                            >全选</UButton
                        >
                    </div>
                </template>
                <div class="etx-row">
                    <label
                        >音量 {{ p.volume }}%
                        <USlider aria-label="音量" class="w-40" v-model="p.volume" :min="0" :max="300"
                    /></label>
                    <label><UCheckbox v-model="p.normalize" />归一化</label>
                    <label>淡入 ms<UInput class="w-24" v-model.number="p.fadeIn" type="number" min="0" /></label>
                    <label>淡出 ms<UInput class="w-24" v-model.number="p.fadeOut" type="number" min="0" /></label>
                    <label
                        >输出
                        <USelect
                            aria-label="输出采样率"
                            v-model="p.rate"
                            :items="[
                                { label: '16 kHz', value: 16000 },
                                { label: '32 kHz', value: 32000 },
                            ]"
                            class="w-32 max-w-full"
                        />单声道 PCM 16 bit</label
                    >
                </div>
                <div v-if="source" class="etx-row">
                    <UButton variant="outline" @click="process('play')">试听转换效果</UButton>
                    <UButton variant="outline" @click="process('export')">导出 WAV</UButton>
                    <UButton :disabled="!r.language" @click="process('stage')">加入修改</UButton>
                </div>
                <audio v-if="processed" :src="processed" controls autoplay />
                <div v-if="original" class="etx-row">
                    <UButton variant="ghost" @click="r.recoverPath(target)">恢复原音</UButton>
                    <template v-if="!target.toLowerCase().includes('/system/')"
                        ><UButton color="error" variant="ghost" @click="r.queue([{ path: target, data: null }])"
                            >删除</UButton
                        ></template
                    >
                </div>
            </div>
        </div>
    </div>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, reactive, watch, onUnmounted, watchPostEffect } from "vue";
import { useRadio } from "@/stores/edgetx/device";
import { convert, decode, voiceLabel as label, track } from "@/js/edgetx/audio";
import { wavInfo } from "@/js/edgetx/profiles";
import { download, leaf, key, type Edit } from "@/js/edgetx/filesystem";
import { useRecording } from "@/composables/edgetx/useRecording";
import EdgeTxPick from "./EdgeTxPick.vue";
import EdgeTxPreview from "./EdgeTxPreview.vue";
const r = useRadio();
const groups = ["全部", "系统提示", "数字播报", "自定义音轨", "模型及脚本"];
const group = ref("全部"),
    query = ref(""),
    custom = ref(false),
    name = ref("track1");
const base = computed(() => `SOUNDS/${r.language}/`);
const target = computed(() =>
    custom.value ? `${base.value + name.value}.wav` : r.sound || `${base.value}SYSTEM/hello.wav`,
);
const original = computed(() => r.info?.audio.find((e) => key(e.path) === key(target.value)));
const filtered = computed(() =>
    (r.info?.audio ?? [])
        .filter((e) => {
            if (!key(e.path).startsWith(key(base.value)) || !key(e.path + label(e.path)).includes(key(query.value)))
                return false;
            const rel = e.path.slice(base.value.length);
            const n = /^system\/\d+\.wav$/i.test(rel) ? 2 : /^system\//i.test(rel) ? 1 : rel.includes("/") ? 4 : 3;
            return group.value === "全部" || group.value === groups[n];
        })
        .sort((a, b) => a.path.localeCompare(b.path)),
);
const source = shallowRef<AudioBuffer>(),
    wave = ref<HTMLCanvasElement>(),
    meta = ref(""),
    processed = ref("");
const p = reactive({ start: 0, end: 0, volume: 100, normalize: false, rate: 16000, fadeIn: 0, fadeOut: 0 });
const { state, start, pause, stop } = useRecording(load);
let serial = 0;
function release() {
    if (processed.value) URL.revokeObjectURL(processed.value);
    processed.value = "";
}
onUnmounted(() => {
    serial++;
    release();
});
watch(p, release);
async function read(file: Blob, id: number) {
    const head = wavInfo(new DataView(await file.slice(0, 4096).arrayBuffer()), file.size);
    const audio = await decode(file);
    if (id !== serial) return;
    meta.value = head
        ? `${head.rate} Hz · ${head.channels} 声道 · ${head.bits} bit${head.valid ? "" : " · 建议转换"}`
        : "已解码音频";
    source.value = audio;
    p.start = 0;
    p.end = audio.duration;
    release();
}
function load(file: Blob) {
    const id = ++serial;
    void r.run("正在解码…", () => read(file, id));
}
function newTrack() {
    custom.value = true;
    r.sound = "";
}
function select(path: string) {
    custom.value = false;
    r.sound = path;
}
watch(
    () => [r.sound, r.language, r.info, custom.value] as const,
    async () => {
        const id = ++serial;
        source.value = undefined;
        release();
        if (!original.value || custom.value) return;
        try {
            const file = await r.disk.read(original.value.path);
            if (file instanceof Blob) await read(file, id);
        } catch {
            if (id === serial) r.error = "原音频解码失败，可重新导入替换。";
        }
    },
    { immediate: true },
);
function process(action: string) {
    void r.run("转换音频…", async () => {
        const { blob, clipped } = await convert(source.value!, p);
        if (clipped && action !== "play" && !confirm("音量过大可能产生削波，继续？")) return;
        if (action === "play") {
            release();
            processed.value = URL.createObjectURL(blob);
            if (clipped) r.error = "检测到削波，请降低音量。";
            return;
        }
        if (custom.value && track(name.value) !== leaf(target.value)) throw Error("请输入不含扩展名的音轨名称");
        if (action === "export") download(blob, leaf(target.value));
        else await r.stage([{ path: target.value, data: blob }]);
    });
}
function batch(files: File[]) {
    void r.run("批量转换…", async () => {
        if (!r.language) throw Error("请先选择语言");
        const edits: Edit[] = [];
        for (const file of files) {
            r.progress("批量转码", edits.length, files.length);
            const stem = file.name.replace(/\.[^.]+$/, "");
            const system = groups.slice(1, 3).includes(group.value);
            const path = base.value + (system ? `SYSTEM/${stem}.wav` : track(stem));
            const buf = await decode(file);
            const result = await convert(buf, { ...p, start: 0, end: buf.duration });
            if (result.clipped) throw Error(`${file.name} 出现削波，请降低音量`);
            edits.push({ path, data: result.blob });
        }
        await r.stage(edits);
    });
}
watchPostEffect(() => {
    const a = source.value,
        canvas = wave.value,
        ctx = canvas?.getContext("2d");
    if (!a || !ctx || !canvas) return;
    const data = a.getChannelData(0),
        w = canvas.width,
        h = canvas.height;
    const style = getComputedStyle(canvas);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = style.getPropertyValue("--text");
    for (let i = 0; i < w; i++) {
        let peak = 0;
        for (let j = Math.floor((i * data.length) / w); j < ((i + 1) * data.length) / w; j++)
            peak = Math.max(peak, Math.abs(data[j]));
        ctx.fillRect(i, (h / 2) * (1 - peak), 1, Math.max(1, h * peak));
    }
});
const sides = ["start", "end"] as const;
type Side = (typeof sides)[number];
let active: { side: Side; pointer: number; offset: number } | null = null;
function position(side: Side) {
    return `${(p[side] / source.value!.duration) * 100}%`;
}
function limits(side: Side) {
    const a = source.value!;
    const gap = Math.min(0.001, a.duration);
    return side === "start" ? [0, Math.max(0, p.end - gap)] : [Math.min(a.duration, p.start + gap), a.duration];
}
function setTime(side: Side, time: number) {
    const [min, max] = limits(side);
    if (Number.isFinite(time)) p[side] = Math.max(min, Math.min(max, time));
}
function editTime(e: Event, side: Side) {
    const el = e.target as HTMLInputElement;
    setTime(side, el.valueAsNumber);
    el.value = String(Number(p[side].toFixed(3)));
}
function step(e: KeyboardEvent, side: Side) {
    const delta = e.shiftKey ? 0.1 : 0.001;
    const keys: Record<string, number> = {
        ArrowLeft: -delta,
        ArrowDown: -delta,
        ArrowRight: delta,
        ArrowUp: delta,
        Home: -source.value!.duration,
        End: source.value!.duration,
    };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    setTime(side, p[side] + keys[e.key]);
}
function seconds(e: PointerEvent) {
    const box = wave.value!.getBoundingClientRect();
    return ((e.clientX - box.left) / box.width) * source.value!.duration;
}
function begin(e: PointerEvent, side?: Side) {
    if (!e.isPrimary || e.button !== 0 || r.busy) return;
    const t = seconds(e);
    const edge = side ?? (t < (p.start + p.end) / 2 ? "start" : "end");
    active = { side: edge, pointer: e.pointerId, offset: side ? p[edge] - t : 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (!side) setTime(edge, t);
}
function drag(e: PointerEvent) {
    if (active?.pointer === e.pointerId && e.buttons) setTime(active.side, seconds(e) + active.offset);
}
function trim() {
    const a = source.value!;
    let left = a.length,
        right = 0;
    for (let c = 0; c < a.numberOfChannels; c++) {
        const data = a.getChannelData(c);
        for (let i = 0; i < a.length; i++)
            if (Math.abs(data[i]) > 0.005) {
                left = Math.min(left, i);
                right = Math.max(right, i + 1);
            }
    }
    if (left < right) {
        p.start = left / a.sampleRate;
        p.end = right / a.sampleRate;
    }
}
</script>
