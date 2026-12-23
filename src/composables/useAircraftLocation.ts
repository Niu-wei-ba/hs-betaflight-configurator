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

const denied = "定位权限未开启，请允许浏览器和当前网站访问位置后重试。";
const advice = "请检查系统定位服务和浏览器位置权限，也可用 Chrome 或 Edge 打开本页重试。";
const firstFixOptions = { enableHighAccuracy: false, maximumAge: 30000, timeout: 10000 };
const trackingTimeout = 30000;

function locationError(reason: string, permission?: PermissionState) {
    if (permission === "denied") return denied;
    if (permission === "prompt")
        return "定位仍在等待授权。请在网站设置中允许访问位置。若没有授权入口，可复制链接用 Chrome 或 Edge 打开。";
    if (permission === "granted") {
        return `${reason}。网站已获授权，但浏览器未返回位置。请检查系统定位服务是否允许此浏览器访问位置。`;
    }
    return `${reason}。${advice}`;
}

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

    function release() {
        const watch = active;
        active = undefined;
        clearTimeout(watch?.recovery);
        if (watch?.id !== undefined) watch.api.clearWatch(watch.id);
    }

    function finish(error?: string) {
        release();
        fix.value = undefined;
        state.value = error ? "error" : "off";
        message.value = error || "浏览器定位已关闭";
    }

    function failedStart(error: unknown) {
        finish(
            error instanceof DOMException && (error.name === "SecurityError" || error.name === "NotAllowedError")
                ? denied
                : "无法启动定位，请检查浏览器权限后重试。",
        );
    }

    function locate(
        api: Geolocation,
        mode: "first" | "precise" | "standard",
        previous?: number,
        phase: "tracking" | "refining" | "downgrade" | "retry" = "tracking",
    ) {
        release();
        const watch: LocationWatch = { api, timestamp: previous };
        active = watch;
        let permission: PermissionStatus | undefined;

        async function checkPermission() {
            try {
                permission = await navigator.permissions?.query({ name: "geolocation" });
                if (active === watch && state.value === "pending" && permission?.state === "prompt") {
                    message.value = "等待定位授权，请在浏览器提示中选择允许。没有弹窗时，请检查地址栏的网站权限。";
                }
            } catch {
                // Browsers can offer geolocation without exposing its permission status.
            }
        }

        function update({ coords, timestamp }: GeolocationPosition) {
            if (active !== watch) return;
            if (watch.timestamp !== undefined && timestamp < watch.timestamp) return;
            // A stationary browser may confirm the first fix unchanged when high accuracy is unavailable.
            if (!fix.value && timestamp === watch.timestamp && phase !== "downgrade") return;
            const position = readFix(coords);
            if (!position || !Number.isFinite(timestamp)) return finish("浏览器返回的位置无效，请重新定位。");
            clearTimeout(watch.recovery);
            watch.recovery = undefined;
            watch.timestamp = timestamp;
            phase = "tracking";
            fix.value = position;
            state.value = "ready";
            message.value = "已获取浏览器位置";
            if (mode === "first") locate(api, "precise", timestamp, "refining");
        }

        function fail({ code }: GeolocationPositionError) {
            if (active !== watch) return;
            if (code === 1) return finish(denied);
            fix.value = undefined;
            state.value = "pending";
            const reason = code === 3 ? "定位超时" : "暂时无法获取位置";
            if (mode === "first" || phase === "refining" || (code === 3 && phase === "tracking")) {
                message.value = `${reason}，正在自动重试…`;
                locate(
                    api,
                    mode === "precise" ? "standard" : "precise",
                    watch.timestamp,
                    phase === "refining" ? "downgrade" : "retry",
                );
                return;
            }
            const error = locationError(reason, permission?.state);
            if (code === 3 || watch.timestamp === undefined) return finish(error);
            // Switching browser location sources can briefly interrupt a working watch.
            message.value = "定位暂时中断，正在重新获取位置…";
            watch.recovery ??= setTimeout(() => {
                if (active === watch) finish(error);
            }, 15000);
        }

        try {
            void checkPermission();
            // Permission prompts and providers replaying stale positions can outlive the native timeout.
            if (mode === "first" || phase === "retry" || phase === "downgrade") {
                watch.recovery = setTimeout(() => {
                    if (active === watch) finish(locationError("定位超时", permission?.state));
                }, trackingTimeout);
            }
            if (mode === "first") {
                api.getCurrentPosition(update, fail, firstFixOptions);
                return;
            }
            const id = api.watchPosition(update, fail, {
                enableHighAccuracy: mode === "precise",
                maximumAge: 0,
                timeout: trackingTimeout,
            });
            if (active === watch) watch.id = id;
            else api.clearWatch(id);
        } catch (error) {
            if (active === watch) failedStart(error);
        }
    }

    function start() {
        if (active || disposed) return;
        if (globalThis.isSecureContext === false) return finish("请通过 HTTPS 或本机地址打开页面后再定位。");
        try {
            const api = globalThis.navigator?.geolocation;
            if (!api?.watchPosition) return finish("当前浏览器不支持定位。");
            state.value = "pending";
            message.value = "正在获取浏览器位置…";
            locate(api, typeof api.getCurrentPosition === "function" ? "first" : "precise");
        } catch (error) {
            failedStart(error);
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
