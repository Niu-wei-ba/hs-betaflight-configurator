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
    <div class="etx-row">
        <UButton icon="i-lucide-arrow-left" variant="ghost" color="neutral" @click="$emit('back')">返回商店</UButton>
        <h3>{{ entry.name }} · {{ entry.alias }} v{{ entry.version }}</h3>
    </div>
    <div class="etx-row">
        <UButton
            v-for="(label, i) in tabs"
            :key="label"
            :color="section === i ? 'primary' : 'neutral'"
            :variant="section === i ? 'soft' : 'ghost'"
            :aria-pressed="section === i"
            @click="section = i"
            >{{ label }}</UButton
        >
    </div>
    <div class="etx-panel etx-stack">
        <template v-if="section === 0">
            <strong>{{ entry.description }}</strong>
            <p>{{ entry.requirements }}</p>
            <p>{{ entry.author }} · {{ entry.updated }} · {{ entry.license }}</p>
            <div v-for="v in entry.variants" :key="v.screens[0]">
                <strong>{{ types[v.type] }} · {{ v.screens.join(" / ") }}</strong>
                <p>{{ v.screens.flatMap((size) => profiles[size] || []).join("、") }}</p>
                <details>
                    <summary class="cursor-pointer">安装文件（{{ v.files.length }}）</summary>
                    <code v-for="f in v.files" :key="f.path" class="block"
                        >{{ f.path }} · {{ sizeLabel(f.bytes) }}</code
                    >
                </details>
            </div>
        </template>
        <template v-else-if="section === 3">
            <p v-for="line in entry.changelog" :key="line">{{ line }}</p>
        </template>
        <template v-else-if="variant">
            <div class="etx-row">
                <USelect v-model="size" :items="entry.previews" aria-label="查看屏幕" class="w-36" />
                <strong>{{ types[variant.type] }}</strong>
                <span v-if="section === 1">Lua 模拟预览</span>
                <span v-if="s.screen && s.screen !== size" class="text-muted"
                    >仅切换展示，安装仍按 {{ s.screen }} 匹配</span
                >
            </div>
            <img
                v-if="section === 1"
                class="mx-auto max-h-96 max-w-full rounded-md object-contain ring-1 ring-(--surface-400)"
                :src="preview(entry, size)"
                :alt="entry.name + ' ' + size + ' 模拟预览'"
            />
            <template v-else>
                <strong>在遥控器上启用 {{ entry.alias }}</strong>
                <ol class="list-decimal space-y-2 pl-6">
                    <li v-for="step in variant.steps" :key="step">{{ step }}</li>
                </ol>
                <p>{{ entry.requirements }}</p>
                <div>
                    手动安装时，将 ZIP 中以下文件按原目录复制到 SD 卡。{{
                        entry.logs ? "请确保根目录下有 LOGS 文件夹。" : ""
                    }}
                    <code v-for="f in variant.files" :key="f.path" class="block">{{ f.path }}</code>
                </div>
                <div v-for="g in entry.guide" :key="g.title" class="border-t border-default pt-3">
                    <strong>{{ g.title }}</strong>
                    <p class="mt-1 whitespace-pre-line">{{ g.text }}</p>
                </div>
            </template>
        </template>
    </div>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { useLuaStore } from "@/stores/edgetx/lua";
import { profiles } from "@/js/edgetx/profiles";
import { sizeLabel } from "@/js/edgetx/filesystem";
import { types, type ScriptEntry } from "@/js/edgetx/lua/catalog";
import { variantFor } from "@/js/edgetx/lua/installer";
import { preview } from "@/js/edgetx/lua/resources";
const props = defineProps<{ entry: ScriptEntry; tab: number }>();
defineEmits<{ back: [] }>();
const s = useLuaStore();
const tabs = ["功能介绍", "效果预览", "使用说明", "更新记录"];
const section = ref(props.tab);
const size = ref(
    variantFor(props.entry, s.screen)
        ? s.screen
        : props.entry.previews.includes("480x320")
          ? "480x320"
          : props.entry.previews[0],
);
const variant = computed(() => variantFor(props.entry, size.value));
</script>
