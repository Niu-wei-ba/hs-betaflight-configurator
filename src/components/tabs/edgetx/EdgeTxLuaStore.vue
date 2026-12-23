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
    <section ref="panel" class="etx-stack">
        <EdgeTxLuaDetail
            v-if="detail"
            :key="detail.id + tab + s.screen"
            :entry="detail"
            :tab="tab"
            @back="detail = undefined"
        />
        <template v-else>
            <div class="etx-row justify-between">
                <h3>Lua 商店</h3>
                <UButton
                    icon="i-lucide-refresh-cw"
                    variant="outline"
                    color="neutral"
                    :loading="s.loading"
                    @click="s.refresh(true)"
                    >刷新资源</UButton
                >
            </div>
            <div class="etx-row">
                <UInput
                    v-model="query"
                    class="min-w-40 flex-1"
                    icon="i-lucide-search"
                    placeholder="搜索脚本名称、功能或作者"
                    aria-label="搜索脚本"
                />
                <USelect v-model="category" :items="categories" class="w-36" aria-label="脚本分类" />
            </div>
            <div class="etx-row">
                <UButton
                    v-for="f in filters"
                    :key="f"
                    :variant="filter === f ? 'soft' : 'ghost'"
                    :color="filter === f ? 'primary' : 'neutral'"
                    :aria-pressed="filter === f"
                    @click="filter = f"
                    >{{ f }}</UButton
                >
                <span v-if="s.notice" class="ml-auto text-xs text-muted">{{ s.notice }}</span>
            </div>
            <UProgress
                v-if="s.loading || s.checking"
                size="xs"
                :model-value="null"
                :aria-label="s.loading ? '获取商店索引' : '检查安装状态'"
            />
            <p v-if="s.scanError" role="alert" class="text-error">{{ s.scanError }}，请检查授权后重新扫描。</p>
            <p v-if="!visible.length" class="etx-panel text-center">
                {{
                    !r.live && ["已安装", "可更新"].includes(filter)
                        ? "连接遥控器后查看脚本状态。"
                        : "没有符合条件的脚本"
                }}
            </p>
        </template>
        <template v-for="a of detail ? [detail] : visible" :key="a.id">
            <article class="etx-panel etx-stack">
                <div v-if="!detail" class="flex flex-wrap items-center gap-5">
                    <button
                        type="button"
                        class="flex min-h-44 w-full max-w-72 items-center justify-center rounded-lg bg-muted p-3"
                        :aria-label="a.name + '效果预览'"
                        @click="show(a, 1)"
                    >
                        <img
                            :class="{ 'w-full [image-rendering:pixelated]': preferred(a).endsWith('x64') }"
                            class="max-h-48 max-w-full rounded-md object-contain ring-1 ring-(--surface-400)"
                            :src="preview(a, preferred(a))"
                            :alt="a.name + ' ' + preferred(a) + ' 模拟预览'"
                        />
                    </button>
                    <div class="flex min-w-[min(100%,16rem)] flex-1 flex-col gap-3">
                        <div class="etx-row">
                            <UIcon
                                :name="a.id === 'hsfind' ? 'i-lucide-map-pin' : 'i-lucide-code'"
                                class="size-6 text-primary"
                            />
                            <button class="text-lg font-semibold hover:underline" @click="show(a, 0)">
                                {{ a.name }}
                            </button>
                            <UBadge v-if="a.official" variant="soft">花生出品</UBadge>
                            <UBadge color="neutral" variant="subtle">{{ a.category }}</UBadge>
                        </div>
                        <span class="text-sm text-muted"
                            >{{ a.alias }} · v{{ a.version }} · {{ a.author }} · {{ a.updated }} ·
                            {{ sizeLabel(bytes(a)) }}</span
                        >
                        <p>{{ a.description }}</p>
                        <div class="etx-row">
                            <UBadge v-for="v of variants(a)" :key="v.type" color="neutral" variant="soft">{{
                                types[v.type]
                            }}</UBadge>
                            <span class="text-xs text-muted">{{ a.previews.join(" · ") }}</span>
                        </div>
                    </div>
                </div>
                <div class="etx-row">
                    <UBadge :color="!s.screen ? 'neutral' : matched(a) ? 'success' : 'warning'" variant="subtle">{{
                        !s.screen ? "待确认屏幕" : matched(a) ? "适配 " + (r.model || s.screen) : "设备不兼容"
                    }}</UBadge>
                    <span v-if="!r.live" class="text-muted">未连接真机 · 可下载 ZIP</span>
                    <span v-else-if="matched(a)?.bundle && !allowed(a)">请授权 SD 卡根目录</span>
                    <span v-else-if="matched(a) && !allowed(a)"
                        >请授权 SD 卡根目录或 {{ matched(a)?.files[0].path.split("/")[0] }} 目录</span
                    >
                    <template v-else-if="status(a)">
                        <strong>{{ status(a)?.state }} {{ status(a)?.version }}</strong>
                        <UButton v-if="status(a)?.version" variant="link" @click="show(a, 3)">查看更新</UButton>
                    </template>
                </div>
                <div class="etx-row">
                    <template v-if="!detail">
                        <UButton color="neutral" variant="outline" @click="show(a, 0)">查看详情</UButton>
                        <UButton color="neutral" variant="outline" icon="i-lucide-book-open" @click="show(a, 2)"
                            >使用说明</UButton
                        >
                    </template>
                    <template v-if="a.id === 'wingman'">
                        <UButton
                            v-for="v in variants(a)"
                            :key="v.type"
                            variant="ghost"
                            color="neutral"
                            icon="i-lucide-download"
                            @click="s.download(a, v)"
                            >{{ v.type === "WIDGETS" ? "彩屏 ZIP" : "黑白屏 ZIP" }}</UButton
                        >
                    </template>
                    <UButton v-else variant="ghost" color="neutral" icon="i-lucide-download" @click="s.download(a)"
                        >下载 ZIP</UButton
                    >
                    <div class="ml-auto etx-row">
                        <UButton v-if="!r.live && r.canPick" icon="i-lucide-usb" @click="r.connect">连接遥控器</UButton>
                        <USelect
                            v-else-if="r.live && !s.screen"
                            placeholder="请确认屏幕"
                            :items="Object.keys(profiles)"
                            aria-label="确认安装屏幕"
                            @update:model-value="r.choose"
                        />
                        <template v-else-if="r.live && allowed(a)">
                            <UButton
                                v-if="
                                    status(a)?.state !== '未安装' &&
                                    status(a)?.files.some((f) => f.actual) &&
                                    !status(a)?.files.some((f) => f.conflict)
                                "
                                color="error"
                                variant="ghost"
                                @click="s.prepare(a, '卸载')"
                                >卸载</UButton
                            >
                            <UButton
                                icon="i-lucide-download"
                                :disabled="
                                    s.checking ||
                                    s.loading ||
                                    !status(a) ||
                                    (a.id === 'wingman' && status(a)?.state === '已安装')
                                "
                                @click="s.prepare(a, '安装')"
                                >{{
                                    a.id === "wingman" && status(a)?.state === "已安装"
                                        ? "已是当前版"
                                        : labels[status(a)?.state || ""] || "一键安装"
                                }}</UButton
                            >
                        </template>
                    </div>
                </div>
                <div class="etx-row border-t border-default pt-3">
                    <UIcon name="i-lucide-gamepad-2" class="size-5 text-muted" />
                    <span class="font-medium">模拟器</span>
                    <template v-if="targets(a).length">
                        <USelect
                            v-if="targets(a).length > 1"
                            v-model="target"
                            :items="targets(a)"
                            :aria-label="a.name + ' 模拟机型'"
                            class="w-36"
                        />
                        <span v-else>{{ targets(a)[0].label }}</span>
                        <span class="text-xs text-muted">{{ types[selected(a).scriptType] }} · 仅写入虚拟 SD 卡</span>
                        <UButton
                            class="ml-auto"
                            variant="soft"
                            icon="i-lucide-download"
                            :disabled="!!r.busy"
                            @click="s.installToSimulator(a, selected(a).value)"
                            >安装到模拟器</UButton
                        >
                    </template>
                    <span v-else class="text-sm text-muted">暂无适配的模拟机型</span>
                </div>
                <WingmanSettings v-if="a.id === 'wingman' && r.live && allowed(a)" :key="s.screen" />
                <details v-if="r.live && allowed(a)" class="border-t border-default pt-3">
                    <summary class="cursor-pointer font-medium">恢复脚本备份</summary>
                    <div class="mt-3 space-y-2">
                        <p>仅恢复该脚本和同名编译缓存。请核对原设备，恢复前会再次备份。</p>
                        <div v-for="b of backups(a)" :key="b.id" class="etx-row">
                            <span>{{ new Date(b.time).toLocaleString() }} · {{ b.name }}</span>
                            <UButton variant="outline" @click="s.prepare(a, '恢复', b)">恢复此版本</UButton>
                        </div>
                        <EdgeTxPick
                            label="选择脚本备份 ZIP"
                            accept=".zip"
                            @pick="(files) => s.prepare(a, '恢复', files[0])"
                        />
                    </div>
                </details>
            </article>
        </template>
        <EdgeTxLuaConfirm v-if="s.review" :task="s.review" />
    </section>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { useRadio } from "@/stores/edgetx/device";
import { useLuaStore } from "@/stores/edgetx/lua";
import { sizeLabel } from "@/js/edgetx/filesystem";
import { profiles } from "@/js/edgetx/profiles";
import { types, type ScriptEntry } from "@/js/edgetx/lua/catalog";
import { inScope, related, variantFor } from "@/js/edgetx/lua/installer";
import { simulatorVariant } from "@/js/edgetx/simulator/luaInstall";
import { preferredRadio, type RadioModel } from "@/js/edgetx/simulator/radio";
import { preview } from "@/js/edgetx/lua/resources";
import WingmanSettings from "./WingmanSettings.vue";
import EdgeTxLuaDetail from "./EdgeTxLuaDetail.vue";
import EdgeTxLuaConfirm from "./EdgeTxLuaConfirm.vue";
import EdgeTxPick from "./EdgeTxPick.vue";
const r = useRadio(),
    s = useLuaStore();
const target = ref<RadioModel>(preferredRadio());
const radios = [
    { value: "tx16s", label: "TX16S 彩屏" },
    { value: "gx12", label: "GX12 黑白屏" },
] as const;
const options = computed(
    () =>
        new Map(
            s.entries.map((entry) => [
                entry.id,
                radios.flatMap((radio) => {
                    const variant = simulatorVariant(entry, radio.value);
                    return variant ? [{ ...radio, scriptType: variant.type }] : [];
                }),
            ]),
        ),
);
const targets = (entry: ScriptEntry) => options.value.get(entry.id) ?? [];
function selected(entry: ScriptEntry) {
    const supported = targets(entry);
    return supported.find(({ value }) => value === target.value) ?? supported[0];
}
const filters = ["全部脚本", "已安装", "可更新", "花生出品"];
const query = ref(""),
    category = ref("全部分类"),
    filter = ref(filters[0]),
    panel = ref<HTMLElement>();
const detail = shallowRef<ScriptEntry>(),
    tab = ref(0);
const labels: Record<string, string> = {
    已安装: "重新安装",
    可更新: "立即更新",
    文件缺失: "修复安装",
    本地已修改: "查看差异",
    同名冲突: "核对冲突",
};
const categories = computed(() => ["全部分类", ...new Set(s.entries.map((a) => a.category))]);
const status = (a: ScriptEntry) => s.statuses.get(a.id);
const matched = (a: ScriptEntry) => variantFor(a, s.screen);
const preferred = (a: ScriptEntry) =>
    matched(a) ? s.screen : a.previews.includes("480x320") ? "480x320" : a.previews[0];
const variants = (a: ScriptEntry) => (matched(a) ? [matched(a)!] : a.variants);
const bytes = (a: ScriptEntry) =>
    variants(a)
        .flatMap((v) => v.files)
        .reduce((sum, f) => sum + f.bytes, 0);
const allowed = (a: ScriptEntry) => !!matched(a) && inScope(r.disk, matched(a)!);
const backups = (a: ScriptEntry) => r.backups.filter((b) => b.scope === r.scope && related(b, matched(a)!));
const visible = computed(() =>
    s.entries.filter((a) => {
        const state = status(a)?.state;
        return (
            [a.name, a.author, a.description, a.category, a.alias]
                .join(" ")
                .toLowerCase()
                .includes(query.value.trim().toLowerCase()) &&
            (category.value === "全部分类" || category.value === a.category) &&
            (filter.value === "全部脚本" ||
                (filter.value === "花生出品" && a.official) ||
                (filter.value === "已安装" && !!state && !["未安装", "同名冲突"].includes(state)) ||
                filter.value === state)
        );
    }),
);
function show(a: ScriptEntry, i: number) {
    tab.value = i;
    detail.value = a;
    panel.value?.parentElement?.scrollTo(0, 0);
}
watch(
    () => s.tutorial,
    (a) => {
        if (a) {
            show(a, 2);
            s.tutorial = undefined;
        }
    },
);
watch(
    () => s.entries,
    (entries) => {
        if (detail.value) detail.value = entries.find((a) => a.id === detail.value?.id);
        if (!categories.value.includes(category.value)) category.value = "全部分类";
    },
);
onMounted(() => s.refresh());
onUnmounted(s.leave);
</script>
