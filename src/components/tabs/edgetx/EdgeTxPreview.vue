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
    <audio v-if="url && audio" :src="url" controls preload="none" :aria-label="path" />
    <img v-else-if="url" :src="url" :alt="path" />
    <pre v-else-if="text">{{ text }}</pre>
</template>
<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useRadio } from "@/stores/edgetx/device";
const props = defineProps<{ path: string }>();
const radio = useRadio(),
    url = ref(""),
    text = ref("");
const audio = computed(() => /\.(wav|mp3|ogg|m4a|flac)$/i.test(props.path));
watch(
    () => [props.path, radio.info] as const,
    async ([p], _, cleanup) => {
        let current = true;
        cleanup(() => {
            current = false;
            if (url.value) URL.revokeObjectURL(url.value);
        });
        url.value = text.value = "";
        if (!p) return;
        try {
            const f = await radio.disk.read(p);
            if (!current || !(f instanceof Blob)) return;
            if (audio.value || /\.(png|webp|jpe?g|bmp|gif)$/i.test(p)) url.value = URL.createObjectURL(f);
            else if (/\.(ya?ml|txt|lua|json|md|version|csv|log)$/i.test(p)) {
                const preview = await f.slice(0, 65536).text();
                if (current) text.value = preview + (f.size > 65536 ? "\n… 仅预览前 64 KB" : "");
            } else text.value = "二进制文件，请下载查看。";
        } catch {
            if (current) text.value = "读取失败，请重新扫描。";
        }
    },
    { immediate: true },
);
</script>
