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

import { computed, onScopeDispose, reactive, ref, shallowRef, watch } from "vue";
import { useGxSerial } from "./useGxSerial";
import {
    probeControls,
    probeDecoder,
    probeEvent,
    type ProbeFrame,
    type RemoteControls,
} from "@/js/edgetx/simulator/gxProbe";
import type { RadioKey } from "@/js/edgetx/simulator/radio";

interface Receiver {
    mode: number;
    running: boolean;
    color: boolean;
    driveProbe(controls?: RemoteControls): void;
    key(key: RadioKey, down: boolean): void;
    rotary(steps: number): void;
}

export function useGxMirror(radio: Receiver) {
    const local =
        import.meta.env.DEV &&
        location.origin === "http://127.0.0.1:5192" &&
        new URLSearchParams(location.search).get("gxprobe") === "local";
    const latest = shallowRef<ProbeFrame>();
    const count = ref(0);
    const lastAction = ref("");
    const displayMode = ref(0);
    const mode = computed(() => displayMode.value || radio.mode);
    const remote = computed(() => latest.value && probeControls(latest.value, mode.value));
    const pressed = reactive(new Set<RadioKey>());
    const wheel = ref(0);
    const timers = new Map<RadioKey, { started: number; timer: number }>();
    const localStatus = ref<"idle" | "reading">("idle");
    const localError = ref("");
    const serial = useGxSerial((chunk) => decode(chunk), clear);
    const state = local ? localStatus : serial.state;
    const error = local ? localError : serial.error;
    const available = computed(() => radio.running && !radio.color);
    let stream: EventSource | undefined;
    let stale: number | undefined;
    let wheelTimer: number | undefined;
    let decode = probeDecoder(receive);

    function release(key: RadioKey) {
        window.clearTimeout(timers.get(key)?.timer);
        timers.delete(key);
        if (pressed.delete(key)) radio.key(key, false);
    }

    function action(code: number) {
        const event = probeEvent(code);
        if (!event) {
            if (code && code !== 4096) lastAction.value = `EVT ${code}`;
            return;
        }
        if (event.kind === "wheel") {
            lastAction.value = event.steps > 0 ? "滚轮 ▼" : "滚轮 ▲";
            radio.rotary(event.steps);
            wheel.value = event.steps;
            window.clearTimeout(wheelTimer);
            wheelTimer = window.setTimeout(() => (wheel.value = 0), 160);
            return;
        }
        const { key, kind } = event;
        const previous = timers.get(key);
        // A late break after the watchdog released a key must not create a second tap.
        if (!previous && kind !== "down") return;
        const now = performance.now();
        const started = previous?.started ?? now;
        if (!previous) {
            pressed.add(key);
            radio.key(key, true);
        }
        lastAction.value = kind === "long" ? `长按 ${key}` : key;
        window.clearTimeout(previous?.timer);
        // A USB packet may contain both edges. Keep short taps visible to the firmware scanner.
        const delay = kind === "up" ? Math.max(0, 100 - (now - started)) : 650;
        if (!delay) release(key);
        else timers.set(key, { started, timer: window.setTimeout(() => release(key), delay) });
    }

    function resetInputs() {
        window.clearTimeout(stale);
        window.clearTimeout(wheelTimer);
        wheel.value = 0;
        for (const key of timers.keys()) release(key);
        if (latest.value) radio.driveProbe();
        latest.value = undefined;
        lastAction.value = "";
    }

    function clear() {
        resetInputs();
        count.value = 0;
        decode = probeDecoder(receive);
    }

    function receive(frame: ProbeFrame) {
        if (!available.value || state.value !== "reading") return;
        if (frame.time === latest.value?.time && frame.event === latest.value.event) return;
        if (latest.value && frame.time < latest.value.time) resetInputs();
        latest.value = frame;
        count.value++;
        radio.driveProbe(probeControls(frame, radio.mode));
        if (frame.event) action(frame.event);
        window.clearTimeout(stale);
        stale = window.setTimeout(resetInputs, 1200);
    }

    function connect() {
        if (!available.value || state.value !== "idle") return;
        if (!local) return serial.connect();
        localStatus.value = "reading";
        const relay = new EventSource("http://127.0.0.1:5196/events");
        stream = relay;
        relay.onopen = () => {
            if (stream === relay) localError.value = "";
        };
        relay.onmessage = (event) => {
            if (stream === relay) decode(`${event.data}\n`);
        };
        relay.onerror = () => {
            if (stream !== relay) return;
            clear();
            localError.value = "本机串口桥未连接，正在重试。";
        };
    }

    function disconnect() {
        stream?.close();
        stream = undefined;
        localError.value = "";
        localStatus.value = "idle";
        clear();
        return serial.disconnect();
    }
    let autoStart = local;
    watch(
        available,
        (ready) => {
            if (!ready) void disconnect();
            else if (autoStart) {
                autoStart = false;
                void connect();
            }
        },
        { immediate: true },
    );
    onScopeDispose(() => void disconnect());
    return { local, state, error, count, displayMode, mode, remote, pressed, wheel, lastAction, connect, disconnect };
}
