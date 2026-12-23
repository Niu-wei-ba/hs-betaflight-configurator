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

import { onScopeDispose, ref, shallowRef } from "vue";
import type { AircraftFix } from "@/js/edgetx/simulator/aircraft";

interface LocationWatch {
    api: Geolocation;
    id?: number;
    timestamp?: number;
    recovery?: ReturnType<typeof setTimeout>;
}

function readFix({ latitude, longitude, accuracy, altitude, heading, speed }: GeolocationCoordinates) {
    if (
        !Number.isFinite(latitude) ||
        Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) ||
        Math.abs(longitude) > 180 ||
        !Number.isFinite(accuracy) ||
        accuracy < 0
    )
        return;
    return {
        latitude,
        longitude,
        accuracy,
        altitude: Number.isFinite(altitude) ? altitude : null,
        speed: speed !== null && Number.isFinite(speed) && speed >= 0 ? speed : null,
        heading: heading !== null && heading >= 0 && heading < 360 ? heading : null,
    };
}

export function useAircraftLocation() {
    const fix = shallowRef<AircraftFix & { accuracy: number }>();
    const state = ref<"off" | "pending" | "ready" | "error">("off");
    const message = ref("浏览器定位已关闭");
    let active: LocationWatch | undefined;
    let disposed = false;

    function finish(error?: string) {
        const watch = active;
        active = undefined;
        clearTimeout(watch?.recovery);
        fix.value = undefined;
        state.value = error ? "error" : "off";
        message.value = error || "浏览器定位已关闭";
        if (watch?.id !== undefined) watch.api.clearWatch(watch.id);
    }

    function start() {
        if (active || disposed) return;
        if (globalThis.isSecureContext === false) return finish("请通过 HTTPS 或本机地址打开页面后再定位。");
        const denied = "定位权限未开启，请允许浏览器和当前网站访问位置后重试。";
        try {
            const api = globalThis.navigator?.geolocation;
            if (!api?.watchPosition) return finish("当前浏览器不支持定位。");
            const watch: LocationWatch = { api };
            active = watch;
            state.value = "pending";
            message.value = "正在获取浏览器位置…";
            const id = api.watchPosition(
                ({ coords, timestamp }) => {
                    if (active !== watch || (watch.timestamp !== undefined && timestamp < watch.timestamp)) return;
                    const position = readFix(coords);
                    if (!position) return finish("浏览器返回的位置无效，请重新定位。");
                    clearTimeout(watch.recovery);
                    watch.recovery = undefined;
                    watch.timestamp = timestamp;
                    fix.value = position;
                    state.value = "ready";
                    message.value = "已获取浏览器位置";
                },
                ({ code }) => {
                    if (active !== watch) return;
                    if (code === 1) return finish(denied);
                    if (code === 3) return finish("定位超时，请重试。");
                    const unavailable = "无法获取位置，请检查系统定位服务后重试。";
                    if (watch.timestamp === undefined) return finish(unavailable);
                    // Providers can briefly go offline when the device switches location sources.
                    fix.value = undefined;
                    state.value = "pending";
                    message.value = "定位暂时中断，正在重新获取位置…";
                    watch.recovery ??= setTimeout(() => {
                        if (active === watch) finish(unavailable);
                    }, 15000);
                },
                { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
            );
            if (active === watch) watch.id = id;
            else api.clearWatch(id);
        } catch (error) {
            finish(
                error instanceof DOMException && error.name === "SecurityError"
                    ? denied
                    : "无法启动定位，请检查浏览器权限后重试。",
            );
        }
    }

    function stop() {
        finish();
    }

    onScopeDispose(() => {
        disposed = true;
        stop();
    });
    return { fix, state, message, start, stop };
}
