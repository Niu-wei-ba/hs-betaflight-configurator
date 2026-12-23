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
            <UButton
                v-for="k in kinds"
                :key="k"
                :variant="r.imageKind === k ? 'solid' : 'outline'"
                @click="
                    r.imageKind = k;
                    r.image = '';
                "
                >{{ k }}</UButton
            >
        </div>
        <p v-if="wall && !r.theme">请在上方选择要修改的主题。</p>
        <div v-if="model" class="etx-row">
            <label
                >选择图片<USelect
                    aria-label="选择图片"
                    class="w-40 max-w-full"
                    :model-value="r.image || null"
                    :items="[
                        { label: '新增图片', value: null },
                        ...(models ?? []).map((e) => ({ label: leaf(e.path), value: e.path })),
                    ]"
                    @update:model-value="(v: string | null) => (r.image = v ?? '')"
            /></label>
            <label v-if="!r.image">名称<UInput class="max-w-full" v-model="name" maxlength="9" />.png</label>
            <USelect
                aria-label="模型图片尺寸"
                v-model="modelSize"
                :items="['156x92', '192x114']"
                class="w-32 max-w-full"
            />
        </div>
        <div class="etx-grid">
            <div class="etx-panel etx-stack">
                <h3>{{ r.model || "屏幕预览" }} · {{ width }} × {{ height }}</h3>
                <div class="etx-frame" :style="{ width: width + 'px' }">
                    <canvas
                        ref="canvas"
                        :width="width"
                        :height="height"
                        aria-label="拖动图片调整位置"
                        @pointerdown="start"
                        @pointermove="move"
                        @pointerup="origin = null"
                    />
                    <div v-if="wall" class="etx-overlay">
                        <b v-if="bar">MODEL 01　　 12:36　　 8.2 V</b
                        ><template v-if="widgets"><span>⊕　⊕</span><span>00:00</span></template>
                    </div>
                </div>
                <div v-if="wall" class="etx-row">
                    <label><UCheckbox v-model="bar" />模拟状态栏</label
                    ><label><UCheckbox v-model="widgets" />模拟组件</label>
                </div>
                <p class="etx-note">{{ bitmap ? "拖动预览可调整位置，叠加组件不会保存。" : "选择原图或导入新图。" }}</p>
                <code>{{ target }}</code>
                <p v-if="wall && /\/background\.png$/i.test(target)">
                    当前使用无尺寸后缀的共享壁纸，替换后也会影响使用此文件的其他屏幕。
                </p>
                <p v-if="r.imageKind === '关机画面'">仅支持自定义关机图的 EdgeTX 固件会显示此图。</p>
                <p v-if="model">写入后请在遥控器上为模型选择该图片。</p>
            </div>
            <div class="etx-panel etx-stack">
                <div class="etx-row">
                    <EdgeTxPick
                        label="导入图片"
                        accept="image/png,image/webp,image/jpeg"
                        @pick="(files) => r.run('打开图片…', () => load(files[0]))"
                    />
                    <UButton v-if="exists" variant="outline" @click="read">使用 SD 卡原图</UButton>
                </div>
                <div class="etx-row">
                    <label
                        >适配<USelect
                            aria-label="适配"
                            v-model="fit"
                            :items="['填充', '完整显示']"
                            class="w-32 max-w-full"
                    /></label>
                    <UButton variant="outline" @click="rotation = (rotation + 1) % 4">旋转 90°</UButton>
                    <label><UCheckbox v-model="flip" />水平翻转</label>
                </div>
                <label v-for="item in sliders" :key="item.id"
                    >{{ item.title }}
                    <USlider
                        :aria-label="item.title"
                        class="w-40"
                        v-model="adjust[item.id]"
                        :min="item.min"
                        :max="item.max"
                    />
                    {{ adjust[item.id] }}%</label
                >
                <div class="etx-row">
                    <UButton variant="outline" @click="reset">居中重置</UButton>
                    <UButton variant="outline" :disabled="!bitmap" @click="save(false)">导出 PNG</UButton>
                    <UButton :disabled="!bitmap || !target" @click="save(true)">加入修改</UButton>
                    <UButton v-if="exists" variant="ghost" @click="r.recoverPath(target)">恢复原图</UButton>
                </div>
            </div>
        </div>
    </div>
</template>
<script setup lang="ts">
import { ref, computed, reactive, shallowRef, watch, watchPostEffect, onUnmounted } from "vue";
import { useRadio } from "@/stores/edgetx/device";
import { background } from "@/js/edgetx/profiles";
import { key, leaf, download } from "@/js/edgetx/filesystem";
import EdgeTxPick from "./EdgeTxPick.vue";
const r = useRadio();
const kinds = ["壁纸", "开机画面", "关机画面", "模型图片"].filter((k) => r.can(k === "壁纸" ? "THEMES" : "IMAGES"));
if (!kinds.includes(r.imageKind)) r.imageKind = kinds[0];
const wall = computed(() => r.imageKind === "壁纸"),
    model = computed(() => r.imageKind === "模型图片");
const models = computed(() => r.info?.images.filter((e) => /^images\/(?!splash\.|shutdown\.)/i.test(e.path)));
const name = ref("model1"),
    modelSize = ref("156x92"),
    canvas = ref<HTMLCanvasElement>(),
    bitmap = shallowRef<ImageBitmap>();
const dims = computed(() => (model.value ? modelSize.value : r.screen).split("x").map(Number));
const width = computed(() => dims.value[0]),
    height = computed(() => dims.value[1]);
const target = computed(() => {
    if (wall.value) return r.theme ? background(r.theme, r.screen, r.entries) : "";
    if (model.value) return r.image || `IMAGES/${name.value}.png`;
    return r.imageKind === "开机画面" ? "IMAGES/splash.png" : "IMAGES/shutdown.png";
});
const exists = computed(() => !!target.value && r.entries.some((e) => key(e.path) === key(target.value)));
const sliders = [
    { id: "zoom", title: "缩放", min: 10, max: 400 },
    { id: "brightness", title: "亮度", min: 0, max: 200 },
    { id: "contrast", title: "对比度", min: 0, max: 200 },
    { id: "saturation", title: "饱和度", min: 0, max: 200 },
] as const;
const defaults = { zoom: 100, brightness: 100, contrast: 100, saturation: 100, x: 0, y: 0 };
const adjust = reactive({ ...defaults }),
    rotation = ref(0),
    flip = ref(false),
    bar = ref(true),
    widgets = ref(true),
    fit = ref("填充");
const origin = ref<{ x: number; y: number } | null>(null);
let generation = 0;
function reset() {
    Object.assign(adjust, defaults);
    rotation.value = 0;
    flip.value = false;
    fit.value = "填充";
}
async function load(f: Blob, id = ++generation) {
    if (f.size > 32 * 1024 * 1024) throw Error("图片超过 32 MB");
    const image = await createImageBitmap(f);
    if (id !== generation) {
        image.close();
        return;
    }
    bitmap.value?.close();
    bitmap.value = image;
    reset();
}
async function read() {
    const id = ++generation;
    try {
        const f = await r.disk.read(target.value);
        if (f instanceof Blob) await load(f, id);
    } catch {
        if (id === generation) r.error = "无法读取原图，请重新导入。";
    }
}
watch(
    () => [r.imageKind, r.image, r.theme, r.screen, r.info] as const,
    () => {
        generation++;
        bitmap.value?.close();
        bitmap.value = undefined;
        if (exists.value) void read();
    },
    { immediate: true },
);
onUnmounted(() => {
    generation++;
    bitmap.value?.close();
});
watchPostEffect(() => {
    const ctx = canvas.value?.getContext("2d"),
        b = bitmap.value,
        w = width.value,
        h = height.value;
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (!b) return;
    const odd = rotation.value % 2;
    const scale =
        ((fit.value === "填充" ? Math.max : Math.min)(w / (odd ? b.height : b.width), h / (odd ? b.width : b.height)) *
            adjust.zoom) /
        100;
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    ctx.translate(w / 2 + adjust.x, h / 2 + adjust.y);
    ctx.scale(flip.value ? -scale : scale, scale);
    ctx.rotate((Math.PI / 2) * rotation.value);
    ctx.filter = `brightness(${adjust.brightness}%) contrast(${adjust.contrast}%) saturate(${adjust.saturation}%)`;
    ctx.drawImage(b, -b.width / 2, -b.height / 2);
    ctx.restore();
});
function start(e: PointerEvent) {
    canvas.value!.setPointerCapture(e.pointerId);
    const box = canvas.value!.getBoundingClientRect();
    origin.value = {
        x: (e.clientX * width.value) / box.width - adjust.x,
        y: (e.clientY * height.value) / box.height - adjust.y,
    };
}
function move(e: PointerEvent) {
    if (!origin.value || !e.buttons) return;
    const box = canvas.value!.getBoundingClientRect();
    adjust.x = (e.clientX * width.value) / box.width - origin.value.x;
    adjust.y = (e.clientY * height.value) / box.height - origin.value.y;
}
function save(stage: boolean) {
    void r.run("编码 PNG…", async () => {
        if (
            model.value &&
            !r.image &&
            (!/^[a-z0-9_-]{1,9}$/i.test(name.value) || /^(splash|shutdown)$/i.test(name.value))
        )
            throw Error("模型图名称限 1–9 个英文字母、数字、短横线或下划线，不能使用系统名称");
        const blob = await new Promise<Blob>((ok, fail) =>
            canvas.value!.toBlob((b) => (b ? ok(b) : fail(Error("图片编码失败"))), "image/png"),
        );
        if (stage) await r.stage([{ path: target.value, data: blob }]);
        else download(blob, leaf(target.value) || "background.png");
    });
}
</script>
