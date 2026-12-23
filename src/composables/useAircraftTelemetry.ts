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

import { computed, reactive, ref } from "vue";
import { aircraftFrames, disconnectFrame, wingmanResponses } from "@/js/edgetx/simulator/aircraft";
import type { SimulatorExports } from "../../libraries/edgetx/wasm-runner";
import { useAircraftLocation } from "./useAircraftLocation";

const crsfCapability = 6;
const crsfProtocol = 2;
const lost = disconnectFrame();

export function useAircraftTelemetry() {
    const gps = useAircraftLocation();
    const enabled = ref(true);
    const available = ref(false);
    const frames = computed(() => aircraftFrames(gps.fix.value));
    const connected = ref(false);
    const responses = computed(() => wingmanResponses(gps.fix.value));
    let responseIndex = 0;
    let sentPosition = false;
    let lastSent = -Infinity;

    function reset() {
        responseIndex = 0;
        sentPosition = false;
        available.value = false;
        connected.value = false;
        lastSent = -Infinity;
    }

    function toggle() {
        enabled.value = !enabled.value;
        if (!enabled.value) gps.stop();
        lastSent = -Infinity;
    }

    function init(ex: SimulatorExports) {
        available.value = !!ex.simuGetCapability(crsfCapability);
        if (!available.value) gps.stop();
    }

    // At 200 ms the firmware can age a sensor twice between frames and briefly mark it stale.
    function tick(now: number, ex: SimulatorExports, ptr: number, wingman = false) {
        if (!available.value || now - lastSent < 100) return;
        lastSent = now;
        const send = (packet: Uint8Array) => {
            // Firmware can modify the input buffer while parsing text sensors.
            new Uint8Array(ex.memory.buffer, ptr, 64).set(packet);
            ex.simuSendTelemetry(0, crsfProtocol, ptr, packet.length);
        };
        // A link-down frame makes retained GPS readings stale in EdgeTX.
        if (!enabled.value || (sentPosition && !gps.fix.value)) {
            if (connected.value) send(lost);
            connected.value = sentPosition = false;
            return;
        }
        for (const packet of frames.value) send(packet);
        if (wingman) send(responses.value[responseIndex++ % responses.value.length]);
        sentPosition = !!gps.fix.value;
        connected.value = true;
    }

    return { panel: reactive({ enabled, connected, available, gps, toggle }), init, tick, reset };
}
