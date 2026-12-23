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
    <details class="border-t border-default pt-3">
        <summary class="cursor-pointer font-semibold">Flight Wingman 设置</summary>
        <div class="etx-stack pt-3">
            <div class="etx-row">
                <UButton :disabled="!!r.busy" variant="outline" @click="load">{{
                    state ? "重新读取并放弃修改" : "读取原有设置"
                }}</UButton>
                <span class="text-sm text-muted">先安装脚本。写入前会选择本地备份目录，取消即可停止。</span>
            </div>
            <template v-if="state && cfg && w && b">
                <div class="etx-row">
                    <USelect
                        v-if="state.models.length"
                        v-model="model"
                        class="min-w-40"
                        :items="state.models"
                        aria-label="模型文件"
                    />
                    <span v-else>未找到模型文件，请先在遥控器创建模型。</span>
                    <UButton
                        v-for="name in tabs"
                        :key="name"
                        :variant="tab === name ? 'soft' : 'ghost'"
                        :aria-pressed="tab === name"
                        @click="tab = name"
                        >{{ name }}</UButton
                    >
                </div>
                <fieldset :disabled="!!r.busy" class="etx-stack">
                    <template v-if="tab === tabs[0]">
                        <div v-if="model" class="etx-row">
                            <USwitch
                                v-for="(title, key) in switches"
                                :key="key"
                                :model-value="w.models[model]?.[key] !== false"
                                :label="title"
                                @update:model-value="(value: boolean) => ((w!.models[model] ??= {})[key] = value)"
                            />
                        </div>
                        <div class="etx-row">
                            <label
                                >彩屏界面
                                <USelect :model-value="w.language" :items="languages" @update:model-value="language"
                            /></label>
                            <label
                                >飞行时间
                                <USelect
                                    v-model="w.flightTime"
                                    :items="times"
                                    @update:model-value="(v: string) => (b!.flightTime = v)"
                            /></label>
                            <label>寻机地图 <USelect v-model="w.map" :items="maps" /></label>
                            <USwitch v-model="w.finderSound" label="寻机提示音" />
                            <label v-if="w.finderSound"
                                >提示频率 %
                                <UInputNumber v-model="w.finderRate" :min="50" :max="200" :step="10" class="w-32"
                            /></label>
                        </div>
                        <p class="text-sm text-muted">
                            黑白屏固定英文。地图选项用于 Wingman 寻机页，扫码会将坐标交给所选地图服务。
                        </p>
                        <div class="etx-row">
                            <label>默认视图 <USelect v-model="w.gpsView" :items="views" /></label>
                            <label>状态条 <USelect v-model="w.barStyle" :items="bars" /></label>
                            <label>待机画面 <USelect v-model="w.mascot" :items="['quad', 'scout', 'model']" /></label>
                            <USwitch v-model="w.switchPage" label="开关页" /><USwitch
                                v-model="w.channelPage"
                                label="通道页"
                            /><USwitch v-model="w.packSuggest" label="建议电池" />
                        </div>
                        <div v-if="model" class="etx-row">
                            <label v-for="key in display" :key="key"
                                >{{ key === "gpsView" ? "本模型视图" : "本模型状态条" }}
                                <USelect
                                    :model-value="w.models[model]?.[key] ?? 'default'"
                                    :items="['default', ...(key === 'gpsView' ? views : bars)]"
                                    @update:model-value="(v: string) => override(key, v)"
                            /></label>
                        </div>
                    </template>
                    <template v-else-if="tab === tabs[1]">
                        <div class="etx-row">
                            <UButton @click="addBattery(b, model)">新增电池档案</UButton>
                            <template v-if="model">
                                <label
                                    >模型串数
                                    <UInputNumber
                                        :model-value="binding?.cells ?? 6"
                                        :min="1"
                                        :max="30"
                                        class="w-28"
                                        @update:model-value="(v: number) => (bind().cells = v)"
                                /></label>
                                <USwitch
                                    :model-value="binding?.parallel === true"
                                    label="双电池并联"
                                    @update:model-value="(v: boolean) => (bind().parallel = v)"
                                />
                            </template>
                        </div>
                        <div v-if="model" class="etx-row">
                            <label v-for="(name, key) in sensors" :key="key"
                                >{{ name }}
                                <UInput
                                    class="w-28"
                                    :model-value="binding?.sensors?.[key]"
                                    :placeholder="key"
                                    @update:model-value="(v: string | number) => sensor(key, String(v))"
                            /></label>
                        </div>
                        <p class="text-muted text-sm">
                            新档案自动绑定当前模型。解绑保留历史。并联时每种电池至少两块，传感器留空使用默认值。
                        </p>
                        <div v-for="p of b.batteries" :key="p.id" class="etx-panel etx-stack">
                            <div class="etx-row">
                                <USwitch
                                    v-if="model"
                                    :model-value="binding?.batteryIds.includes(p.id) ?? false"
                                    label="绑定"
                                    @update:model-value="(v: boolean) => toggle(p.id, v)"
                                />
                                <UInput v-model="p.name" aria-label="电池名称" placeholder="名称" class="w-36" />
                                <UInput v-model="p.manufacturer" aria-label="厂商" placeholder="厂商" class="w-32" />
                                <USelect
                                    v-model="p.chemistry"
                                    aria-label="电池类型"
                                    :items="['LiPo', 'LiPoHV', 'LiIon']"
                                />
                                <label>串数 <UInputNumber v-model="p.cells" class="w-28" :min="1" :max="30" /></label>
                                <label
                                    >mAh
                                    <UInputNumber
                                        v-model="p.capacityMah"
                                        class="w-36"
                                        :min="10"
                                        :max="50000"
                                        :step="10"
                                /></label>
                            </div>
                            <div class="etx-row">
                                <USwitch
                                    :model-value="p.warnPct != null || p.critPct != null"
                                    label="独立告警"
                                    @update:model-value="(v: boolean) => customThreshold(p, v)"
                                />
                                <label v-if="p.warnPct != null"
                                    >低电 % <UInputNumber v-model="p.warnPct" class="w-28" :min="2" :max="99"
                                /></label>
                                <label v-if="p.critPct != null"
                                    >严重 % <UInputNumber v-model="p.critPct" class="w-28" :min="1" :max="98"
                                /></label>
                                <UButton variant="outline" @click="addPack(b, p)">增加一块</UButton>
                                <span v-for="pack in p.instances" :key="pack.id"
                                    >#{{ pack.label }} · {{ pack.cycles ?? 0 }} 次 · 损耗 {{ pack.wear ?? 0 }}%</span
                                >
                            </div>
                        </div>
                    </template>
                    <template v-else-if="tab === tabs[2]">
                        <div class="etx-row">
                            <label>低电量 % <UInputNumber v-model="b.warnPct" class="w-28" :min="2" :max="99" /></label>
                            <label
                                >严重低电量 % <UInputNumber v-model="b.critPct" class="w-28" :min="1" :max="98"
                            /></label>
                            <label
                                >链路余量 dB
                                <UInputNumber v-model="cfg.SNTNL.warnOffsetDb" class="w-28" :min="10" :max="30"
                            /></label>
                            <label
                                >链路质量 %
                                <UInputNumber v-model="cfg.SNTNL.rqlyThreshold" class="w-28" :min="30" :max="70"
                            /></label>
                        </div>
                        <div class="etx-row">
                            <label
                                >最低卫星数
                                <UInputNumber v-model="cfg.GPSHOMER.homeMinSats" class="w-28" :min="4" :max="20"
                            /></label>
                            <label
                                >相对高度
                                <UInputNumber v-model="cfg.GPSHOMER.maxAlt" class="w-32" :min="0" :max="500" :step="10"
                            /></label>
                            <label
                                >离家距离
                                <UInputNumber
                                    v-model="cfg.GPSHOMER.maxDist"
                                    class="w-32"
                                    :min="0"
                                    :max="5000"
                                    :step="100"
                            /></label>
                        </div>
                        <p class="text-muted">高度和距离沿用脚本单位。0 表示关闭对应提醒。独立电池告警优先于全局值。</p>
                    </template>
                    <template v-else-if="tab === tabs[3]">
                        <div v-for="(group, k) in alerts" :key="k" class="etx-panel etx-stack">
                            <div class="etx-row">
                                <strong>{{ k }}</strong>
                                <USwitch v-model="cfg[k].audio" label="语音" />
                                <USwitch v-model="cfg[k].haptic" label="振动" />
                                <label
                                    >强度 <UInputNumber v-model="cfg[k].hapticStrength" class="w-28" :min="1" :max="3"
                                /></label>
                            </div>
                            <div class="grid gap-3 lg:grid-cols-2">
                                <div v-for="(item, key) in group" :key="key" class="etx-row">
                                    <span class="w-24">{{ item[0] }}</span>
                                    <label class="cursor-pointer text-primary focus-within:underline"
                                        >导入<input
                                            class="sr-only"
                                            type="file"
                                            accept="audio/*"
                                            :aria-label="'导入' + item[0]"
                                            @change="upload(k, String(key), $event)"
                                    /></label>
                                    <USelect
                                        :aria-label="item[0]"
                                        :model-value="selection(k, String(key))"
                                        class="w-44"
                                        :items="choices(k, String(key))"
                                        @update:model-value="(v: string) => sound(k, String(key), v)"
                                    />
                                    <UButton
                                        variant="ghost"
                                        :disabled="selection(k, String(key)) === '静音'"
                                        @click="preview(k, cfg[k].sounds[key] || 'cn' + item[1] + '.wav')"
                                        >试听</UButton
                                    >
                                </div>
                            </div>
                        </div>
                    </template>
                    <template v-else>
                        <p>最近可靠坐标 · {{ state.positions[model] ?? "暂无缓存" }}</p>
                        <p v-if="state.warning" role="alert">{{ state.warning }}</p>
                        <p v-for="(f, i) of state.history" :key="i">
                            {{ f.model }} · {{ f.date }} {{ f.time }} · {{ f.lat }}, {{ f.lon }}
                        </p>
                        <p v-if="!state.history.length">暂无已结束航次记录。</p>
                        <p>飞前检查提示</p>
                        <p>
                            THROTTLE 油门未归零 · ANGLE 姿态倾角过大 · RXLOSS 接收信号丢失 · GPS 定位未满足要求 · DROP
                            失控保护为直接停机。请在飞控核实具体原因。
                        </p>
                        <p>
                            遥测需检查 FM、GPS、Sats、RQly、1RSS、RFMD、RxBt、Curr 和
                            Capa。无数据时不能据此判断可以起飞。
                        </p>
                        <details v-if="w.modes[model]">
                            <summary>上次读取的飞控模式</summary>
                            <pre class="whitespace-pre-wrap">{{ w.modes[model] }}</pre>
                        </details>
                    </template>
                </fieldset>
                <div class="etx-row">
                    <UButton :disabled="!!r.busy" @click="save">备份并保存设置</UButton
                    ><span class="text-sm text-muted">仅写入已更改的配置和新选用的语音</span>
                </div>
            </template>
        </div>
    </details>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { useWingman } from "@/composables/edgetx/useWingman";
import { alerts, addBattery, addPack, modules, type Alarm } from "@/js/edgetx/wingman";
const { r, model, state, cfg, load, save, preview, upload } = useWingman();
const tabs = ["模型与显示", "电池档案", "告警阈值", "语音与振动", "诊断与记录"],
    tab = ref(tabs[0]);
const w = computed(() => cfg.value?.WINGMAN),
    b = computed(() => cfg.value?.LIPONY);
const switches = { gps: "定位", lipo: "电池", link: "链路" };
const sensors = { voltage: "电压 RxBt", current: "电流 Curr", capacity: "用量 Capa" };
const languages = [
    { label: "中文", value: "cn" },
    { label: "English", value: "en" },
    { label: "Deutsch", value: "de" },
];
const maps = [
    { label: "国内地图", value: "cn" },
    { label: "Google Maps", value: "google" },
];
const times = [
    { label: "计时器", value: "timer" },
    { label: "预计剩余", value: "timeleft" },
];
const views = ["compass", "horizon", "tiles"],
    bars = ["solid", "segments", "zones"],
    display = ["gpsView", "barStyle"] as const;
const binding = computed(() => b.value?.models[model.value]);
function bind() {
    return (b.value!.models[model.value] ??= { cells: 6, batteryIds: [] });
}
function toggle(id: string | number, on: boolean) {
    const m = bind();
    m.batteryIds = on ? [...m.batteryIds, id] : m.batteryIds.filter((k) => k !== id);
}
function sensor(key: string, v: string) {
    const map = (bind().sensors ??= {});
    if (v.trim()) map[key] = v.trim();
    else delete map[key];
}
function override(k: (typeof display)[number], v: string) {
    const m = (w.value!.models[model.value] ??= {});
    if (v === "default") delete m[k];
    else m[k] = v;
}
function language(v: string) {
    for (const k of modules) cfg.value![k].language = v;
}
function customThreshold(p: Parameters<typeof addPack>[1], on: boolean) {
    if (on) {
        p.warnPct = b.value!.warnPct;
        p.critPct = b.value!.critPct;
    } else {
        delete p.warnPct;
        delete p.critPct;
    }
}
function selection(k: Alarm, id: string) {
    const v = cfg.value![k].sounds[id];
    return v === false || (v == null && k === "SNTNL" && ["conn", "lost", "rec"].includes(id))
        ? "静音"
        : v || "默认中文";
}
function choices(k: Alarm, id: string) {
    return [...new Set(["默认中文", "静音", selection(k, id), ...state.value!.sounds[k]])];
}
function sound(k: Alarm, id: string, v: string) {
    const values = cfg.value![k].sounds;
    if (v === "默认中文") {
        const item = Object.entries(alerts[k]).find(([key]) => key === id);
        if (item) values[id] = `cn${item[1][1]}.wav`;
    } else values[id] = v === "静音" ? false : v;
}
</script>
