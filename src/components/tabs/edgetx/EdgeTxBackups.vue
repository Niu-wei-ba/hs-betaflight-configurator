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
    <div class="etx-stack">
        <h3>备份与恢复</h3>
        <div class="etx-row">
            <UButton :disabled="!r.info" @click="r.archive([r.scope])">导出完整授权目录</UButton>
            <USelect
                aria-label="分类备份"
                class="w-40 max-w-full"
                :model-value="dir || undefined"
                :items="dirs"
                placeholder="选择分类"
                @update:model-value="(v: string | undefined) => (dir = v ?? '')"
            />
            <UButton :disabled="!dir" variant="outline" @click="r.archive([dir], dir + '.zip')">导出分类</UButton>
            <EdgeTxPick label="从备份 ZIP 恢复" accept=".zip" @pick="restoreZip" />
        </div>
        <p>
            普通目录 ZIP 会合并到当前授权目录，同名文件在清单中确认。不会移除记录中没有的文件。超过 512 MB
            的备份请先解压，再通过文件管理分批导入。
        </p>
        <h3>写入前备份</h3>
        <p>
            每次写入前自行选择电脑上的文件夹保存 ZIP。下方列出本次会话与旧版记录，重新打开后可从 ZIP
            恢复。写入前备份能撤销新增文件并还原原文件。
        </p>
        <p v-if="!r.backups.length">暂无备份</p>
        <div v-for="b in r.backups" :key="b.id" class="etx-panel etx-stack">
            <strong>{{ new Date(b.time).toLocaleString() }} · {{ b.name }} · {{ b.items.length }} 项</strong>
            <p>{{ status(b.id) }}</p>
            <div class="etx-row">
                <UButton :disabled="!r.live" @click="r.recover(b)">恢复本次修改</UButton>
                <UButton variant="outline" :disabled="!b.items.some((e) => e.original !== null)" @click="save(b)"
                    >导出原文件</UButton
                >
                <UButton variant="ghost" color="error" @click="r.erase(b.id)">移除记录</UButton>
            </div>
            <details>
                <summary>逐项查看</summary>
                <div class="etx-list">
                    <div v-for="(item, i) in b.items" :key="item.path" class="etx-row">
                        <code>{{ item.path }}</code
                        >{{ i < (r.statuses.find((s) => s.id === b.id)?.done ?? 0) ? "已校验" : "未确认" }}
                        <UButton size="xs" :disabled="!r.live" variant="outline" @click="r.recover(b, item.path)"
                            >恢复此项</UButton
                        >
                    </div>
                </div>
            </details>
        </div>
    </div>
</template>
<script setup lang="ts">
import { computed, ref } from "vue";
import { useRadio } from "@/stores/edgetx/device";
import { readBackup } from "@/js/edgetx/backup";
import { restore } from "@/js/edgetx/changes";
import { exportZip, unpack } from "@/js/edgetx/archive";
import { parent } from "@/js/edgetx/filesystem";
import type { Backup } from "@/js/edgetx/changes";
import EdgeTxPick from "./EdgeTxPick.vue";
const r = useRadio(),
    dir = ref("");
const dirs = computed(() => r.entries.filter((e) => e.dir && parent(e.path) === r.scope).map((e) => e.path));
function status(id: string) {
    const s = r.statuses.find((s) => s.id === id);
    return s?.state === "complete" ? "全部写入并校验" : `中断或未完成，已校验 ${s?.done ?? 0} 项。${s?.error ?? ""}`;
}
function save(b: Backup) {
    void r.run("导出原文件…", () =>
        exportZip(`EdgeTX-${b.time}.zip`, async () => b.items.map((e) => ({ path: e.path, data: e.original })), true),
    );
}
function restoreZip(files: File[]) {
    void r.run("校验 ZIP…", async () => {
        if (!r.live) throw Error("请先授权目标目录");
        const items = await unpack(files[0], true);
        const backup = await readBackup(items);
        if (backup && !confirm(`确认将 ${backup.name} 的备份恢复到 ${r.disk.name}？这会撤销本次新增的文件。`)) return;
        await r.stage(backup ? await restore(r.disk, backup) : items.filter((e) => e.path !== r.scope));
        r.review = r.modified;
    });
}
</script>
