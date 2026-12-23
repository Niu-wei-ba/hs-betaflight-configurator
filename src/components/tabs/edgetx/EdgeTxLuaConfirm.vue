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
    <UModal
        open
        :title="task.action + task.entry.name"
        :dismissible="!r.busy"
        :close="!r.busy"
        @update:open="
            (v: boolean) => {
                if (!v && !r.busy) s.review = undefined;
            }
        "
    >
        <template #body>
            <div class="space-y-4 text-sm">
                <div class="rounded-lg bg-muted p-3">
                    <strong>{{ r.model || r.disk.name }} · {{ task.screen }} · {{ types[task.variant.type] }}</strong>
                    <p>
                        SD 资源 {{ r.info?.version || "未知" }} · 固件请在遥控器确认{{
                            r.info?.radioVersion ? "（配置记录 " + r.info.radioVersion + "）" : ""
                        }}
                    </p>
                    <p v-if="task.backup" class="break-all">
                        备份来源 {{ task.backup.name }} · {{ new Date(task.backup.time).toLocaleString() }}
                    </p>
                    <p v-else-if="task.action === '卸载'">
                        {{ task.entry.author }} · {{ task.state.version || "v" + task.entry.version }}
                    </p>
                    <p v-else>
                        {{ task.entry.author }} · {{ task.state.version ? task.state.version + " → " : "" }}v{{
                            task.entry.version
                        }}
                        · {{ builtins.includes(task.entry) ? "地面站内置" : "已验证签名" }}
                    </p>
                </div>
                <p v-if="task.action === '卸载'" class="font-semibold text-error">
                    请先在模型中解除脚本绑定。仅移除下列文件，保留历史日志。
                </p>
                <p v-else-if="task.backup">请核对是同一张卡，并确保备份来自可信来源。恢复会撤销下列改动。</p>
                <template v-else>
                    <p v-if="task.action === '更新'">{{ task.entry.changelog[0] }}</p>
                    <p>{{ task.entry.requirements }}</p>
                    <p v-if="task.entry.logs && r.scope">当前仅授权子目录，请手动确认根目录 LOGS 已存在且可写。</p>
                </template>
                <ul class="space-y-1">
                    <li v-for="c in task.changes" :key="c.path" class="flex gap-3">
                        <span class="shrink-0" :class="{ 'text-error': c.after === null }">{{
                            c.after === null ? "移除" : c.before ? "覆盖" : "新建"
                        }}</span
                        ><code class="break-all">{{ c.path }}</code>
                    </li>
                </ul>
                <div v-if="task.conflicts.length" class="space-y-2 rounded-lg bg-error/10 p-3">
                    <strong>以下文件与预期不符，将按清单覆盖或移除</strong>
                    <div
                        v-for="c of task.changes.filter((item) => task.conflicts.includes(item.path))"
                        :key="c.path"
                        class="break-all"
                    >
                        {{ c.path }}
                        <p class="font-mono text-xs">当前 {{ c.before || "缺失" }}</p>
                        <p class="font-mono text-xs">目标 {{ c.after || "删除" }}</p>
                    </div>
                    <UCheckbox v-model="replace" :disabled="!!r.busy" label="已核对差异，允许处理冲突文件" />
                </div>
                <p>
                    请在电脑上选择备份文件夹。ZIP 备份校验成功后才会写卡，首次安装也可撤销。{{
                        r.modified ? "其他待修改项不会一起写入。" : ""
                    }}
                </p>
                <UCheckbox v-model="ack" :disabled="!!r.busy" label="已核对脚本来源和操作路径" />
                <div v-if="r.busy" class="space-y-2">
                    <EdgeTxProgress />
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span v-for="(step, i) in steps" :key="step" class="flex items-center gap-1">
                            <UIcon
                                :name="
                                    i < phase
                                        ? 'i-lucide-circle-check'
                                        : i === phase
                                          ? 'i-lucide-circle-dot'
                                          : 'i-lucide-circle'
                                "
                                :class="i < phase ? 'text-success' : i === phase ? 'text-primary' : 'text-muted'"
                            />{{ step }}
                        </span>
                    </div>
                    <p>请保持连接，等待回读校验完成。</p>
                </div>
            </div>
        </template>
        <template #footer>
            <div class="flex w-full flex-wrap justify-end gap-2">
                <UButton variant="outline" color="neutral" :disabled="!!r.busy" @click="s.review = undefined"
                    >取消</UButton
                >
                <UButton
                    :disabled="!ack || (!replace && !!task.conflicts.length)"
                    :loading="!!r.busy"
                    :color="task.action === '卸载' ? 'error' : 'primary'"
                    @click="s.confirm"
                    >选择备份位置并{{ task.action }}</UButton
                >
            </div>
        </template>
    </UModal>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { useRadio } from "@/stores/edgetx/device";
import { useLuaStore } from "@/stores/edgetx/lua";
import { types } from "@/js/edgetx/lua/catalog";
import { builtins } from "@/js/edgetx/lua/resources";
import EdgeTxProgress from "./EdgeTxProgress.vue";
const s = useLuaStore(),
    r = useRadio();
defineProps<{ task: NonNullable<typeof s.review> }>();
const steps = ["核对清单", "备份原文件", "写入并回读", "更新列表"];
const phase = computed(() =>
    r.busy.startsWith("正在更新文件列表") ? 3 : (r.percent ?? 0) >= 50 ? 2 : (r.percent ?? 0) >= 25 ? 1 : 0,
);
const ack = ref(false),
    replace = ref(false);
</script>
