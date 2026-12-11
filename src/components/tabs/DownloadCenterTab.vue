<template>
    <BaseTab tab-name="download_center">
        <div class="content_wrapper">
            <div class="tab_title">{{ $t("tabDownloadCenter") }}</div>
            <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                <UiBox
                    v-for="release in releases"
                    :key="release.version"
                    :title="`Betaflight Configurator ${release.version}`"
                    class="download-card"
                >
                    <p>{{ release.description }}</p>
                    <ul class="download-list">
                        <template v-for="group in release.platforms" :key="group.platform">
                            <li v-for="installer in group.installers" :key="installer.file">
                                <a
                                    :href="`${cdnBaseUrl}/${installer.file}`"
                                    :aria-label="`下载 ${platformNames[group.platform]}${installer.label ? ' ' + installer.label : ''} · ${release.version}`"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    class="download-link"
                                >
                                    <svg
                                        viewBox="0 0 24 24"
                                        aria-hidden="true"
                                        fill="none"
                                        stroke="currentColor"
                                        stroke-width="1.65"
                                        stroke-linecap="round"
                                        stroke-linejoin="round"
                                    >
                                        <path :d="platformIcons[group.platform]" />
                                    </svg>
                                    {{ platformNames[group.platform]
                                    }}{{ installer.label ? " " + installer.label : "" }}
                                </a>
                            </li>
                        </template>
                    </ul>
                </UiBox>
                <UiBox
                    v-for="tool in driverTools"
                    :key="tool.file"
                    :title="`${tool.name} · Windows`"
                    class="download-card"
                >
                    <p>{{ tool.description }}</p>
                    <a
                        :href="`${cdnBaseUrl}/${tool.file}`"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="download-link"
                    >
                        <UIcon name="i-lucide-download" class="size-4" aria-hidden="true" />
                        下载 {{ tool.name }}
                    </a>
                </UiBox>
            </div>
            <UiBox title="离线使用本站" class="offline-guide">
                <p>点击浏览器地址栏右侧的安装按钮（↓），在弹出的提示中选择“安装”，即可将本站安装到电脑。</p>
                <p>安装完成后，可从桌面、开始菜单或应用程序中直接打开地面站，无需先打开浏览器标签页。</p>
                <p>首次安装和更新需要网络；离线时可打开已安装的地面站界面，依赖在线资源的功能仍需要网络连接。</p>
            </UiBox>
        </div>
    </BaseTab>
</template>

<script setup lang="ts">
import BaseTab from "./BaseTab.vue";
import UiBox from "../elements/UiBox.vue";

const cdnBaseUrl = "https://download.hs-fpv.com/downloads";

const platformNames = {
    windows: "Windows",
    macos: "macOS",
    android: "Android",
    linux: "Linux",
};

type Platform = keyof typeof platformNames;
type Release = {
    version: string;
    description: string;
    platforms: {
        platform: Platform;
        installers: { label: string; file: string }[];
    }[];
};

const platformIcons: Record<Platform, string> = {
    windows: "M3.5 5.2 20.5 3v18l-17-2.2V5.2ZM10.5 4.3v15.4M3.5 12h17",
    macos: "M12 8.7c-1.2 0-2.2-1.2-4.1-1.2-2.7 0-4.4 2-4.4 4.8 0 3.8 2.7 8.2 5.2 8.2 1.3 0 2-1 3.3-1s2 1 3.3 1c2.2 0 3.8-2.7 4.7-5.3a4 4 0 0 1-.4-6.1 4.3 4.3 0 0 0-3.5-1.6c-1.9 0-3 1.2-4.1 1.2Zm0-2.1c.2-2 1.6-3.4 3.6-3.6-.2 1.9-1.6 3.4-3.6 3.6Z",
    android: "M4 16a8 8 0 0 1 16 0v2H4v-2ZM7.5 8.8 5.8 6m10.7 2.8L18.2 6M2 18h20M8.5 13.5h.1m6.8 0h.1",
    linux: "M6 17c-.4-2.5.6-4.9 2-6.4V8a4 4 0 1 1 8 0v2.6c1.4 1.5 2.4 3.9 2 6.4M6 17c-1.5 0-2.5.8-2.5 2 0 1.1 1.1 1.5 2.5 1.5 1.6 0 2.9-.4 4-1.3m4 0c1.1.9 2.4 1.3 4 1.3 1.4 0 2.5-.4 2.5-1.5 0-1.2-1-2-2.5-2M9 18.4c.8.7 1.8 1.1 3 1.1s2.2-.4 3-1.1M10.3 8h.1m3.2 0h.1M10.5 10.2 12 11l1.5-.8",
};

const releases: Release[] = [
    {
        version: "2026.12.2",
        description: "官方原版安装包",
        platforms: [
            {
                platform: "windows",
                installers: [{ label: "x64", file: "betaflight-2026.12.2-x64-setup.exe" }],
            },
            {
                platform: "macos",
                installers: [
                    { label: "Apple Silicon", file: "betaflight-2026.12.2-aarch64.dmg" },
                    { label: "Intel", file: "betaflight-2026.12.2-x64.dmg" },
                ],
            },
            {
                platform: "android",
                installers: [{ label: "APK", file: "betaflight-app-2026.12.2.apk" }],
            },
            {
                platform: "linux",
                installers: [
                    { label: "AppImage · x64", file: "betaflight-2026.12.2-amd64.AppImage" },
                    { label: "DEB · x64", file: "betaflight-2026.12.2-amd64.deb" },
                    { label: "RPM · x64", file: "betaflight-2026.12.2-1.x86_64.rpm" },
                ],
            },
        ],
    },
    {
        version: "2026.6",
        description: "Windows 和 macOS 为 2026.6.1 官方原版。Android 花生版内置网络代理，支持在线加载固件。",
        platforms: [
            {
                platform: "windows",
                installers: [{ label: "x64", file: "betaflight-2026.6.1-x64-setup.exe" }],
            },
            {
                platform: "macos",
                installers: [{ label: "Apple Silicon", file: "betaflight-2026.6.1-aarch64.dmg" }],
            },
            {
                platform: "android",
                installers: [
                    { label: "原版 APK（2026.6.2）", file: "betaflight-app-2026.6.2-original.apk" },
                    { label: "花生版 APK（2026.6.1）", file: "betaflight-configurator_2026.6.1_android.apk" },
                ],
            },
        ],
    },
];

const driverTools = [
    {
        name: "Zadig 2.9",
        description: "安装或替换 USB 驱动，适用于 Windows 无法识别 STM32 Bootloader（DFU）的情况。",
        file: "zadig-2.9.exe",
    },
    {
        name: "ImpulseRC Driver Fixer",
        description: "自动修复 Windows 上的飞控 USB 驱动，适用于飞控进入 DFU 模式后无法识别的情况。",
        file: "ImpulseRC_Driver_Fixer.exe",
    },
];
</script>

<style lang="less">
.download-card {
    min-height: 150px;
}

.download-list {
    display: grid;
    gap: 6px;
    padding: 0;
    margin: 0;
    list-style: none;
}

.download-link svg {
    width: 16px;
    height: 16px;
    flex-shrink: 0;
}

.download-link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-top: auto;
    color: var(--text);
    font-weight: 600;
    text-decoration: underline;
    text-underline-offset: 0.15em;
}

.offline-guide {
    margin-top: 16px;
}

.offline-guide p + p {
    margin-top: 12px;
}
</style>
