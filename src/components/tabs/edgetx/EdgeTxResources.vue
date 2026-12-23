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
            <UButton
                v-for="type in r.monochrome ? ['语音包'] : ['语音包', '主题']"
                :key="type"
                :variant="kind === type ? 'solid' : 'outline'"
                @click="kind = type"
                >{{ type }}</UButton
            >
            <UInput class="max-w-full" v-model="query" placeholder="搜索名称或作者" aria-label="搜索在线资源" />
            <UButton variant="outline" @click="refresh">刷新</UButton>
            <EdgeTxPick label="导入 ZIP" accept=".zip" @pick="pick" />
            <EdgeTxPick label="导入目录" folder @pick="pick" />
        </div>
        <p v-if="kind === '语音包'">
            安装中文包后，请在遥控器上选择中文语音，再重新扫描 SD 卡。写入前请核对同名文件并备份。
        </p>
        <p v-else>官方源下载的 ZIP 可在这里导入，写入前请先备份。</p>
        <div class="etx-row">
            <a href="https://github.com/EdgeTX/edgetx-sdcard-sounds/releases" target="_blank" rel="noopener noreferrer"
                >官方语音包</a
            ><a
                v-if="!r.monochrome"
                href="https://github.com/EdgeTX/themes/releases/tag/latest"
                target="_blank"
                rel="noopener noreferrer"
                >官方主题合集</a
            >
        </div>
        <div class="etx-grid">
            <EdgeTxCommunitySounds v-if="kind === '语音包'" :query="query" />
            <div v-for="a in visible" :key="a.id" class="etx-panel etx-stack">
                <h3>{{ display(a) }} {{ a.sizes ? "" : "· " + a.id }}</h3>
                <span>{{ a.author }} · {{ a.version }} {{ a.bytes ? sizeLabel(a.bytes) : "" }}</span>
                <span v-if="a.sizes"
                    >{{ a.sizes.join(" · ") || "未指定分辨率" }}
                    {{ r.info?.themes.some((t) => t.folder === a.id) ? "· 已安装" : "" }}</span
                >
                <audio v-if="a.preview && kind === '语音包'" controls preload="none" :src="remote(a.preview)" />
                <img v-else-if="a.preview" :src="remote(a.preview)" :alt="a.name" loading="lazy" />
                <div class="etx-row">
                    <UButton v-if="a.path" @click="install(a)">下载安装</UButton>
                    <a v-if="a.path" :href="remote(a.path)">下载 ZIP</a>
                    <a :href="a.official" target="_blank" rel="noopener noreferrer">{{
                        a.sizes ? "官方合集" : "官方下载"
                    }}</a>
                    <a v-if="a.license" :href="remote(a.license)" target="_blank" rel="noopener noreferrer">许可</a>
                    <a v-if="a.source" :href="a.source" target="_blank" rel="noopener noreferrer">来源</a>
                </div>
            </div>
        </div>
    </div>
</template>
<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { useCatalog, remote, type Asset } from "@/composables/edgetx/useCatalog";
import { useRadio } from "@/stores/edgetx/device";
import { key, sizeLabel } from "@/js/edgetx/filesystem";
import EdgeTxCommunitySounds from "./EdgeTxCommunitySounds.vue";
import EdgeTxPick from "./EdgeTxPick.vue";
const r = useRadio(),
    kind = computed({
        get: () => r.category,
        set: (v: string) => {
            query.value = "";
            r.category = v;
        },
    }),
    query = ref("");
const { sounds, themes, reload, fetchAsset } = useCatalog();
const visible = computed(() =>
    (kind.value === "语音包" ? sounds : themes).value
        .filter((a) => key(a.id + display(a) + a.author).includes(key(query.value)))
        .sort((a, b) => Number(!!b.path) - Number(!!a.path)),
);
function refresh() {
    void r.run("正在加载在线资源…", reload, false);
}
onMounted(() => {
    if (!r.monochrome && r.scope === "THEMES") r.category = "主题";
    refresh();
});
const labels: Record<string, string> = {
    cz: "捷克语",
    da: "丹麦语",
    de: "德语",
    en_gb: "英式英语",
    en_us: "美式英语",
    es: "西班牙语",
    es_cl: "智利西班牙语",
    fr: "法语",
    hk: "粤语",
    it: "意大利语",
    jp: "日语",
    ko: "韩语",
    pl: "波兰语",
    pt: "葡萄牙语",
    ru: "俄语",
    se: "瑞典语",
    tw: "中文台湾",
    ua: "乌克兰语",
};
function display(a: Asset) {
    return a.sizes ? a.name : labels[a.id.split("-")[0]] || a.name;
}
function install(a: Asset) {
    void r.run(`下载并校验 ${a.name}`, async () => r.ingest(await fetchAsset(a)));
}
function pick(files: File[]) {
    void r.run("读取资源…", () => r.ingest(files));
}
</script>
