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
    <section class="gx-panel gx-shop" aria-label="模拟器 Lua 商店">
        <div class="gx-bar">
            <h2><UIcon name="i-lucide-store" />Lua 商店</h2>
            <p>仅安装到 {{ radios[model].label }} 虚拟 SD 卡，自动保存并重启模拟器。</p>
        </div>
        <UProgress
            v-if="loading || progress !== undefined"
            :model-value="progress ?? null"
            size="xs"
            aria-label="模拟器脚本进度"
        />
        <p v-if="offline" role="status">在线索引不可用，当前显示内置脚本。</p>
        <p v-if="scanError" role="alert">{{ scanError }}</p>
        <div v-if="items.length" class="gx-shop-list">
            <article v-for="{ entry, variant } of items" :key="entry.id" class="gx-bar">
                <div>
                    <strong>{{ entry.name }}</strong>
                    <span class="ml-2 text-xs text-muted">v{{ entry.version }} · {{ types[variant.type] }}</span>
                    <p v-if="installed(entry)">{{ instruction(variant) }}</p>
                    <p v-else>{{ entry.description }}</p>
                </div>
                <div class="gx-actions">
                    <UBadge v-if="installed(entry)" role="status" color="success" variant="subtle">已安装</UBadge>
                    <UButton
                        v-if="installed(entry) && trialModel(variant)"
                        icon="i-lucide-play"
                        :disabled="busy || checking"
                        @click="emit('trial', entry.name, variant)"
                        >试运行</UButton
                    >
                    <UButton
                        v-else
                        :variant="installed(entry) ? 'outline' : 'solid'"
                        icon="i-lucide-download"
                        :disabled="busy || checking"
                        @click="emit('install', entry)"
                        >{{ action(entry) }}</UButton
                    >
                </div>
            </article>
        </div>
        <p v-else-if="!loading">商店暂无适配此机型的脚本。</p>
    </section>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { types, type ScriptEntry, type Variant } from "@/js/edgetx/lua/catalog";
import { inspect } from "@/js/edgetx/lua/installer";
import { builtins, online } from "@/js/edgetx/lua/resources";
import { simulatorVariant } from "@/js/edgetx/simulator/luaInstall";
import { trialModel } from "@/js/edgetx/simulator/luaTrial";
import { simulatorDisk } from "@/js/edgetx/simulator/virtualCard";
import { radios, type RadioModel } from "@/js/edgetx/simulator/radio";

const props = defineProps<{ model: RadioModel; busy: boolean; progress?: number; focus?: string }>();
const emit = defineEmits<{
    installed: [type: "TOOLS" | "TELEMETRY"];
    install: [entry: ScriptEntry];
    trial: [name: string, variant: Variant];
}>();
const entries = shallowRef(builtins);
const items = computed(() =>
    entries.value
        .flatMap((entry) => {
            const variant = simulatorVariant(entry, props.model);
            return variant ? [{ entry, variant }] : [];
        })
        .sort((a, b) => Number(b.entry.id === props.focus) - Number(a.entry.id === props.focus)),
);
const loading = ref(true);
const offline = ref(false);
const checking = ref(false);
const scanError = ref("");
const states = shallowRef(new Map<string, string>());
const installed = (entry: ScriptEntry) => states.value.get(entry.id) === "已安装";
const controller = new AbortController();
onScopeDispose(() => controller.abort());
void online(controller.signal)
    .then((next) => {
        if (!controller.signal.aborted) entries.value = next;
    })
    .catch(() => {
        offline.value = true;
    })
    .finally(() => {
        loading.value = false;
    });

function instruction(variant: Variant) {
    if (variant.type === "WIDGETS") {
        return "试运行已启用中文字库。手动添加请进入 UI Setup → Screen 1 → Setup widgets，显示中文需将菜单语言设为简体中文。";
    }
    if (variant.type === "TELEMETRY") return "在 MDL → DISPLAY 选择 Script，绑定后按 TELE 打开。";
    return "按 SYS，在工具菜单选择脚本并按 ENT。";
}
function action(entry: ScriptEntry) {
    switch (states.value.get(entry.id)) {
        case "可更新":
            return "更新";
        case "文件缺失":
            return "修复安装";
        case "已安装":
            return "重新安装";
        case "同名冲突":
        case "本地已修改":
            return "核对替换";
        default:
            return "一键安装";
    }
}

watch(
    [items, () => props.busy],
    async ([next, busy], _, cleanup) => {
        let stale = false;
        cleanup(() => {
            stale = true;
        });
        if (busy) return;
        checking.value = true;
        scanError.value = "";
        const result = new Map<string, string>();
        try {
            const disk = await simulatorDisk(props.model);
            for (const { entry, variant } of next) {
                if (stale) return;
                result.set(entry.id, (await inspect(disk, variant)).state);
            }
        } catch {
            if (!stale) scanError.value = "无法检查虚拟卡上的脚本，请重新打开模拟器。";
        } finally {
            if (!stale) {
                const found = next.find(
                    ({ entry }) =>
                        result.get(entry.id) === "已安装" &&
                        (entry.id === props.focus || states.value.get(entry.id) !== "已安装"),
                );
                if (found && found.variant.type !== "WIDGETS")
                    emit("installed", found.variant.type === "TELEMETRY" ? "TELEMETRY" : "TOOLS");
                states.value = result;
                checking.value = false;
            }
        }
    },
    { immediate: true },
);
</script>
