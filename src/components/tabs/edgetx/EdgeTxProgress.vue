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
    <div
        v-if="r.busy || (r.message && !r.error && !r.review && !r.packages.size)"
        class="etx-notice mb-2 space-y-1"
        role="status"
    >
        <div class="flex items-center gap-2 text-sm">
            <UIcon
                :name="r.busy ? 'i-lucide-loader-circle' : 'i-lucide-info'"
                class="size-4 shrink-0"
                :class="r.busy ? 'animate-spin text-primary' : 'text-muted'"
            />
            <span class="min-w-0 flex-1">{{ r.busy || r.message }}</span>
            <UButton
                v-if="!r.busy"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-x"
                aria-label="关闭提示"
                @click="r.message = ''"
            />
        </div>
        <p v-if="r.busy && r.review" class="text-sm font-medium">请保持连接，不要拔出 SD 卡或关闭页面。</p>
        <UProgress
            v-if="r.busy"
            :model-value="r.percent ?? null"
            :status="r.percent !== undefined"
            size="sm"
            aria-label="当前操作进度"
        />
    </div>
</template>
<script setup lang="ts">
import { useRadio } from "@/stores/edgetx/device";
const r = useRadio();
</script>
