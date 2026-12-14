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
    <div v-if="r.busy || (r.message && !r.error && !r.review && !r.packages.size)" class="etx-notice" role="status">
        <UAlert
            :color="r.busy ? 'info' : 'success'"
            :icon="r.busy ? 'i-lucide-loader-circle' : 'i-lucide-circle-check'"
            :title="r.busy || r.message"
            :description="r.busy && r.review ? '请保持连接，不要拔出 SD 卡或关闭页面。' : undefined"
        />
        <UProgress
            v-if="r.busy"
            :model-value="r.percent ?? null"
            :status="r.percent !== undefined"
            size="lg"
            aria-label="当前操作进度"
        />
    </div>
</template>
<script setup lang="ts">
import { useRadio } from "@/stores/edgetx/device";
const r = useRadio();
</script>
