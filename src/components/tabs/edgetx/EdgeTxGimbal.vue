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
    <div class="etx-gimbal" :data-side="side" role="group" :aria-label="left ? '左侧操控' : '右侧操控'">
        <div class="gimbal-switches">
            <label v-for="{ name, index, step } in levers" :key="name" class="gimbal-lever">
                {{ name }}
                <span :data-three="step === 1" :style="{ '--position': switches[index] }">
                    <input
                        type="range"
                        class="appearance-none"
                        :aria-label="name"
                        :aria-valuetext="['上', '中', '下'][switches[index] + 1]"
                        min="-1"
                        max="1"
                        :step="step"
                        :disabled="disabled"
                        :value="switches[index]"
                        @input="setSwitch(index, $event)"
                    />
                </span>
            </label>
        </div>
        <div class="gimbal-controls">
            <div
                class="gimbal-ring"
                role="slider"
                :tabindex="disabled ? -1 : 0"
                :aria-disabled="disabled"
                :aria-label="left ? '左摇杆' : '右摇杆'"
                :aria-valuenow="percent(axes.y)"
                :aria-valuetext="`水平 ${percent(axes.x)}%，${throttle ? '油门' : '垂直'} ${percent(axes.y)}%`"
                aria-orientation="vertical"
                aria-valuemin="-100"
                aria-valuemax="100"
                aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
                :title="throttle ? '拖动或按方向键，松开后保持油门' : '拖动或按方向键，松开后自动回中'"
                @pointerdown="startStick"
                @pointermove="moveStick"
                @pointerup="endStick"
                @pointercancel="endStick"
                @lostpointercapture="endStick"
                @keydown="stickKey"
                @keyup="stickKey"
                @blur="center"
            >
                <div ref="well" class="gimbal-well">
                    <span class="gimbal-stick" :style="{ left: position(axes.x), bottom: position(axes.y) }" />
                </div>
            </div>
            <div v-for="(index, axis) in axes" :key="axis" class="gimbal-trims" :data-axis="axis">
                <span>T{{ 4 - index }}</span>
                <button
                    v-for="(label, i) in ['−', '+']"
                    :key="label"
                    type="button"
                    :disabled="disabled"
                    :aria-label="`T${4 - index} ${label}`"
                    @pointerdown="press(index * 2 + i, $event)"
                    @pointerup="release(index * 2 + i)"
                    @pointercancel="release(index * 2 + i)"
                    @lostpointercapture="release(index * 2 + i)"
                    @keydown.enter.space.prevent="press(index * 2 + i)"
                    @keyup.enter.space.prevent="release(index * 2 + i)"
                    @blur="release(index * 2 + i)"
                    @click="tap(index * 2 + i, $event)"
                >
                    {{ label }}
                </button>
            </div>
        </div>
        <label v-for="(name, i) in ['P', 'S']" :key="name" class="gimbal-slider">
            {{ name }}{{ left ? 1 : 2 }}
            <input
                type="range"
                class="appearance-none"
                :aria-label="name + (left ? 1 : 2)"
                min="0"
                :max="MAX"
                :value="inputs[sliders[i]]"
                :disabled="disabled"
                @input="setAnalog(sliders[i], ($event.target as HTMLInputElement).valueAsNumber)"
            />
        </label>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import "@/css/edgetx-gimbal.css";

const props = defineProps<{ side: "left" | "right"; throttle: boolean; disabled: boolean }>();
const emit = defineEmits<{
    analog: [index: number, value: number];
    switch: [index: number, value: number];
    trim: [index: number, pressed: boolean];
}>();

const MAX = 4096;
const CENTER = MAX / 2;
const left = computed(() => props.side === "left");
// GX12 ADC order is LH, LV, RV, RH, P1, P2, S1, S2. Trim pairs follow the first four axes.
const axes = computed(() => (left.value ? { x: 0, y: 1 } : { x: 3, y: 2 }));
const sliders = computed(() => (left.value ? [4, 6] : [5, 7]));
const levers = computed(() =>
    (left.value ? ["SA", "SB", "SC", "SD"] : ["SE", "SF", "SG", "SH"]).map((name, i) => ({
        name,
        index: i + (left.value ? 0 : 4),
        step: ["SA", "SD", "SG", "SH"].includes(name) ? 2 : 1,
    })),
);
const switches = ref<number[]>([]);
const inputs = ref<number[]>([]);
const percent = (index: number) => Math.round((inputs.value[index] / CENTER - 1) * 100);
const position = (index: number) => `${(inputs.value[index] / MAX) * 100}%`;

function setSwitch(index: number, event: Event) {
    if (props.disabled) return;
    const value = (event.target as HTMLInputElement).valueAsNumber;
    switches.value[index] = value;
    emit("switch", index, value);
}

function setAnalog(index: number, value: number) {
    if (props.disabled) return;
    const next = Math.round(Math.max(0, Math.min(MAX, value)));
    if (inputs.value[index] === next) return;
    inputs.value[index] = next;
    emit("analog", index, next);
}

const well = useTemplateRef<HTMLDivElement>("well");
let pointer: number | null = null;
function startStick(event: PointerEvent) {
    if (props.disabled || pointer !== null || event.button !== 0) return;
    pointer = event.pointerId;
    (event.currentTarget as HTMLElement).setPointerCapture(pointer);
    moveStick(event);
}

function moveStick(event: PointerEvent) {
    if (pointer !== event.pointerId || !well.value) return;
    const box = well.value.getBoundingClientRect();
    if (!box.width || !box.height) return;
    setAnalog(axes.value.x, ((event.clientX - box.left) / box.width) * MAX);
    setAnalog(axes.value.y, ((box.bottom - event.clientY) / box.height) * MAX);
}

function endStick(event: PointerEvent) {
    if (pointer === event.pointerId) center();
}

function center() {
    pointer = null;
    setAnalog(axes.value.x, CENTER);
    if (!props.throttle) setAnalog(axes.value.y, CENTER);
}

function stickKey(event: KeyboardEvent) {
    if (props.disabled || pointer !== null || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key))
        return;
    event.preventDefault();
    event.stopPropagation();
    const horizontal = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const axis = horizontal ? axes.value.x : axes.value.y;
    if (event.type === "keydown") {
        const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;
        setAnalog(axis, inputs.value[axis] + direction * 256);
    } else if (horizontal || !props.throttle) setAnalog(axis, CENTER);
}

// A tap must span several firmware scans, while a hold must keep the trim asserted.
const held = new Map<number, { start: number; timer?: number }>();
function press(index: number, event?: PointerEvent) {
    if (props.disabled || (event && event.button !== 0)) return;
    const active = held.get(index);
    if (active && !active.timer) return;
    if (event) (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    clearTimeout(active?.timer);
    held.set(index, { start: performance.now() });
    if (!active) emit("trim", index, true);
}

function release(index: number, immediate = false) {
    const active = held.get(index);
    if (!active) return;
    const delay = 80 - (performance.now() - active.start);
    if (!immediate && delay > 0) {
        active.timer ??= window.setTimeout(() => release(index, true), delay);
        return;
    }
    clearTimeout(active.timer);
    held.delete(index);
    emit("trim", index, false);
}

// Assistive controls can send a click without preceding pointer or key events.
function tap(index: number, event: MouseEvent) {
    if (event.detail !== 0 || held.has(index)) return;
    press(index);
    release(index);
}

function cancelInputs() {
    center();
    for (const index of held.keys()) release(index, true);
}

watch(
    () => [props.side, props.throttle, props.disabled],
    () => {
        if (inputs.value.length) cancelInputs();
        switches.value = Array(8).fill(-1);
        inputs.value = Array(8).fill(CENTER);
        if (props.throttle) inputs.value[axes.value.y] = 0;
    },
    { immediate: true },
);
onMounted(() => window.addEventListener("blur", cancelInputs));
onBeforeUnmount(() => {
    window.removeEventListener("blur", cancelInputs);
    cancelInputs();
});
</script>
