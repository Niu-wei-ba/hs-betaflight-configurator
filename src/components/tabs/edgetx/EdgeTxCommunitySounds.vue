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
    <div v-for="pack in visible" :key="pack.id" class="etx-panel etx-stack">
        <h3>{{ pack.name }} · {{ pack.kind }}</h3>
        <span>中文 · {{ pack.tracks }} 条 · {{ sizeLabel(pack.archive.bytes) }}</span>
        <span v-if="pack.id === 'full'">含 {{ pack.system }} 条系统提示，可作为中文基础包</span>
        <span v-else-if="pack.system">含 {{ pack.system }} 条系统提示，建议先安装完整中文包</span>
        <span v-else>仅含自定义音轨，绑定时可按中文名查找</span>
        <span>安装至 SOUNDS/cn，同名文件会被替换</span>
        <div class="etx-row">
            <UButton variant="outline" @click="preview(pack)">{{ playing === pack.id ? "停止" : "试听" }}</UButton>
            <UButton @click="archive(pack, true)">下载安装</UButton>
            <UButton variant="link" @click="archive(pack, false)">下载 ZIP</UButton>
        </div>
    </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { useRadio } from "@/stores/edgetx/device";
import { useCommunitySounds } from "@/composables/edgetx/useCommunitySounds";
import { key, sizeLabel } from "@/js/edgetx/filesystem";
const props = defineProps<{ query: string }>();
const { packs, playing, preview, archive } = useCommunitySounds(useRadio());
const visible = computed(() =>
    packs.filter((pack) =>
        key(`${pack.name}语音包 ${pack.kind} 中文 cn`).replace(/\s/g, "").includes(key(props.query).replace(/\s/g, "")),
    ),
);
</script>
