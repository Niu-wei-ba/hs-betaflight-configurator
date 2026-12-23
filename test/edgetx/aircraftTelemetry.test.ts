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

// @vitest-environment node
import { expect, it, onTestFinished, vi } from "vitest";
import { effectScope } from "vue";
import type { SimulatorExports } from "../../libraries/edgetx/wasm-runner";
import { useAircraftTelemetry } from "@/composables/useAircraftTelemetry";

const fix = {
    coords: { latitude: -23.125, longitude: 78.5, accuracy: 12, altitude: null, heading: null, speed: null },
    timestamp: 1000,
} as GeolocationPosition;

function setup() {
    const watchPosition = vi.fn((_send: PositionCallback, _fail: PositionErrorCallback) => 12);
    const clearWatch = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { watchPosition, clearWatch } });
    const scope = effectScope();
    const { init, tick, reset, panel } = scope.run(useAircraftTelemetry)!;
    onTestFinished(() => {
        scope.stop();
        vi.unstubAllGlobals();
    });
    function boot(crsf = true) {
        const memory = new WebAssembly.Memory({ initial: 1 });
        const ptr = memory.buffer.byteLength - 64;
        const frames: Uint8Array[] = [];
        const ex = {
            memory,
            simuGetCapability: (cap: number) => Number(crsf && cap === 6),
            simuSendTelemetry(module: number, protocol: number, offset: number, length: number) {
                expect([module, protocol, offset]).toEqual([0, 2, ptr]);
                const bytes = new Uint8Array(memory.buffer, offset, length);
                expect(bytes[1] + 2).toBe(length);
                frames.push(bytes.slice());
                bytes.fill(0xff);
            },
        } as SimulatorExports;
        init(ex);
        return (now: number) => {
            tick(now, ex, ptr);
            return frames.splice(0);
        };
    }
    return { boot, reset, panel, watchPosition, clearWatch };
}

function expectNoFix(frames: Uint8Array[]) {
    expect(frames.map((bytes) => bytes[2])).toEqual([0x14, 0x08, 0x21]);
    expect(frames[0][5]).toBeGreaterThan(0);
}

function expectDisconnect(frames: Uint8Array[]) {
    expect(frames.map((bytes) => bytes[2])).toEqual([0x14]);
    expect(frames[0][5]).toBe(0);
}

it("sends nothing to a radio without CRSF support", () => {
    const { boot, panel, watchPosition } = setup();
    const send = boot(false);
    expect(send(0)).toEqual([]);
    expect(send(500)).toEqual([]);
    expect(panel.available).toBe(false);
    expect(panel.connected).toBe(false);
    expect(watchPosition).not.toHaveBeenCalled();
});

it("streams at 10 Hz before GPS permission and restores packets modified by firmware on every tick", () => {
    const { boot, panel, watchPosition } = setup();
    const send = boot();
    const initial = send(0);
    expectNoFix(initial);
    expect(panel.connected).toBe(true);
    expect(watchPosition).not.toHaveBeenCalled();
    panel.gps.start();
    expect(send(99)).toEqual([]);
    expect(send(100)).toEqual(initial);
    watchPosition.mock.calls[0][0](fix);
    const located = send(200);
    const gps = located.find((bytes) => bytes[2] === 0x02)!;
    expect(new DataView(gps.buffer).getInt32(3)).toBe(-231250000);
    expect(send(300)).toEqual(located);
});

it.each(["stop", "denied"])("invalidates retained coordinates once after GPS %s, then keeps the link up", (action) => {
    const { boot, panel, watchPosition } = setup();
    const send = boot();
    panel.gps.start();
    const [publish, fail] = watchPosition.mock.calls[0];
    publish(fix);
    expect(send(0).some((frame) => frame[2] === 0x02)).toBe(true);
    if (action === "stop") panel.gps.stop();
    else fail({ code: 1 } as GeolocationPositionError);
    publish(fix);
    expectDisconnect(send(200));
    expectNoFix(send(400));
    expect(panel.connected).toBe(true);
});

it("drops the link once and never replays the disabled GPS watch into a restarted radio", () => {
    const { boot, panel, watchPosition, clearWatch, reset } = setup();
    const send = boot();
    panel.gps.start();
    const [publish] = watchPosition.mock.calls[0];
    publish(fix);
    expect(send(900).some((frame) => frame[2] === 0x02)).toBe(true);
    panel.toggle();
    expect(clearWatch).toHaveBeenCalledWith(12);
    expectDisconnect(send(901));
    expect(panel.connected).toBe(false);
    expect(send(1200)).toEqual([]);
    reset();
    expect(send(1400)).toEqual([]);
    const next = boot();
    expect(next(0)).toEqual([]);
    panel.toggle();
    publish(fix);
    expectNoFix(next(1));
});

it("clears a prior fix when rebooting through an unsupported radio and accepts a fresh clock", () => {
    const { boot, panel, watchPosition, clearWatch, reset } = setup();
    const send = boot();
    panel.gps.start();
    const [publish] = watchPosition.mock.calls[0];
    publish(fix);
    expect(send(5000).some((frame) => frame[2] === 0x02)).toBe(true);
    reset();
    expect(boot(false)(0)).toEqual([]);
    expect(clearWatch).toHaveBeenCalledWith(12);
    reset();
    const next = boot();
    publish(fix);
    expectNoFix(next(0));
});
