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

function setup(quickFix = false) {
    const getCurrentPosition =
        vi.fn<(send: PositionCallback, fail: PositionErrorCallback, options: PositionOptions) => void>();
    const watchPosition = vi.fn(
        (_success: PositionCallback, _error: PositionErrorCallback, _opts: PositionOptions) => 0,
    );
    const clearWatch = vi.fn();
    vi.stubGlobal("navigator", {
        geolocation: { watchPosition, clearWatch, getCurrentPosition: quickFix ? getCurrentPosition : undefined },
    });
    const scope = effectScope();
    const location = scope.run(useAircraftLocation)!;
    onTestFinished(() => {
        scope.stop();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    return { ...location, scope, watchPosition, clearWatch, getCurrentPosition };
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

it("clears coordinates after permission is revoked and waits for a user retry", () => {
    const { start, watchPosition, clearWatch, state, fix, message } = setup();
    start();
    const [send, fail] = watchPosition.mock.calls[0];
    send(position());
    fail(failure(1));
    send(position());
    expect(state.value).toBe("error");
    expect(message.value).toContain("权限");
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

it("obtains a recent browser fix without waiting for high accuracy and refines it with live readings", () => {
    const { start, getCurrentPosition, watchPosition, state, fix } = setup(true);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    start();
    start();
    expect(getCurrentPosition).toHaveBeenCalledOnce();
    const [first, , options] = getCurrentPosition.mock.calls[0];
    expect(options.enableHighAccuracy).toBe(false);
    expect(options.maximumAge).toBeGreaterThan(0);
    expect(options.maximumAge).toBeLessThanOrEqual(30000);
    expect(watchPosition).not.toHaveBeenCalled();
    first(position({ accuracy: 360 }));
    expect(state.value).toBe("ready");
    expect(fix.value?.accuracy).toBe(360);
    const [next, , live] = watchPosition.mock.calls[0];
    expect(live.enableHighAccuracy).toBe(true);
    expect(live.maximumAge).toBe(0);
    next(position({ longitude: 121 }, 999));
    expect(fix.value?.longitude).toBe(0);
    next(position({ longitude: 88 }, 1001));
    expect(fix.value).toEqual({ ...coords, longitude: 88 });
});

it.each([2, 3])("automatically recovers after the first browser request fails with %i", (code) => {
    const { start, getCurrentPosition, watchPosition, state, message, fix } = setup(true);
    start();
    const [old, fail] = getCurrentPosition.mock.calls[0];
    fail(failure(code));
    expect(state.value).toBe("pending");
    expect(message.value).toContain("重试");
    expect(fix.value).toBeUndefined();
    expect(watchPosition).toHaveBeenCalledOnce();
    const [next, , options] = watchPosition.mock.calls[0];
    expect(options.maximumAge).toBe(0);
    expect(options.timeout).toBeGreaterThan(15000);
    old(position());
    expect(fix.value).toBeUndefined();
    next(position({ longitude: -1 }));
    expect(state.value).toBe("ready");
    expect(fix.value?.longitude).toBe(-1);
});

it("never starts tracking from a cancelled or denied first request", () => {
    const { start, stop, getCurrentPosition, watchPosition, state, fix, message } = setup(true);
    start();
    const [old, oldFail] = getCurrentPosition.mock.calls[0];
    stop();
    start();
    old(position());
    oldFail(failure(2));
    expect(state.value).toBe("pending");
    getCurrentPosition.mock.calls[1][1](failure(1));
    expect(state.value).toBe("error");
    expect(message.value).toContain("权限");
    expect(watchPosition).not.toHaveBeenCalled();
    expect(fix.value).toBeUndefined();
});

it("drops stale GPS immediately on tracking timeout and restores it using fresh positions only", () => {
    const { start, getCurrentPosition, watchPosition, clearWatch, fix, message, state } = setup(true);
    start();
    getCurrentPosition.mock.calls[0][0](position());
    const [old, fail] = watchPosition.mock.calls[0];
    old(position({ longitude: 10 }, 2000));
    fail(failure(3));
    expect(message.value).toContain("超时");
    expect(state.value).toBe("pending");
    expect(clearWatch).toHaveBeenCalledOnce();
    const [next, , options] = watchPosition.mock.calls[1];
    expect(options).toMatchObject({ enableHighAccuracy: false, maximumAge: 0 });
    old(position({ longitude: 99 }, 3000));
    next(position({ longitude: 10 }, 2000));
    expect(fix.value).toBeUndefined();
    next(position({ longitude: -1 }, 3001));
    expect(fix.value?.longitude).toBe(-1);
    expect(state.value).toBe("ready");
});

it("stops repeated timeouts, explains how to recover and ignores late fixes", () => {
    const { start, getCurrentPosition, watchPosition, clearWatch, fix, message, state } = setup(true);
    start();
    getCurrentPosition.mock.calls[0][1](failure(3));
    const [old, fail] = watchPosition.mock.calls[0];
    fail(failure(3));
    expect(message.value).toContain("超时");
    expect(message.value).toContain("定位服务");
    expect(message.value).toContain("Chrome 或 Edge");
    expect(state.value).toBe("error");
    expect(clearWatch).toHaveBeenCalledOnce();
    old(position());
    expect(fix.value).toBeUndefined();
    expect(watchPosition).toHaveBeenCalledOnce();
    start();
    expect(getCurrentPosition).toHaveBeenCalledTimes(2);
});

it("bounds recovery even when a provider replays the old sample and then goes silent", () => {
    vi.useFakeTimers();
    const { start, getCurrentPosition, watchPosition, clearWatch, state, fix } = setup(true);
    start();
    getCurrentPosition.mock.calls[0][0](position());
    watchPosition.mock.calls[0][0](position({}, 1500));
    watchPosition.mock.calls[0][1](failure(3));
    const [next, , options] = watchPosition.mock.calls[1];
    next(position({}, 1500));
    expect(fix.value).toBeUndefined();
    vi.advanceTimersByTime(options.timeout! + 1);
    expect(state.value).toBe("error");
    expect(clearWatch).toHaveBeenCalledTimes(2);
    next(position({ longitude: 77 }, 2000));
    expect(fix.value).toBeUndefined();
});

it("cancels an automatic retry without letting it stop a different session", () => {
    vi.useFakeTimers();
    const { start, stop, getCurrentPosition, watchPosition, fix, state } = setup(true);
    start();
    getCurrentPosition.mock.calls[0][1](failure(3));
    const [old, fail] = watchPosition.mock.calls[0];
    stop();
    start();
    getCurrentPosition.mock.calls[1][0](position({ longitude: 99 }));
    old(position({ longitude: -70 }, 2000));
    fail(failure(1));
    vi.advanceTimersByTime(60000);
    expect(state.value).toBe("ready");
    expect(fix.value?.longitude).toBe(99);
});

it.each([2, 3])("keeps tracking at regular accuracy if high accuracy reports %i", (code) => {
    vi.useFakeTimers();
    const { start, getCurrentPosition, watchPosition, state, fix } = setup(true);
    start();
    getCurrentPosition.mock.calls[0][0](position({ accuracy: 250 }));
    watchPosition.mock.calls[0][1](failure(code));
    expect(state.value).toBe("pending");
    const [send, , options] = watchPosition.mock.calls[1];
    expect(options).toMatchObject({ enableHighAccuracy: false, maximumAge: 0 });
    send(position({ accuracy: 999 }, 999));
    expect(fix.value).toBeUndefined();
    // Stationary Chromium providers can confirm the quick fix with the same timestamp.
    send(position({ accuracy: 210 }, 1000));
    vi.advanceTimersByTime(3600000);
    expect(state.value).toBe("ready");
    expect(fix.value?.accuracy).toBe(210);
    expect(watchPosition).toHaveBeenCalledTimes(2);
    send(position({ longitude: 35, accuracy: 95 }, 3000));
    expect(fix.value?.longitude).toBe(35);
});

it("cancelling a downgraded watch prevents restored coordinates from reaching a disconnected model", () => {
    vi.useFakeTimers();
    const { start, stop, getCurrentPosition, watchPosition, state, fix, clearWatch } = setup(true);
    start();
    getCurrentPosition.mock.calls[0][0](position());
    const [send, fail] = watchPosition.mock.calls[0];
    send(position({ longitude: 5 }, 2000));
    fail(failure(3));
    stop();
    watchPosition.mock.calls[1][0](position({ longitude: 25 }, 3000));
    vi.advanceTimersByTime(60000);
    expect(clearWatch).toHaveBeenCalledTimes(2);
    expect(state.value).toBe("off");
    expect(fix.value).toBeUndefined();
});

it.each([
    ["prompt", "等待授权"],
    ["granted", "网站已获授权"],
    ["denied", "权限未开启"],
])("distinguishes %s from unavailable GPS after automatic recovery fails", async (permission, hint) => {
    const { start, getCurrentPosition, watchPosition, message, state, fix } = setup(true);
    Object.assign(navigator, { permissions: { query: async () => ({ state: permission }) } });
    start();
    getCurrentPosition.mock.calls[0][1](failure(3));
    await Promise.resolve();
    watchPosition.mock.calls[0][1](failure(3));
    expect(state.value).toBe("error");
    expect(fix.value).toBeUndefined();
    expect(message.value).toContain(hint);
});

it("ends a silent permission prompt without tracking a late location", async () => {
    vi.useFakeTimers();
    const { start, getCurrentPosition, watchPosition, state, message, fix } = setup(true);
    Object.assign(navigator, { permissions: { query: async () => ({ state: "prompt" }) } });
    start();
    await vi.advanceTimersByTimeAsync(60000);
    expect(state.value).toBe("error");
    expect(message.value).toContain("等待授权");
    getCurrentPosition.mock.calls[0][0](position());
    expect(fix.value).toBeUndefined();
    expect(watchPosition).not.toHaveBeenCalled();
});

it("explains a pending browser permission before timeouts without reviving a cancelled request", async () => {
    const { start, stop, message, state } = setup(true);
    Object.assign(navigator, { permissions: { query: async () => ({ state: "prompt" }) } });
    start();
    stop();
    await Promise.resolve();
    expect(state.value).toBe("off");
    expect(message.value).toContain("已关闭");
    start();
    await Promise.resolve();
    expect(state.value).toBe("pending");
    expect(message.value).toContain("允许");
});
