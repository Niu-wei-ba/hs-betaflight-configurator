/*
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
 */

import { createApp } from "vue";
import ui from "@nuxt/ui/vue-plugin";
import { getNuxtUiRouter } from "@/js/nuxt_ui_router";
import "@/css/theme.css";
import "@/css/opensans_webfontkit/fonts.css";
import EdgeTxRadio from "@/components/tabs/edgetx/EdgeTxRadio.vue";

const app = createApp(EdgeTxRadio);
app.use(getNuxtUiRouter()).use(ui).mount("#app");

if (window.parent !== window) {
    window.addEventListener("message", ({ source, origin, data }) => {
        if (source !== parent || origin !== location.origin || data?.type !== "edgetx-simulator-theme") return;
        document.documentElement.classList.toggle("dark", data.dark === true);
        if (typeof data.theme === "string") document.body.dataset.theme = data.theme;
    });
    const observer = new ResizeObserver(([entry]) => {
        parent.postMessage({ type: "edgetx-simulator-height", height: entry.contentRect.height }, location.origin);
    });
    observer.observe(document.body);
} else {
    document.documentElement.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches);
}
