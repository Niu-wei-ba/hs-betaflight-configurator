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
        <div class="etx-row">
            <h3>已安装主题</h3>
            <EdgeTxPick label="安装 ZIP" accept=".zip" @pick="pick" />
            <EdgeTxPick label="导入主题文件夹" folder @pick="pick" />
            <UButton
                @click="
                    r.category = '主题';
                    r.current = 5;
                "
                >在线资源</UButton
            >
        </div>
        <p>安装完成后，请在遥控器的主题设置里选择新主题。内置 EdgeTX 主题可能没有 theme.yml。</p>
        <div class="etx-grid">
            <div v-for="t in r.info?.themes" :key="t.folder" class="etx-panel etx-stack">
                <h3>{{ t.name }} {{ r.theme === t.folder ? "· 编辑目标" : "" }}</h3>
                <EdgeTxPreview v-if="t.preview" :path="preview(t)" />
                <p>{{ t.author }} {{ t.info }}</p>
                <p>{{ t.sizes.join(" · ") || "通用或未指定尺寸" }}</p>
                <div class="flex">
                    <span
                        v-for="(c, i) in t.palette"
                        :key="i"
                        class="h-5 w-5"
                        :style="{ backgroundColor: c }"
                        :title="c"
                    />
                </div>
                <div class="etx-row">
                    <UButton
                        @click="
                            r.theme = t.folder;
                            r.imageKind = '壁纸';
                            r.current = 2;
                        "
                        >更换壁纸</UButton
                    >
                    <UButton variant="outline" @click="copy(t.folder)">创建副本</UButton>
                    <UButton variant="outline" @click="r.archive(['THEMES/' + t.folder], t.folder + '.zip')"
                        >导出</UButton
                    >
                    <UButton
                        color="error"
                        variant="ghost"
                        @click="r.run('检查文件…', () => r.manage(['THEMES/' + t.folder], '删除'))"
                        >删除</UButton
                    >
                </div>
            </div>
        </div>
    </div>
</template>
<script setup lang="ts">
import { useRadio } from "@/stores/edgetx/device";
import { background, type Theme } from "@/js/edgetx/profiles";
import { key, namePart, filesAt } from "@/js/edgetx/filesystem";
import { parseDocument, stringify } from "yaml";
import EdgeTxPick from "./EdgeTxPick.vue";
import EdgeTxPreview from "./EdgeTxPreview.vue";
const r = useRadio();
function pick(files: File[]) {
    void r.run("检查资源…", () => r.ingest(files));
}
function preview(t: Theme) {
    const bg = background(t.folder, r.screen, r.entries);
    return r.entries.some((e) => e.path === bg) ? bg : t.preview;
}
function copy(folder: string) {
    const name = prompt("副本名称", `${folder}-copy`);
    if (!name) return;
    void r.run("创建主题副本…", async () => {
        const path = `THEMES/${namePart(name)}`;
        if ((await r.disk.read(path)) !== null) throw Error("主题已存在");
        const edits = (await filesAt(r.disk, `THEMES/${folder}`)).map((e) => ({
            ...e,
            path: path + e.path.slice(7 + folder.length),
        }));
        const config = edits.find((e) => key(e.path) === key(`${path}/theme.yml`));
        if (!(config?.data instanceof Blob)) {
            if (key(folder) !== "edgetx") throw Error("缺少 theme.yml，无法复制此主题。");
            // EdgeTX initializes missing color entries from its built-in palette.
            const yaml = stringify(
                { summary: { name, author: "EdgeTX Team", info: "EdgeTX Default" } },
                { directives: true },
            );
            edits.push({ path: `${path}/theme.yml`, data: new Blob([yaml]) });
            return r.stage(edits);
        }
        const doc = parseDocument(await config.data.text());
        doc.setIn(["summary", "name"], name);
        config.data = new Blob([doc.toString()]);
        await r.stage(edits);
    });
}
</script>
