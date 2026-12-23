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
import { useAircraftLocation } from "@/composables/useAircraftLocation";

const coords = { latitude: -33.57745, longitude: 0, accuracy: 12.5, altitude: -2, heading: 0, speed: 0 };
const position = (changes: Partial<GeolocationCoordinates> = {}, timestamp = 1000) =>
    ({ coords: { ...coords, ...changes }, timestamp }) as GeolocationPosition;
const failure = (code: number) => ({ code }) as GeolocationPositionError;

function setup() {
    const watchPosition = vi.fn(
        (_success: PositionCallback, _error: PositionErrorCallback, _opts: PositionOptions) => 0,
    );
    const clearWatch = vi.fn();
    vi.stubGlobal("navigator", { geolocation: { watchPosition, clearWatch } });
    const scope = effectScope();
    const location = scope.run(useAircraftLocation)!;
    onTestFinished(() => {
        scope.stop();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    return { ...location, scope, watchPosition, clearWatch };
}

it("waits for explicit permission, preserves a stationary fix, and ignores out-of-order samples", () => {
    const { start, fix, state, watchPosition } = setup();
    vi.useFakeTimers();
    expect(state.value).toBe("off");
    expect(watchPosition).not.toHaveBeenCalled();
    start();
    start();
    expect(state.value).toBe("pending");
    expect(fix.value).toBeUndefined();
    expect(watchPosition).toHaveBeenCalledTimes(1);
    const [send, , options] = watchPosition.mock.calls[0];
    expect(options.maximumAge).toBe(0);
    send(position());
    send(position({ longitude: 121 }, 999));
    vi.advanceTimersByTime(3600000);
    expect(state.value).toBe("ready");
    expect(fix.value).toEqual(coords);
    send(position({ latitude: 0, altitude: null, heading: NaN, speed: -1 }, 1001));
    expect(fix.value).toEqual({ ...coords, latitude: 0, altitude: null, heading: null, speed: null });
});

it("ignores callbacks from a stopped or disposed session even if the browser reuses watch IDs", () => {
    const { start, stop, scope, watchPosition, clearWatch, state, fix } = setup();
    start();
    const [oldSend, oldFail] = watchPosition.mock.calls[0];
    stop();
    expect(clearWatch).toHaveBeenCalledWith(0);
    start();
    const [send] = watchPosition.mock.calls[1];
    oldSend(position());
    oldFail(failure(1));
    expect(state.value).toBe("pending");
    expect(fix.value).toBeUndefined();
    send(position());
    expect(fix.value).toEqual(coords);
    scope.stop();
    send(position());
    start();
    expect(watchPosition).toHaveBeenCalledTimes(2);
    expect(clearWatch).toHaveBeenCalledTimes(2);
    expect(state.value).toBe("off");
    expect(fix.value).toBeUndefined();
});

it.each([
    [1, "权限"],
    [3, "超时"],
] as const)("clears coordinates after browser error %s and allows retry", (code, text) => {
    const { start, watchPosition, clearWatch, state, fix, message } = setup();
    start();
    const [send, fail] = watchPosition.mock.calls[0];
    send(position());
    fail(failure(code));
    send(position());
    expect(state.value).toBe("error");
    expect(message.value).toContain(text);
    expect(fix.value).toBeUndefined();
    expect(clearWatch).toHaveBeenCalledTimes(1);
    start();
    watchPosition.mock.calls[1][0](position());
    expect(fix.value).toEqual(coords);
});

it.each([{ latitude: NaN }, { latitude: -91 }, { longitude: 181 }, { accuracy: -1 }])(
    "rejects malformed readings %j",
    (changes) => {
        const { start, watchPosition, state, fix } = setup();
        start();
        watchPosition.mock.calls[0][0](position(changes));
        expect(state.value).toBe("error");
        expect(fix.value).toBeUndefined();
    },
);

it("handles restricted contexts without substituting a fallback coordinate", () => {
    const { start, watchPosition, state, fix, message } = setup();
    vi.stubGlobal("isSecureContext", false);
    start();
    expect(message.value).toContain("HTTPS");
    expect(watchPosition).not.toHaveBeenCalled();
    vi.stubGlobal("isSecureContext", true);
    watchPosition.mockImplementationOnce(() => {
        throw new DOMException("", "SecurityError");
    });
    start();
    expect(message.value).toContain("权限");
    vi.stubGlobal("navigator", {});
    start();
    expect(state.value).toBe("error");
    expect(message.value).toContain("不支持");
    expect(fix.value).toBeUndefined();
});

it("drops a lost fix immediately, accepts the next position and bounds recovery", () => {
    vi.useFakeTimers();
    const { start, watchPosition, clearWatch, state, fix } = setup();
    start();
    const [send, fail] = watchPosition.mock.calls[0];
    send(position());
    fail(failure(2));
    expect(state.value).toBe("pending");
    expect(fix.value).toBeUndefined();
    send(position({ longitude: -70.12 }, 1001));
    vi.advanceTimersByTime(16000);
    expect(fix.value?.longitude).toBe(-70.12);
    expect(clearWatch).not.toHaveBeenCalled();
    fail(failure(2));
    vi.advanceTimersByTime(15000);
    expect(state.value).toBe("error");
    expect(clearWatch).toHaveBeenCalledOnce();
});

it("explains an unavailable system location provider when starting", () => {
    const { start, watchPosition, state, message } = setup();
    start();
    watchPosition.mock.calls[0][1](failure(2));
    expect(state.value).toBe("error");
    expect(message.value).toContain("定位服务");
});
