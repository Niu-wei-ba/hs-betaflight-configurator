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
    <UButton
        color="neutral"
        variant="outline"
        :icon="folder ? 'i-lucide-folder-open' : 'i-lucide-upload'"
        @click="input?.click()"
        >{{ label }}</UButton
    >
    <input
        ref="input"
        class="etx-hidden"
        type="file"
        :aria-label="label"
        :accept="accept"
        :multiple="multiple || folder"
        :webkitdirectory="folder ? '' : undefined"
        @change="changed"
    />
</template>
<script setup lang="ts">
import { ref } from "vue";
defineProps<{ label: string; folder?: boolean; multiple?: boolean; accept?: string }>();
const emit = defineEmits<{ pick: [files: File[]] }>();
const input = ref<HTMLInputElement>();
function changed() {
    const list = Array.from(input.value?.files ?? []);
    if (input.value) input.value.value = "";
    if (list.length) emit("pick", list);
}
</script>
