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
    <main class="gx" :class="{ 'gx-color': radio.color }" aria-label="RadioMaster 遥控器模拟器">
        <header class="gx-bar">
            <div class="gx-brand">
                <h1>RadioMaster</h1>
                <div v-if="radio.supported" class="gx-tabs gx-models" role="group" aria-label="选择模拟机型">
                    <button
                        v-for="(profile, id) in radios"
                        :key="id"
                        :aria-pressed="radio.model === id"
                        :disabled="radio.busy"
                        @click="radio.changeModel(id)"
                    >
                        {{ profile.label }} {{ id === "tx16s" ? "彩屏" : "黑白屏" }}
                    </button>
                </div>
            </div>
            <div v-if="radio.supported" class="gx-actions">
                <span class="gx-status" :class="{ online: radio.running }" role="status">{{ radio.status }}</span>
                <UButton
                    v-if="!radio.trial"
                    color="neutral"
                    :variant="shopOpen ? 'soft' : 'outline'"
                    :aria-expanded="shopOpen"
                    :disabled="radio.busy"
                    @click="shopOpen = !shopOpen"
                    >Lua 商店</UButton
                >
                <UButton
                    v-if="!radio.color && !radio.trial"
                    color="neutral"
                    variant="outline"
                    :disabled="!radio.running || mirror.state === 'closing'"
                    :loading="mirror.state === 'closing'"
                    @click="mirror.state === 'idle' ? mirror.connect() : mirror.disconnect()"
                    >{{ mirrorLabel[mirror.state] }}</UButton
                >
                <UButton
                    color="neutral"
                    variant="outline"
                    :icon="radio.sound ? 'i-lucide-volume-2' : 'i-lucide-volume-x'"
                    :aria-label="radio.sound ? '静音' : '开启声音'"
                    :aria-pressed="radio.sound"
                    :disabled="!radio.running"
                    @click="radio.setSound"
                />
                <UButton v-if="radio.trial" icon="i-lucide-undo-2" :disabled="radio.busy" @click="radio.exitTrial"
                    >退出试运行</UButton
                >
                <UButton
                    v-else
                    icon="i-lucide-power"
                    :loading="radio.busy"
                    :disabled="radio.busy"
                    @click="radio.running ? radio.stop() : radio.start()"
                >
                    {{ powerLabels[radio.phase] }}
                </UButton>
            </div>
        </header>
        <div v-if="!radio.supported" class="gx-info" role="alert">
            <p>当前页面无法使用共享内存或浏览器存储。请用新版桌面 Chrome 或 Edge 打开，并允许网站保存数据。</p>
            <a v-if="embedded" href="./edgetx-simulator.html" target="_blank" rel="noopener">在独立窗口打开模拟器 ↗</a>
        </div>
        <template v-else>
            <UAlert
                v-if="radio.error"
                color="error"
                variant="subtle"
                :title="radio.error"
                close
                @update:open="radio.error = ''"
            />
            <section v-if="radio.running" class="gx-mirror" aria-label="模拟飞机遥测">
                <div v-if="plane.available" class="gx-bar">
                    <div class="gx-mirror-data">
                        <strong class="gx-status" :class="{ online: plane.connected }" role="status">
                            模拟飞机 · {{ plane.connected ? "已连接" : plane.enabled ? "连接中" : "已断开" }}
                        </strong>
                        <template v-if="plane.connected">
                            <span>未解锁</span>
                            <span>链路 {{ aircraft.quality }}%</span>
                            <span>6S · {{ aircraft.voltage }} V</span>
                        </template>
                    </div>
                    <div class="gx-actions">
                        <UButton
                            v-if="plane.enabled"
                            :variant="gpsActive ? 'outline' : 'soft'"
                            :icon="gpsActive ? 'i-lucide-locate-off' : 'i-lucide-locate-fixed'"
                            @click="gpsActive ? plane.gps.stop() : plane.gps.start()"
                        >
                            {{ gpsAction }}
                        </UButton>
                        <UButton color="neutral" variant="outline" @click="plane.toggle">
                            {{ plane.enabled ? "断开飞机" : "连接飞机" }}
                        </UButton>
                    </div>
                </div>
                <p v-else role="alert">此固件不支持 CRSF 模拟遥测。</p>
                <template v-if="plane.available && plane.enabled">
                    <div v-if="plane.gps.fix" class="gx-mirror-data">
                        <strong>GPS · 浏览器定位</strong>
                        <span>纬度 {{ plane.gps.fix.latitude.toFixed(6) }}</span>
                        <span>经度 {{ plane.gps.fix.longitude.toFixed(6) }}</span>
                        <span>精度 ±{{ Math.ceil(plane.gps.fix.accuracy) }} 米</span>
                        <span>模拟卫星 {{ aircraft.satellites }} 颗</span>
                    </div>
                    <p v-else-if="plane.gps.state === 'off'">
                        启用定位后，当前模拟器的 Lua 脚本可读取经纬度，并可能写入虚拟 SD 卡。
                    </p>
                    <p v-else role="status" :class="{ 'text-error': plane.gps.state === 'error' }">
                        {{ plane.gps.message }}
                    </p>
                    <div v-if="plane.gps.state === 'error'" class="gx-actions">
                        <UButton
                            color="neutral"
                            size="xs"
                            variant="outline"
                            icon="i-lucide-copy"
                            @click="copySimulatorLink"
                        >
                            复制模拟器链接
                        </UButton>
                        <span role="status" class="select-all break-all">{{ copyStatus }}</span>
                    </div>
                    <p v-if="radio.needsDiscovery && plane.gps.fix">
                        已有模型可在遥测菜单搜索 GPS 传感器。商店试运行会自动配置。
                    </p>
                </template>
            </section>
            <div v-if="radio.trial" class="gx-mirror gx-bar" role="status">
                <strong>试运行 · {{ radio.trial.name }}</strong>
                <span v-if="radio.trial.variant.bundle === 'wingman'"
                    >飞控、卫星和飞前检查均为模拟数据，仅供试用。退出后恢复原模型。</span
                >
                <span v-else>使用临时模型，退出后恢复原模型。</span>
            </div>
            <EdgeTxSimulatorShop
                v-else-if="shopOpen"
                :key="radio.model"
                :model="radio.model"
                :progress="radio.progress"
                :busy="radio.busy"
                :focus="installedId"
                @install="radio.installFromShop"
                @installed="kind = $event"
                @trial="radio.tryScript"
            />
            <section v-if="!radio.color && !radio.trial && (mirror.state !== 'idle' || mirror.error)" class="gx-mirror">
                <div class="gx-bar">
                    <strong class="gx-status" :class="{ online: mirror.remote }" role="status">{{
                        mirrorStatus
                    }}</strong>
                    <div v-if="mirror.remote" class="gx-mirror-data">
                        <span v-if="mirror.lastAction">最近操作 {{ mirror.lastAction }}</span>
                        <span>{{ mirror.count }} 帧</span>
                        <select v-model.number="mirror.displayMode" aria-label="真机摇杆布局">
                            <option :value="0">跟随模拟器</option>
                            <option v-for="i in 4" :key="i" :value="i">
                                Mode {{ i }} · {{ i % 2 ? "右" : "左" }}手油门
                            </option>
                        </select>
                    </div>
                </div>
                <p v-if="!mirror.error">
                    {{
                        mirror.remote
                            ? "摇杆、拨杆和按键由真机驱动。屏幕显示模拟器菜单，真机请停留在 GXProbe。"
                            : "选择 GX12 串口，确认 USB-VCP 设为 LUA、USB 连接选 Serial，并在工具里运行 GXProbe。"
                    }}
                </p>
            </section>
            <section class="gx-console" aria-label="遥控器面板">
                <EdgeTxGimbal
                    v-for="side in sides"
                    :key="radio.model + side"
                    :model="radio.model"
                    :remote="mirror.remote"
                    :side="side"
                    :throttle="(side === 'left') === (radio.mode % 2 === 0)"
                    :remote-mode="visibleMode"
                    :disabled="!radio.running"
                    @analog="radio.analog"
                    @switch="radio.setSwitch"
                    @trim="radio.trim"
                />
                <div class="gx-center">
                    <div class="gx-topline">
                        <span>EDGETX</span>
                        <span v-if="radio.color">480 × 272 · 触控</span
                        ><span>MODE {{ visibleMode }} · {{ leftThrottle ? "左" : "右" }}手油门</span>
                    </div>
                    <div class="gx-lcd" :class="{ active: radio.running }">
                        <canvas
                            ref="lcd"
                            :width="radio.profile.width"
                            :height="radio.profile.height"
                            :aria-label="radio.color ? 'TX16S 彩色触摸屏' : 'GX12 黑白液晶屏'"
                            @pointerdown="touchStart"
                            @pointermove="touchMove"
                            @pointerup="touchEnd"
                            @pointercancel="touchEnd"
                            @lostpointercapture="touchEnd"
                            @contextmenu.prevent
                        />
                        <div v-if="!radio.running" class="gx-off">
                            <UIcon
                                :name="radio.busy ? 'i-lucide-loader-circle' : 'i-lucide-power'"
                                :class="{ 'animate-spin': radio.busy }"
                            />
                            {{ radio.status }}
                        </div>
                    </div>
                    <div class="gx-keys" @wheel.prevent="scrollWheel">
                        <template v-for="item in layout" :key="item">
                            <button
                                v-if="item === '▲' || item === '▼'"
                                :disabled="!radio.running"
                                :class="{ mirrored: mirror.wheel === (item === '▲' ? -1 : 1) }"
                                :aria-label="item === '▲' ? '滚轮向上' : '滚轮向下'"
                                @click="radio.rotary(item === '▲' ? -1 : 1)"
                            >
                                {{ item }}
                            </button>
                            <button
                                v-else
                                :disabled="!radio.running"
                                :class="{
                                    enter: item === 'ENT',
                                    pressed: held.has(item),
                                    mirrored: mirror.pressed.has(item),
                                }"
                                :title="hints[item]"
                                @pointerdown.prevent="press(item, $event)"
                                @pointerup="release(item)"
                                @lostpointercapture="release(item)"
                                @pointercancel="release(item)"
                                @contextmenu.prevent
                                @click="tap(item, $event)"
                            >
                                {{ item }}
                            </button>
                        </template>
                    </div>
                    <div class="gx-aux" role="group" :aria-label="radio.color ? '六段开关' : '自定义开关'">
                        <button
                            v-for="i of 6"
                            :key="i"
                            :disabled="!radio.running"
                            :aria-pressed="radio.color ? radio.position === i : !!radio.switches[i - 1]"
                            @click="radio.auxiliary(i)"
                        >
                            {{ radio.color ? i : "SW" + i }}
                        </button>
                    </div>
                </div>
            </section>
            <div class="gx-tip">
                <span v-if="radio.color"
                    >点屏幕左上角打开菜单，或按 <kbd>SYS</kbd>。按 <kbd>MDL</kbd> 设置模型，<kbd>RTN</kbd> 返回。</span
                >
                <span v-else
                    >按 <kbd>MDL</kbd> 选择模型，按 <kbd>PAGE+</kbd> 进入设置。<kbd>▲</kbd> <kbd>▼</kbd> 滚动，<kbd
                        >ENT</kbd
                    >
                    确认，<kbd>RTN</kbd> 返回。</span
                >
                <span>切换机型会自动保存，各机型独立存储。离开前请保存并关机。</span>
            </div>
            <section class="gx-panel">
                <header class="gx-bar">
                    <h2><UIcon name="i-lucide-sliders-horizontal" />通道输出</h2>
                    <div class="gx-tabs" aria-label="通道范围">
                        <button
                            v-for="offset of [0, 8, 16, 24]"
                            :key="offset"
                            :aria-pressed="group === offset"
                            @click="group = offset"
                        >
                            {{ offset + 1 }}–{{ offset + 8 }}
                        </button>
                    </div>
                </header>
                <div class="gx-channels">
                    <div v-for="i of 8" :key="i" class="gx-channel">
                        <span>CH{{ group + i }}</span>
                        <div class="gx-track">
                            <span :style="bar(group + i - 1)" />
                        </div>
                        <output>{{
                            radio.channels[group + i - 1] === undefined ? "—" : percent(group + i - 1) + "%"
                        }}</output>
                    </div>
                </div>
            </section>
            <section v-if="!radio.trial" class="gx-panel">
                <header class="gx-bar">
                    <h2><UIcon name="i-lucide-file-code" />Lua 脚本</h2>
                    <div class="flex flex-wrap items-center gap-2">
                        <select v-if="!radio.color" v-model="kind" aria-label="脚本类型" :disabled="radio.busy">
                            <option value="TOOLS">工具脚本</option>
                            <option value="TELEMETRY">遥测脚本</option>
                        </select>
                        <input ref="picker" type="file" accept=".lua" hidden @change="chooseFile" />
                        <UButton
                            color="neutral"
                            variant="outline"
                            icon="i-lucide-upload"
                            :disabled="radio.busy"
                            @click="picker?.click()"
                        >
                            {{ radio.running ? "导入并重启" : "导入并开机" }}
                        </UButton>
                    </div>
                </header>
                <p v-if="radio.color">按 SYS，点 Tools → Apps，选择工具脚本。内置 HSdemo 可实时查看四个通道。</p>
                <p v-else-if="kind === 'TOOLS'">从主屏按 SYS，选中工具后按 ENT。内置 HSdemo 可实时查看四个通道。</p>
                <p v-else>在模型的遥测显示页选择 Script，再选脚本名。模拟器没有连接真实接收机。</p>
                <div class="gx-scripts">
                    <code v-for="path in visibleScripts" :key="path">{{ path.split("/").pop() }}</code>
                    <span v-if="!visibleScripts.length">尚无{{ kind === "TOOLS" ? "工具" : "遥测" }}脚本</span>
                </div>
                <div v-if="widgets.length" class="gx-scripts">
                    <span>桌面组件</span>
                    <code v-for="widget in widgets" :key="widget">{{ widget }}</code>
                </div>
            </section>
            <footer>
                <details>
                    <summary>运行日志</summary>
                    <pre>{{ radio.logs.join("\n") }}</pre>
                </details>
                <span>EdgeTX pre-3.1.0 · 68d4858c · 虚拟 SD 卡</span>
            </footer>
        </template>
    </main>
</template>
<script setup lang="ts">
import { computed, defineAsyncComponent, reactive, ref, watch, onBeforeUnmount, onMounted, useTemplateRef } from "vue";
import EdgeTxGimbal from "./EdgeTxGimbal.vue";
import { useGxMirror } from "@/composables/useGxMirror";
import { useEdgeTxRadio } from "@/composables/useEdgeTxRadio";
import { aircraft } from "@/js/edgetx/simulator/aircraft";
import { radios, touchPoint, type LuaKind, type RadioKey } from "@/js/edgetx/simulator/radio";
import "@/css/edgetx-simulator.css";

const EdgeTxSimulatorShop = defineAsyncComponent(() => import("./EdgeTxSimulatorShop.vue"));
const params = new URLSearchParams(location.search);
const installedId = params.get("installed") ?? undefined;
const shopOpen = ref(!!installedId || params.get("lua-shop") === "1");
const embedded = window.parent !== window;
const lcd = useTemplateRef<HTMLCanvasElement>("lcd");
const picker = useTemplateRef<HTMLInputElement>("picker");
const radio = reactive(useEdgeTxRadio(lcd));
const plane = radio.aircraft;
const gpsActive = computed(() => plane.gps.state === "pending" || plane.gps.state === "ready");
const gpsAction = computed(
    () => ({ off: "使用浏览器定位", pending: "取消定位", ready: "停止定位", error: "重新定位" })[plane.gps.state],
);
const copyStatus = ref("");
watch(
    () => plane.gps.state,
    () => {
        copyStatus.value = "";
    },
);

async function copySimulatorLink() {
    const link = new URL("./", location.href);
    link.search = new URLSearchParams({ "edgetx-simulator": "1", radio: radio.model, "lua-shop": "1" }).toString();
    try {
        await navigator.clipboard.writeText(link.href);
        copyStatus.value = "已复制，请在 Chrome 或 Edge 中打开。";
    } catch {
        copyStatus.value = link.href;
    }
}

const powerLabels = { off: "开机", starting: "开机中", on: "保存并关机", saving: "正在保存" };
const sides = ["left", "right"] as const;
const mirror = reactive(useGxMirror(radio));
const mirrorLabel = { idle: "真机投屏", opening: "取消连接", reading: "断开投屏", closing: "正在断开" };
const mirrorStatus = computed(() => {
    if (mirror.error) return mirror.error;
    if (mirror.state === "opening") return "请选择 GX12 串口";
    if (mirror.state === "closing") return "正在断开投屏…";
    if (mirror.remote) return "GX12 · 实时投屏";
    if (mirror.count) return "未收到有效杆位，已恢复手动控制";
    return "等待 GXProbe 数据…";
});
const visibleMode = computed(() => (mirror.remote ? mirror.mode : radio.mode));
const leftThrottle = computed(() => visibleMode.value % 2 === 0);
const group = ref(0);
const kind = ref<LuaKind>("TOOLS");
const widgets = computed(() =>
    radio.scripts.filter((path) => path.startsWith("/WIDGETS/")).map((path) => path.split("/")[2]),
);
const visibleScripts = computed(() => radio.scripts.filter((path) => path.startsWith(`/SCRIPTS/${kind.value}/`)));
const layout = ["SYS", "MDL", "TELE", "PAGE−", "RTN", "PAGE+", "▲", "ENT", "▼"] as const;
const hints = {
    SYS: "系统 / 工具 (S)",
    MDL: "模型 (M)",
    TELE: "遥测 (T)",
    RTN: "返回 (Esc)",
    ENT: "确认 (Enter)，长按打开选项",
    "PAGE−": "上一页 (PageUp)",
    "PAGE+": "下一页 (PageDown)",
};
const shortcuts: Record<string, RadioKey> = {
    KeyS: "SYS",
    KeyM: "MDL",
    KeyT: "TELE",
    Escape: "RTN",
    Enter: "ENT",
    PageUp: "PAGE−",
    PageDown: "PAGE+",
};
const held = reactive(new Map<RadioKey, { start: number; timer?: number }>());

let contact: { id: number; start: number; timer?: number } | undefined;
function finishTouch() {
    if (!contact) return;
    clearTimeout(contact.timer);
    contact = undefined;
    radio.touch();
}
function touchStart(event: PointerEvent) {
    if (!radio.running || !radio.color || event.button !== 0 || !lcd.value) return;
    if (contact && !contact.timer) return;
    event.preventDefault();
    finishTouch();
    lcd.value.setPointerCapture(event.pointerId);
    contact = { id: event.pointerId, start: performance.now() };
    touchMove(event);
}
function touchMove(event: PointerEvent) {
    if (!contact || contact.timer || contact.id !== event.pointerId || !lcd.value) return;
    radio.touch(touchPoint(lcd.value.getBoundingClientRect(), event.clientX, event.clientY));
}
function touchEnd(event: PointerEvent) {
    if (!contact || contact.id !== event.pointerId || contact.timer) return;
    // A short mouse click can start and end between two firmware scans.
    const remaining = 70 - (performance.now() - contact.start);
    if (event.type === "pointerup" && remaining > 0) contact.timer = window.setTimeout(finishTouch, remaining);
    else finishTouch();
}
watch(
    () => radio.running,
    (running) => {
        if (!running) cancelKeys();
    },
);
watch(
    () => radio.model,
    () => {
        kind.value = "TOOLS";
        group.value = 0;
    },
);

function press(key: RadioKey, event?: PointerEvent) {
    if (!radio.running || mirror.pressed.has(key) || (event && event.button !== 0)) return;
    if (event) (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const old = held.get(key);
    if (old && !old.timer) return;
    clearTimeout(old?.timer);
    held.set(key, { start: performance.now() });
    radio.key(key, true);
}
function release(key: RadioKey, immediate = false) {
    const active = held.get(key);
    if (!active) return;
    const remaining = 90 - (performance.now() - active.start);
    if (!immediate && remaining > 0) {
        active.timer ??= window.setTimeout(() => release(key, true), remaining);
        return;
    }
    clearTimeout(active.timer);
    held.delete(key);
    radio.key(key, false);
}
function tap(key: RadioKey, event: MouseEvent) {
    if (event.detail !== 0 || held.has(key)) return;
    press(key);
    release(key);
}
function keyboard(event: KeyboardEvent) {
    const key = shortcuts[event.code];
    if (event.type === "keyup" && key && held.has(key)) {
        release(key);
        return;
    }
    if (
        event.type !== "keydown" ||
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !radio.running
    )
        return;
    if ((event.target as Element)?.closest?.("input,select,textarea,button,summary,.etx-gimbal")) return;
    if (["ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault();
        radio.rotary(event.key === "ArrowUp" ? -1 : 1);
    } else if (key) {
        event.preventDefault();
        if (!event.repeat) press(key);
    }
}
function cancelKeys() {
    finishTouch();
    for (const key of held.keys()) release(key, true);
}
function scrollWheel(event: WheelEvent) {
    if (event.deltaY) radio.rotary(Math.sign(event.deltaY));
}
function percent(index: number) {
    return Math.round(((radio.channels[index] ?? 0) * 100) / 1024);
}
function bar(index: number) {
    const value = Math.max(-100, Math.min(100, percent(index))) / 2;
    return { left: `${50 + Math.min(0, value)}%`, width: `${Math.abs(value)}%` };
}
function chooseFile(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file) void radio.importLua(file, kind.value);
}
onMounted(() => {
    window.addEventListener("keydown", keyboard);
    window.addEventListener("keyup", keyboard);
    window.addEventListener("blur", cancelKeys);
});
onBeforeUnmount(() => {
    window.removeEventListener("keydown", keyboard);
    window.removeEventListener("keyup", keyboard);
    window.removeEventListener("blur", cancelKeys);
    cancelKeys();
});
</script>
