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
        <section v-if="!r.info" class="etx-welcome">
            <div>
                <small
                    ><UIcon name="i-lucide-audio-lines" class="etx-wave-icon" aria-hidden="true" />EDGETX &nbsp; /
                    &nbsp; SD CARD</small
                >
                <h2>让遥控器用你的声音开机</h2>
                <p>
                    连接 USB 数据线，在遥控器上选择「USB 存储」，再选择 SD 卡目录。<br />也可使用读卡器或电脑上的备份。
                </p>
                <div class="etx-row">
                    <UButton v-if="r.canPick" size="lg" icon="i-lucide-folder-open" @click="r.connect"
                        >连接遥控器</UButton
                    >
                    <EdgeTxPick label="打开备份 ZIP" accept=".zip" @pick="r.importCard" />
                    <EdgeTxPick label="导入只读目录" folder @pick="r.importCard" />
                </div>
                <p v-if="!r.canPick">此浏览器可编辑、导出。直接写卡请使用桌面 Chrome 或 Edge。</p>
                <p class="etx-note">文件留在本机 · 无需登录 · 无需连接飞控</p>
            </div>
            <svg class="etx-waves" viewBox="0 0 600 320" preserveAspectRatio="none" aria-hidden="true">
                <path
                    v-for="i in 18"
                    :key="i"
                    :d="`M0 ${140 + 6 * i} C130 ${130 + 9 * i} 115 ${253 - 8 * i} 203 ${151 + 6 * i} S410 ${321 - 9 * i} 500 ${175 - i} S570 ${78 + 3 * i} 610 ${91 + 2 * i}`"
                    :opacity="0.8 - i * 0.034"
                />
            </svg>
            <img class="etx-radio" src="../../../images/edgetx-radio.png" alt="" width="1402" height="1122" />
        </section>
        <template v-else>
            <div class="etx-row">
                <strong>{{
                    r.info.known ? "已识别 EdgeTX 目录" : r.scope ? "仅授权 " + r.scope : "未确认 EdgeTX 目录"
                }}</strong>
                <span>SD 资源 {{ r.info.version || "未知" }} · 不代表固件版本</span>
                <span
                    >{{ r.info.languages.length }} 个语言目录
                    <template v-if="!r.monochrome"
                        >· {{ r.info.themes.length }} 套主题 · {{ models }} 张模型图</template
                    ></span
                >
            </div>
            <div class="etx-grid">
                <div class="etx-panel">
                    <h3>开机语音</h3>
                    <EdgeTxPreview v-if="hello" :path="hello" />
                    <p v-else>未选择语言或未找到 hello.wav</p>
                </div>
                <div v-if="!r.monochrome" class="etx-panel">
                    <h3>开机画面</h3>
                    <EdgeTxPreview v-if="splash" :path="splash" />
                    <p v-else>未发现自定义开机图</p>
                </div>
            </div>
            <details v-if="r.info.warnings.length">
                <summary>发现 {{ r.info.warnings.length }} 项资源提示</summary>
                <p v-for="w in r.info.warnings" :key="w">{{ w }}</p>
            </details>
            <p v-if="r.backups[0]">
                最近一次本地备份 · {{ new Date(r.backups[0].time).toLocaleString() }} · {{ r.backups[0].name }}
            </p>
        </template>
        <h3>快捷操作</h3>
        <div class="etx-actions">
            <button @click="r.current = simulatorSection">
                <UIcon name="i-lucide-gamepad-2" /><strong>遥控器模拟器</strong>
                <span>无需连接真机，直接体验 EdgeTX</span>
            </button>
            <button
                v-for="(item, i) in shortcuts"
                v-show="!r.monochrome || i === 0 || i >= 4"
                :key="item[0]"
                :disabled="
                    (!r.can(item[2]) && i < 4) || (!!r.screen && !r.isColor && i > 0 && i < 4) || (i === 6 && !r.info)
                "
                @click="go(i)"
            >
                <UIcon :name="'i-lucide-' + item[1]" /><strong>{{ item[0] }}</strong
                ><span>{{ item[3] }}</span>
            </button>
        </div>
    </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { useRadio, simulatorSection } from "@/stores/edgetx/device";
import { key } from "@/js/edgetx/filesystem";
import EdgeTxPick from "./EdgeTxPick.vue";
import EdgeTxPreview from "./EdgeTxPreview.vue";
const r = useRadio();
const hello = computed(
    () => r.info?.audio.find((e) => key(e.path) === key(`SOUNDS/${r.language}/SYSTEM/hello.wav`))?.path,
);
const splash = computed(() => r.info?.images.find((e) => key(e.path) === "images/splash.png")?.path);
const models = computed(() => r.info?.images.filter((e) => /^images\/(?!splash\.|shutdown\.)/i.test(e.path)).length);
const shortcuts = [
    ["修改开机语音", "audio-lines", "SOUNDS", "导入音频或录制自己的声音"],
    ["更换桌面壁纸", "panels-top-left", "THEMES", "裁剪并预览屏幕遮挡"],
    ["修改开机画面", "power", "IMAGES", "按屏幕尺寸生成 PNG"],
    ["更换模型图片", "image", "IMAGES", "制作透明模型缩略图"],
    ["安装中文语音包", "languages", "", "浏览官方语音与主题"],
    ["安装 Lua 脚本", "store", "", "在 Lua 商店安装花生寻机"],
    ["备份遥控器", "archive", "", "导出授权目录的完整 ZIP"],
];
function go(i: number) {
    if (i === 0) {
        r.sound = hello.value || "";
        r.current = 1;
    } else if (i < 4) {
        r.imageKind = ["", "壁纸", "开机画面", "模型图片"][i];
        r.image = "";
        r.current = 2;
    } else if (i === 4) {
        r.category = "语音包";
        r.current = 5;
    } else if (i === 5) r.current = 4;
    else r.archive([r.scope]);
}
</script>
