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
    <iframe
        ref="frame"
        title="EdgeTX 遥控器模拟器"
        :src="src"
        allow="cross-origin-isolated; serial; geolocation"
        class="block w-full border-0"
        :height="height"
        @load="sendTheme"
    ></iframe>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { useLuaStore } from "@/stores/edgetx/lua";

const emit = defineEmits<{ saving: [value: boolean] }>();
const frame = ref<HTMLIFrameElement>();
const height = ref(720);
const params = new URLSearchParams(location.search);
const store = useLuaStore();
const launch = store.launch;
store.launch = undefined;
const url = new URL("./edgetx-simulator.html", location.href);
const requested = launch?.model ?? params.get("radio");
if (requested === "gx12" || requested === "tx16s") url.searchParams.set("radio", requested);
if (import.meta.env.DEV && params.get("gxprobe") === "local" && requested !== "tx16s") {
    url.searchParams.set("radio", "gx12");
    url.searchParams.set("gxprobe", "local");
}
if (launch) url.searchParams.set("installed", launch.id);
if (params.get("lua-shop") === "1") url.searchParams.set("lua-shop", "1");
const src = url.href;

function receive(event: MessageEvent) {
    if (event.origin !== window.location.origin || event.source !== frame.value?.contentWindow) return;
    const data = event.data;
    if (data?.type === "edgetx-simulator-saving") {
        emit("saving", data.saving === true);
        return;
    }
    if (data?.type !== "edgetx-simulator-height" || !Number.isFinite(data.height)) return;
    height.value = Math.min(4096, Math.max(240, Math.ceil(data.height)));
}

function sendTheme() {
    frame.value?.contentWindow?.postMessage(
        {
            type: "edgetx-simulator-theme",
            dark: document.documentElement.classList.contains("dark"),
            theme: document.body.dataset.theme ?? "yellow",
        },
        window.location.origin,
    );
}

const observer = new MutationObserver(sendTheme);
onMounted(() => {
    window.addEventListener("message", receive);
    observer.observe(document.documentElement, { attributeFilter: ["class"] });
    observer.observe(document.body, { attributeFilter: ["data-theme"] });
});
onUnmounted(() => {
    window.removeEventListener("message", receive);
    observer.disconnect();
    emit("saving", false);
});
</script>
