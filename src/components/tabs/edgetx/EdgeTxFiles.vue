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
        <div v-if="!r.info" class="etx-row">
            选择 SD 卡，或打开备份。 <EdgeTxPick label="导入只读目录" folder @pick="r.importCard" /><EdgeTxPick
                label="打开备份 ZIP"
                accept=".zip"
                @pick="r.importCard"
            />
        </div>
        <template v-else>
            <div class="etx-row">
                <UButton color="neutral" variant="outline" @click="go(r.scope)">{{ r.scope || r.disk.name }}</UButton>
                <button v-for="part in crumbs" :key="part" @click="go(part)">/ {{ leaf(part) }}</button>
                <UButton color="neutral" variant="ghost" @click="go(r.path)">刷新</UButton>
            </div>
            <div class="etx-row">
                <EdgeTxPick label="上传文件" multiple @pick="upload" />
                <EdgeTxPick label="上传目录" folder @pick="upload" />
                <UButton color="neutral" variant="outline" @click="mkdir">新建目录</UButton>
                <UButton
                    v-for="action in actions"
                    :key="action"
                    :disabled="
                        !selected.length ||
                        (action === '重命名' && (selected.length !== 1 || selected.some(isAudioPath)))
                    "
                    color="neutral"
                    variant="outline"
                    @click="act(action)"
                    >{{ action }}</UButton
                >
            </div>
            <div class="etx-row">
                <UInput class="max-w-full" v-model="query" aria-label="搜索当前目录" placeholder="搜索当前目录" />
                <USelect aria-label="排序" v-model="sort" :items="['名称', '大小']" class="w-32 max-w-full" />
                <label
                    ><UCheckbox
                        :model-value="!!rows.length && rows.every((x) => selected.includes(x.path))"
                        @update:model-value="toggle"
                    />全选 · 已选 {{ selected.length }} 项</label
                >
            </div>
            <div class="etx-browser">
                <nav aria-label="文件夹">
                    <button
                        v-for="p in tree"
                        :key="p"
                        :class="{ active: p === r.path }"
                        :style="{ paddingLeft: (p ? p.split('/').length * 10 : 4) + 'px' }"
                        @click="go(p)"
                    >
                        <UIcon name="i-lucide-folder" />{{ leaf(p) || "SD 卡" }}
                    </button>
                </nav>
                <div class="etx-list">
                    <button v-if="r.path !== r.scope" class="etx-row" @click="go(parent(r.path))">↰ 上一级</button>
                    <div v-for="e in rows" :key="e.path" class="etx-row" :class="{ chosen: preview === e.path }">
                        <UCheckbox
                            :model-value="selected.includes(e.path)"
                            @update:model-value="
                                (on: boolean | 'indeterminate') =>
                                    (selected = on ? [...selected, e.path] : selected.filter((v) => v !== e.path))
                            "
                            :aria-label="'选择 ' + leaf(e.path)"
                        />
                        <UIcon :name="e.dir ? 'i-lucide-folder' : 'i-lucide-file'" />
                        <button class="flex-1 text-left" @click="e.dir ? go(e.path) : (preview = e.path)">
                            {{ leaf(e.path) }}
                        </button>
                        <span v-if="!e.dir">{{ sizeLabel(e.size) }}</span>
                        <UButton size="xs" variant="ghost" color="neutral" @click="get([e.path])">下载</UButton>
                    </div>
                    <p v-if="!rows.length">此处没有匹配的文件。</p>
                </div>
            </div>
            <div v-if="preview" class="etx-panel etx-stack">
                <code>{{ preview }}</code
                ><EdgeTxPreview :path="preview" />
                <UButton v-if="editable" @click="edit">编辑素材</UButton>
            </div>
            <p class="etx-note">所有操作先进入修改清单。移动和改名会先复制并核验，再移除原文件。配置和脚本仅供预览。</p>
        </template>
    </div>
</template>
<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { useRadio } from "@/stores/edgetx/device";
import {
    leaf,
    join,
    parent,
    key,
    isAudioPath,
    namePart,
    download,
    sizeLabel,
    under,
    type Entry,
} from "@/js/edgetx/filesystem";
import { fromFiles } from "@/js/edgetx/archive";
import EdgeTxPick from "./EdgeTxPick.vue";
import EdgeTxPreview from "./EdgeTxPreview.vue";
const r = useRadio(),
    list = ref<Entry[]>([]),
    selected = ref<string[]>([]),
    query = ref(""),
    sort = ref("名称"),
    preview = ref(""),
    tree = ref<string[]>([]);
const actions = ["下载", "复制", "移动", "重命名", "删除"] as const;
const rows = computed(() =>
    list.value
        .filter((e) => key(leaf(e.path)).includes(key(query.value)))
        .sort(
            (a, b) =>
                Number(b.dir) - Number(a.dir) ||
                (sort.value === "大小" ? b.size - a.size : 0) ||
                a.path.localeCompare(b.path),
        ),
);
const crumbs = computed(() =>
    r.path
        .split("/")
        .map((_, i, a) => a.slice(0, i + 1).join("/"))
        .filter((p) => p && p !== r.scope),
);
const editable = computed(
    () => /^sounds\/.+\.wav$/i.test(preview.value) || (r.isColor && /^images\/[^/]+\.png$/i.test(preview.value)),
);
let serial = 0;
async function go(p: string) {
    const id = ++serial;
    try {
        const result = await r.disk.list(p);
        if (id !== serial) return;
        r.path = p;
        list.value = result;
        selected.value = [];
        preview.value = query.value = "";
        tree.value = [
            ...new Set([
                r.scope,
                ...crumbs.value,
                ...r.entries.filter((e) => e.dir && parent(e.path) === r.scope).map((e) => e.path),
                ...result.filter((e) => e.dir).map((e) => e.path),
            ]),
        ].sort();
    } catch {
        if (p !== r.scope) await go(r.scope);
        else r.error = "目录读取失败，请重新连接。";
    }
}
watch(
    () => r.info,
    () => {
        if (r.info) void go(r.path);
    },
    { immediate: true },
);
function edit() {
    const path = preview.value;
    if (/^sounds/i.test(path)) {
        r.language = path.split("/")[1];
        r.sound = path;
        r.current = 1;
    } else {
        r.imageKind = /\/splash\.png$/i.test(path)
            ? "开机画面"
            : /\/shutdown\.png$/i.test(path)
              ? "关机画面"
              : "模型图片";
        r.image = path;
        r.current = 2;
    }
}
function toggle() {
    selected.value = rows.value.every((e) => selected.value.includes(e.path)) ? [] : rows.value.map((e) => e.path);
}
function upload(files: File[]) {
    void r.run("检查上传文件…", () => r.stage(fromFiles(files).map((e) => ({ ...e, path: join(r.path, e.path) }))));
}
function mkdir() {
    const name = prompt("新目录名称");
    if (name) void r.run("检查目录…", () => r.stage([{ path: join(r.path, namePart(name)), data: "dir" }]));
}
function get(paths: string[]) {
    if (paths.length === 1 && !list.value.find((e) => e.path === paths[0])?.dir) {
        void r.run("读取文件…", async () => {
            const data = await r.disk.read(paths[0]);
            if (data instanceof Blob) download(data, leaf(paths[0]));
            else throw Error("找不到文件");
        });
    } else r.archive(paths);
}
function act(mode: (typeof actions)[number]) {
    const paths = [...selected.value];
    if (mode === "下载") {
        get(paths);
        return;
    }
    void r.run("生成文件操作清单…", async () => {
        let target = "";
        if (mode === "重命名") {
            const name = prompt("新名称", leaf(paths[0]));
            if (!name) return;
            target = join(r.path, namePart(name));
        } else if (mode !== "删除") {
            const path = prompt("目标目录的完整相对路径，留空表示根目录", r.scope || "");
            if (path === null) return;
            target = path.replace(/^\/|\/$/g, "");
            if (!under(target, r.scope)) throw Error("超出授权目录");
        }
        await r.manage(paths, mode, target);
        r.review = r.modified;
    });
}
</script>
