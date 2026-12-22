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
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { effectScope, reactive } from "vue";
import { useGxMirror } from "@/composables/useGxMirror";

const frame = (time: number, code = 0) => `GX,${time},${code},-1024,0,-512,1024,1024,0,-1024,1024,-1024,0,-1024,-\n`;

async function setup() {
    vi.useFakeTimers();
    let writer!: ReadableStreamDefaultController<Uint8Array>;
    const close = vi.fn(async () => {});
    const requestPort = vi.fn(async () =>
        Object.assign(new EventTarget(), {
            open: async () => {},
            close,
            readable: new ReadableStream<Uint8Array>({
                start: (controller) => {
                    writer = controller;
                },
            }),
        }),
    );
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("location", { origin: "https://example.test", search: "" });
    vi.stubGlobal("navigator", { serial: { requestPort } });
    const radio = reactive({
        running: true,
        color: false,
        mode: 2,
        driveProbe: vi.fn(),
        key: vi.fn(),
        rotary: vi.fn(),
    });
    const scope = effectScope();
    const mirror = scope.run(() => useGxMirror(radio))!;
    onTestFinished(async () => {
        scope.stop();
        await mirror.disconnect();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });
    await mirror.connect();
    expect(mirror.state.value).toBe("reading");
    async function feed(chunk: string) {
        writer.enqueue(new TextEncoder().encode(chunk));
        await vi.advanceTimersByTimeAsync(0);
    }
    return { radio, mirror, feed, close, requestPort, unplug: () => writer.error(new Error("USB gone")) };
}

describe("GX12 input mirroring", () => {
    it("debounces a duplicate packet without losing both edges of a same-tick tap", async () => {
        const { radio, mirror, feed } = await setup();
        await feed(frame(42, 98) + frame(42, 98) + frame(42, 34));
        expect(mirror.count.value).toBe(2);
        expect(radio.key.mock.calls).toEqual([["ENT", true]]);
        vi.advanceTimersByTime(90);
        expect(mirror.pressed.has("ENT")).toBe(true);
        vi.advanceTimersByTime(50);
        expect(radio.key.mock.calls).toEqual([
            ["ENT", true],
            ["ENT", false],
        ]);
    });

    it("releases a lost key and ignores a delayed release instead of triggering the menu twice", async () => {
        const { radio, mirror, feed } = await setup();
        await feed(frame(1, 107));
        vi.advanceTimersByTime(800);
        expect(mirror.pressed.size).toBe(0);
        await feed(frame(81, 43));
        vi.advanceTimersByTime(150);
        expect(radio.key.mock.calls).toEqual([
            ["MDL", true],
            ["MDL", false],
        ]);
    });

    it("ignores orphaned SYS events but sustains a real hold through long and repeat", async () => {
        const { radio, feed } = await setup();
        await feed(frame(2, 141) + frame(3, 77) + frame(4, 45));
        expect(radio.key).not.toHaveBeenCalled();
        await feed(frame(5, 109));
        vi.advanceTimersByTime(320);
        await feed(frame(37, 141));
        vi.advanceTimersByTime(220);
        await feed(frame(59, 77));
        vi.advanceTimersByTime(300);
        expect(radio.key.mock.calls).toEqual([["SYS", true]]);
        await feed(frame(89, 45));
        expect(radio.key.mock.calls).toEqual([
            ["SYS", true],
            ["SYS", false],
        ]);
    });

    it("drops stale input despite noise, then recovers on a fresh frame without reopening the port", async () => {
        const { radio, mirror, feed, requestPort } = await setup();
        await feed(frame(100, 4099) + frame(100, 4099));
        expect(radio.rotary).toHaveBeenCalledExactlyOnceWith(-1);
        expect(mirror.wheel.value).toBe(-1);
        vi.advanceTimersByTime(850);
        expect(mirror.wheel.value).toBe(0);
        await feed(`noise\n${frame(100, 4099)}`);
        vi.advanceTimersByTime(400);
        expect(mirror.remote.value).toBeUndefined();
        expect(radio.driveProbe.mock.calls.at(-1)).toEqual([]);
        await feed(frame(250, 4100));
        expect(mirror.remote.value?.sticks).toEqual([0, 1024, 2048, 4096]);
        expect(radio.rotary.mock.calls).toEqual([[-1], [1]]);
        expect(requestPort).toHaveBeenCalledOnce();
    });

    it("clears held keys and a partial record on read failure, including across reconnection", async () => {
        const { radio, mirror, feed, unplug, close } = await setup();
        await feed(`${frame(70, 109)}GX,71,98,`);
        unplug();
        await vi.advanceTimersByTimeAsync(0);
        expect(close).toHaveBeenCalledOnce();
        expect(mirror.error.value).toBeTruthy();
        expect(mirror.remote.value).toBeUndefined();
        expect(mirror.count.value).toBe(0);
        expect(radio.key.mock.calls).toEqual([
            ["SYS", true],
            ["SYS", false],
        ]);
        await mirror.connect();
        await feed(frame(71, 98).slice("GX,71,98,".length) + frame(72));
        expect(mirror.error.value).toBe("");
        expect(mirror.count.value).toBe(1);
        expect(mirror.pressed.size).toBe(0);
    });

    it("closes the session when the simulator stops and does not auto-open after restarting", async () => {
        const { radio, mirror, feed, close, requestPort } = await setup();
        await feed(frame(1, 98) + frame(2, 4100));
        radio.running = false;
        await vi.advanceTimersByTimeAsync(0);
        expect(mirror.state.value).toBe("idle");
        expect(mirror.wheel.value).toBe(0);
        expect(mirror.remote.value).toBeUndefined();
        radio.running = true;
        await vi.advanceTimersByTimeAsync(2000);
        expect(radio.key.mock.calls).toEqual([
            ["ENT", true],
            ["ENT", false],
        ]);
        expect(close).toHaveBeenCalledOnce();
        expect(requestPort).toHaveBeenCalledOnce();
    });
});
