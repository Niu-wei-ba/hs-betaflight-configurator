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
    <BaseTab v-if="isPwaContext()" tab-name="edgetx">
        <div class="etx etx-layout">
            <Teleport to="#main-wrapper">
                <Transition name="etx-toast">
                    <div v-if="notice" :key="notice.id" class="etx-toast" :role="notice.error ? 'alert' : 'status'">
                        <UAlert
                            variant="subtle"
                            :color="notice.error ? 'error' : 'info'"
                            :icon="notice.error ? 'i-lucide-circle-alert' : 'i-lucide-info'"
                            :title="notice.error ? '操作提醒' : 'EdgeTX 遥控器'"
                            :description="notice.text"
                            :ui="{ description: 'text-sm text-highlighted' }"
                            close
                            @update:open="notice = null"
                        />
                    </div>
                </Transition>
            </Teleport>
            <div class="content_wrapper etx-scroll">
                <div class="etx-row">
                    <div class="tab_title">EdgeTX 遥控器个性化中心</div>
                    <UButton color="neutral" variant="ghost" icon="i-lucide-book-open" @click="help = !help"
                        >使用教程</UButton
                    >
                </div>
                <UModal v-model:open="help" title="使用教程"
                    ><template #body>
                        <p>
                            1. 用数据线连接遥控器并选择「USB 存储」，不要选摇杆或串口。选择含 SOUNDS、THEMES、IMAGES
                            等目录的磁盘，浏览器限制时单独授权资源目录。
                        </p>
                        <p>
                            2. 核对 SD
                            资源版本，选择型号或屏幕、语音语言和主题。语言和主题只指定编辑目标，不会更改遥控器设置。
                        </p>
                        <p>
                            3.
                            编辑或安装资源，核对清单，点击「选择备份位置并应用」。等待回读完成后安全弹出磁盘，再重启或在遥控器中选择新主题及语音语言。
                        </p>
                        <p>
                            4.
                            使用前建议先导出完整备份。没有写权限时导出新增和替换文件，再按目录复制。删除操作需手动完成。
                        </p>
                        <p>
                            5. 在 Lua
                            商店核对屏幕，点击「一键安装」并选电脑上的备份目录。写入后按脚本说明在模型上启用。卸载前先解除绑定。
                        </p>
                        <p>
                            6. 语音绑定需要授权 SD
                            卡根目录。选择全局或具体模型，为每个档位选音轨。默认操作后播报，勾选启动播报可在开机或加载模型时播放。新音轨可在语音管理中导入或录制。
                        </p>
                    </template></UModal
                >
                <fieldset :disabled="!!r.busy" class="etx-stack">
                    <div class="etx-toolbar">
                        <div class="etx-row">
                            <UIcon name="i-lucide-hard-drive" /><strong>{{ r.info ? r.disk.name : "未连接" }}</strong>
                            <span v-if="r.live">已授权读取 · 写入前确认</span
                            ><span v-if="r.info?.version">SD {{ r.info.version }}</span>
                            <UButton
                                v-if="r.canPick && (r.info || r.current !== 0)"
                                size="sm"
                                variant="outline"
                                @click="r.connect"
                                >{{ r.live ? "更换目录" : "选择 SD 卡" }}</UButton
                            >
                            <UButton
                                v-if="r.info"
                                size="sm"
                                color="neutral"
                                variant="outline"
                                @click="r.run('重新扫描…', r.refresh)"
                                >重新扫描</UButton
                            >
                            <UButton v-if="r.info" size="sm" color="neutral" variant="ghost" @click="disconnect"
                                >断开</UButton
                            >
                            <span v-if="r.info && !r.manual" class="text-sm text-muted">
                                {{
                                    r.info.conflict
                                        ? "屏幕信息冲突，请手动选择"
                                        : r.model
                                          ? "已自动识别型号"
                                          : r.screen
                                            ? "已匹配屏幕，请确认型号"
                                            : "未识别型号，请手动选择"
                                }}
                            </span>
                        </div>
                        <div class="etx-row">
                            <label
                                >屏幕
                                <USelect
                                    aria-label="屏幕"
                                    placeholder="请选择型号或尺寸"
                                    class="w-52 max-w-full"
                                    :model-value="r.model || r.screen || undefined"
                                    :items="screenOptions"
                                    @update:model-value="choose"
                                />
                            </label>
                            <label v-if="r.can('SOUNDS')"
                                >语音
                                <USelect
                                    aria-label="语音"
                                    placeholder="选择语言"
                                    class="w-32 max-w-full"
                                    :model-value="r.language || undefined"
                                    :items="
                                        languages.map((value) => ({
                                            value,
                                            label: value === 'cn' ? '中文 · cn' : value === 'en' ? '英文 · en' : value,
                                        }))
                                    "
                                    @update:model-value="
                                        (v: string | undefined) => {
                                            r.language = v ?? '';
                                            r.sound = '';
                                        }
                                    "
                                />
                            </label>
                            <label v-if="r.can('THEMES') && (!r.screen || r.isColor)"
                                >主题
                                <USelect
                                    aria-label="主题"
                                    placeholder="选择主题"
                                    class="w-40 max-w-full"
                                    :model-value="r.theme || undefined"
                                    :items="themes"
                                    @update:model-value="
                                        (v: string | undefined) => {
                                            r.theme = v ?? '';
                                            r.image = '';
                                        }
                                    "
                                />
                            </label>
                        </div>
                    </div>
                    <div class="etx-work">
                        <nav aria-label="EdgeTX">
                            <button
                                v-for="i in sectionOrder"
                                v-show="!r.monochrome || ![2, 3].includes(i)"
                                :key="i"
                                :class="{ active: r.current === i }"
                                :aria-current="r.current === i ? 'page' : undefined"
                                :disabled="disabled(i)"
                                @click="r.current = i"
                            >
                                <UIcon :name="icons[i]" />{{ sections[i] }}
                            </button>
                        </nav>
                        <div :key="r.current" class="etx-body">
                            <EdgeTxOverview v-if="r.current === 0" />
                            <EdgeTxAudioEditor v-else-if="r.current === 1" />
                            <EdgeTxVoiceBindings v-else-if="r.current === 8" />
                            <p v-else-if="[2, 3].includes(r.current) && !r.isColor" class="etx-panel">
                                请先在上方选择彩屏遥控器型号或屏幕尺寸。黑白屏支持语音和文件管理。
                            </p>
                            <EdgeTxImageEditor v-else-if="r.current === 2" />
                            <EdgeTxThemes v-else-if="r.current === 3" />
                            <EdgeTxLuaStore v-else-if="r.current === 4" />
                            <EdgeTxResources v-else-if="r.current === 5" />
                            <EdgeTxFiles v-else-if="r.current === 6" />
                            <EdgeTxBackups v-else />
                        </div>
                    </div>
                </fieldset>
            </div>
            <div class="etx-footer">
                <EdgeTxProgress v-if="!r.review && !r.packages.size" />
                <div class="etx-row">
                    <strong>待修改 {{ r.changes.length }} 项</strong
                    ><span>写入 {{ sizeLabel(bytes) }} · 备份 {{ sizeLabel(original) }}</span>
                    <UButton color="neutral" variant="ghost" :disabled="!!r.busy || !r.modified" @click="clear"
                        >清空</UButton
                    >
                    <UButton
                        color="neutral"
                        variant="outline"
                        :disabled="!!r.busy || !hasExports"
                        @click="r.run('打包…', () => exportZip('EdgeTX-changes.zip', () => r.checkedChanges()))"
                        >导出 ZIP</UButton
                    >
                    <UButton :disabled="!!r.busy || !r.modified" @click="r.review = true">查看并应用</UButton>
                </div>
            </div>
            <UModal
                :open="!!r.conflict"
                title="音频文件已更改"
                description="当前音频与这次写入的版本不同。请试听后选择要保留的版本。"
                @update:open="
                    (open: boolean) => {
                        if (!open) r.conflict = undefined;
                    }
                "
            >
                <template #body>
                    <div v-if="r.conflict" class="grid gap-4">
                        <code class="break-all text-sm">{{ r.conflict.path }}</code>
                        <div v-for="(url, i) in previews" :key="url" class="grid gap-2">
                            <strong>{{
                                i ? "备份音频 · " + new Date(r.conflict.time).toLocaleString() : "当前 SD 卡音频"
                            }}</strong>
                            <audio
                                class="w-full"
                                controls
                                preload="metadata"
                                :src="url"
                                :aria-label="i ? '试听备份音频' : '试听当前音频'"
                                @play="pauseOther($event)"
                            />
                        </div>
                        <p class="text-sm text-muted">
                            选择备份音频后会打开修改清单。应用时需选择电脑上的备份位置，保存并校验当前文件后才会写入 SD
                            卡。
                        </p>
                    </div>
                </template>
                <template #footer>
                    <div class="flex w-full flex-wrap justify-end gap-2">
                        <UButton color="neutral" variant="outline" @click="r.conflict = undefined"
                            >保留当前音频</UButton
                        >
                        <UButton @click="r.useBackupAudio">使用备份音频并核对</UButton>
                    </div>
                </template>
            </UModal>
            <UModal v-model:open="r.review" title="核对修改清单" :dismissible="!r.busy" :close="!r.busy">
                <template #body>
                    <div class="etx etx-stack">
                        <strong
                            >{{ r.disk.name }} · {{ r.changes.length }} 项 · 写入 {{ sizeLabel(bytes) }} · 备份
                            {{ sizeLabel(original) }}</strong
                        >
                        <UAlert
                            v-if="r.live && !r.busy"
                            color="warning"
                            icon="i-lucide-hard-drive"
                            title="写入前，请选择电脑上的备份文件夹"
                            description="请勿选遥控器 SD 卡。备份 ZIP 保存并校验成功后才会写入。取消选择不会写卡。"
                        />
                        <p v-if="!r.live">当前为导出模式。仅导出新增、替换文件，删除请在电脑上手动处理。</p>
                        <p v-if="!r.info?.known && r.live" class="etx-error">
                            未确认完整 EdgeTX 目录，请核实目标磁盘。
                        </p>
                        <div class="etx-list">
                            <div v-for="c in r.changes" :key="c.path" class="etx-row">
                                <strong>{{ c.after === null ? "删除" : c.before === null ? "新增" : "覆盖" }}</strong
                                ><code>{{ c.path }}</code>
                                <span v-if="c.voice"
                                    >语音绑定 · {{ c.voice.title }} ·
                                    {{ [...c.voice.bindings.values()].join("、") }}</span
                                >
                                <span>{{ c.data && c.data !== "dir" ? sizeLabel(c.data.size) : "" }}</span>
                                <UButton
                                    v-if="
                                        c.after !== null &&
                                        c.before !== null &&
                                        !hasRemoval &&
                                        !lockedVoicePath(c, r.changes)
                                    "
                                    size="xs"
                                    variant="ghost"
                                    color="neutral"
                                    :disabled="!!r.busy"
                                    @click="skip(c)"
                                    >跳过</UButton
                                >
                                <UButton
                                    v-if="
                                        c.data &&
                                        c.data !== 'dir' &&
                                        c.before !== null &&
                                        !hasRemoval &&
                                        !lockedVoicePath(c, r.changes) &&
                                        !isAudioPath(c.path)
                                    "
                                    size="xs"
                                    variant="ghost"
                                    color="neutral"
                                    :disabled="!!r.busy"
                                    @click="rename(c)"
                                    >另存</UButton
                                >
                            </div>
                        </div>
                        <label v-if="protectedPaths.length" class="etx-error"
                            ><UCheckbox v-model="ack" :disabled="!!r.busy" />
                            已核对以下重要路径并确认操作，建议先导出完整备份。{{ protectedPaths.join("、") }}</label
                        >
                        <EdgeTxProgress />
                        <div class="etx-row">
                            <UButton :disabled="!!r.busy" color="neutral" variant="outline" @click="r.review = false"
                                >返回</UButton
                            >
                            <UButton
                                v-if="r.live"
                                :disabled="!!r.busy || !r.modified || (!!protectedPaths.length && !ack)"
                                @click="r.run('请选择电脑上的备份文件夹…', r.commit)"
                                >选择备份位置并应用</UButton
                            >
                            <UButton
                                v-else
                                :disabled="!!r.busy || !hasExports"
                                @click="r.run('打包…', () => exportZip('EdgeTX-changes.zip', () => r.checkedChanges()))"
                                >导出 ZIP</UButton
                            >
                        </div>
                    </div>
                </template>
            </UModal>
            <UModal
                :open="!!r.packages.size"
                title="选择安装内容"
                :dismissible="!r.busy"
                :close="!r.busy"
                @update:open="
                    (v: boolean) => {
                        if (!v) r.packages = new Map();
                    }
                "
            >
                <template #body
                    ><div class="etx etx-stack">
                        <p>
                            只安装选中的资源。请核对版本，安装后在遥控器上启用。主题需要先选择彩屏，未知 SD
                            版本可使用文件管理手动复制。
                        </p>
                        <div class="etx-list">
                            <label v-for="[name, files] in r.packages" :key="name" class="etx-row">
                                <UCheckbox
                                    :model-value="selected.includes(name)"
                                    @update:model-value="
                                        (on: boolean | 'indeterminate') =>
                                            (selected = on ? [...selected, name] : selected.filter((v) => v !== name))
                                    "
                                    :disabled="!!r.busy || !r.allowed(name)"
                                />{{ name }} · {{ files.length }} 个文件
                                <span v-if="files.some((f) => r.entries.some((e) => key(e.path) === key(f.path)))"
                                    >有同名文件</span
                                >
                            </label>
                        </div>
                        <EdgeTxProgress />
                        <div class="etx-row">
                            <UButton
                                variant="outline"
                                :disabled="!!r.busy"
                                @click="selected = [...r.packages.keys()].filter(r.allowed)"
                                >全选可用</UButton
                            >
                            <UButton
                                :disabled="!!r.busy || !selected.length"
                                @click="r.run('比对资源…', () => r.install(selected))"
                                >生成修改清单</UButton
                            >
                        </div>
                    </div></template
                >
            </UModal>
        </div>
    </BaseTab>
</template>
<script setup lang="ts">
import { computed, ref, watch, onUnmounted, onMounted, defineAsyncComponent } from "vue";
import EdgeTxProgress from "./edgetx/EdgeTxProgress.vue";
import BaseTab from "./BaseTab.vue";
import EdgeTxLuaStore from "./edgetx/EdgeTxLuaStore.vue";
import EdgeTxOverview from "./edgetx/EdgeTxOverview.vue";
import { isPwaContext } from "@/js/utils/checkCompatibility";
import { registerUnsavedChangesForComponent } from "@/js/edgetx/leave";
import { useRadio, sections } from "@/stores/edgetx/device";
import { profiles, color } from "@/js/edgetx/profiles";
import { sensitive, lockedVoicePath, type Change } from "@/js/edgetx/changes";
import { sizeLabel, key, leaf, parent, isAudioPath, namePart, join } from "@/js/edgetx/filesystem";
import { exportZip } from "@/js/edgetx/archive";
const EdgeTxVoiceBindings = defineAsyncComponent(() => import("./edgetx/EdgeTxVoiceBindings.vue"));
const EdgeTxAudioEditor = defineAsyncComponent(() => import("./edgetx/EdgeTxAudioEditor.vue"));
const EdgeTxImageEditor = defineAsyncComponent(() => import("./edgetx/EdgeTxImageEditor.vue"));
const EdgeTxThemes = defineAsyncComponent(() => import("./edgetx/EdgeTxThemes.vue"));
const EdgeTxResources = defineAsyncComponent(() => import("./edgetx/EdgeTxResources.vue"));
const EdgeTxFiles = defineAsyncComponent(() => import("./edgetx/EdgeTxFiles.vue"));
const EdgeTxBackups = defineAsyncComponent(() => import("./edgetx/EdgeTxBackups.vue"));
const r = useRadio(),
    help = ref(false),
    ack = ref(false),
    selected = ref<string[]>([]);
const previews = ref<string[]>([]);
watch(
    () => r.conflict,
    (conflict, _, cleanup) => {
        if (!conflict) return;
        const urls = [conflict.current, conflict.original].map((file) => URL.createObjectURL(file));
        previews.value = urls;
        cleanup(() => urls.forEach((url) => URL.revokeObjectURL(url)));
    },
    { immediate: true },
);
function pauseOther(event: Event) {
    const player = event.currentTarget as HTMLAudioElement;
    player.parentElement?.parentElement?.querySelectorAll("audio").forEach((other) => {
        if (other !== player) other.pause();
    });
}
const notice = ref<{ id: number; error: boolean; text: string } | null>(null);
let noticeId = 0;
watch([() => r.error, () => r.message, () => r.busy], ([error, message, busy]) => {
    if (busy || (!error && !message)) return;
    notice.value = { id: ++noticeId, error: !!error, text: error || message };
    r.error = "";
    r.message = "";
});
watch(notice, (value, _, cleanup) => {
    if (!value) return;
    const timer = window.setTimeout(() => {
        notice.value = null;
    }, 30000);
    cleanup(() => window.clearTimeout(timer));
});
const icons = [
    "i-lucide-layout-dashboard",
    "i-lucide-audio-lines",
    "i-lucide-image",
    "i-lucide-palette",
    "i-lucide-store",
    "i-lucide-cloud-download",
    "i-lucide-folder-open",
    "i-lucide-history",
    "i-lucide-toggle-right",
];
const sectionOrder = [0, 1, 8, 2, 3, 4, 5, 6, 7];
const screenOptions = Object.entries(profiles).map(([value, radios]) => [
    { value, label: `${value} · ${color(value) ? "彩屏" : "黑白屏"}` },
    ...radios.map((name) => ({ value: name, label: `${name} · ${value}` })),
]);
const languages = computed(() => [...new Set([...(r.info?.languages ?? []), "cn", "en"])]);
const themes = computed(() => [...new Set([...(r.info?.themes.map((t) => t.folder) ?? []), "EdgeTX"])]);
const hasExports = computed(() => r.changes.some((c) => c.data !== null));
const bytes = computed(() => r.changes.reduce((s, c) => s + (c.data && c.data !== "dir" ? c.data.size : 0), 0));
const original = computed(() => r.changes.reduce((s, c) => s + c.bytes, 0));
const protectedPaths = computed(() => r.changes.filter((c) => sensitive(c.path)).map((c) => c.path));
const hasRemoval = computed(() => r.changes.some((c) => c.after === null));
function disabled(i: number) {
    return (
        (i === 1 && !r.can("SOUNDS")) ||
        (i === 2 && !r.can("IMAGES") && !r.can("THEMES")) ||
        (i === 3 && !r.can("THEMES")) ||
        ([2, 3].includes(i) && !!r.screen && !r.isColor)
    );
}
function choose(value: string | null) {
    r.choose(value ?? "");
    if (disabled(r.current)) r.current = 0;
}
function clear() {
    if (confirm("清空全部待修改项？")) r.changes = [];
}
function disconnect() {
    if (!(r.modified || r.hasDrafts) || confirm("放弃待修改项和草稿并断开？")) r.reset();
}
function skip(c: Change) {
    r.changes = r.changes.filter((x) => x !== c);
}
function rename(c: Change) {
    const name = prompt("另存文件名", leaf(c.path));
    if (name)
        void r.run("检查新文件名…", async () => {
            const next = join(parent(c.path), namePart(name));
            if ((await r.disk.read(next)) !== null) throw Error("文件已存在");
            await r.stage([{ path: next, data: c.data }]);
            skip(c);
        });
}
watch(
    () => r.packages,
    (g) => {
        selected.value = g.size === 1 ? [...g.keys()].filter(r.allowed) : [];
    },
);
watch([() => r.changes, () => r.review], () => {
    ack.value = false;
});
registerUnsavedChangesForComponent(
    () => !!r.busy,
    () => r.modified || r.hasDrafts,
);
function unload(event: BeforeUnloadEvent) {
    if (r.modified || r.hasDrafts || r.busy) {
        event.preventDefault();
        event.returnValue = true;
    }
}
onMounted(() => {
    window.addEventListener("beforeunload", unload);
    void r.loadBackups().catch(() => {
        r.error = "本地备份不可用，仅建议导出。";
    });
});
onUnmounted(() => {
    window.removeEventListener("beforeunload", unload);
    r.reset();
});
</script>
