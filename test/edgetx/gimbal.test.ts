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
import { mount, enableAutoUnmount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import EdgeTxGimbal from "@/components/tabs/edgetx/EdgeTxGimbal.vue";

enableAutoUnmount(afterEach);
afterEach(() => vi.useRealTimers());

function controls(side: "left" | "right", throttle: boolean) {
    const wrapper = mount(EdgeTxGimbal, { props: { side, throttle, disabled: false } });
    const pad = wrapper.get<HTMLElement>('[aria-label*="摇杆"]');
    for (const node of [pad.element, ...pad.element.querySelectorAll("*")]) {
        node.getBoundingClientRect = () => new DOMRect(100, 100, 100, 100);
    }
    pad.element.setPointerCapture = () => {};
    function point(type: string, x: number, y: number, id = 1) {
        pad.element.dispatchEvent(
            new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, button: 0, bubbles: true }),
        );
    }
    function last(axis: number) {
        return wrapper
            .emitted<[number, number]>("analog")
            ?.filter(([index]) => index === axis)
            .at(-1)?.[1];
    }
    return { wrapper, pad, point, last };
}

describe("GX12 controls", () => {
    it.each([
        ["left", 0, 1],
        ["right", 3, 2],
    ] as const)("retains only the throttle after releasing the %s gimbal", (side, horizontal, vertical) => {
        const { point, last } = controls(side, true);
        point("pointerdown", 150, 150);
        point("pointermove", 1000, -300);
        expect(last(horizontal)).toBe(4096);
        expect(last(vertical)).toBe(4096);
        point("pointerup", 1000, -300);
        expect(last(horizontal)).toBe(2048);
        expect(last(vertical)).toBe(4096);
    });

    it("ignores a second touch and recenters both axes on cancellation", () => {
        const { point, last } = controls("right", false);
        point("pointerdown", 20, 20);
        point("pointerdown", 300, 300, 2);
        point("pointerup", 300, 300, 2);
        expect([last(3), last(2)]).toEqual([0, 4096]);
        point("pointercancel", 20, 20);
        point("pointermove", 300, 300);
        expect([last(3), last(2)]).toEqual([2048, 2048]);
    });

    it("keeps a held horizontal key active when the vertical key is released, until the window loses focus", async () => {
        const { pad, last } = controls("right", false);
        await pad.trigger("keydown", { key: "ArrowRight" });
        await pad.trigger("keydown", { key: "ArrowDown" });
        await pad.trigger("keyup", { key: "ArrowDown" });
        expect(last(2)).toBe(2048);
        expect(last(3)).toBeGreaterThan(2048);
        window.dispatchEvent(new Event("blur"));
        expect(last(3)).toBe(2048);
    });

    it("keeps the switch types and both pairs of analog inputs in board order", async () => {
        for (const side of ["left", "right"] as const) {
            const { wrapper } = controls(side, false);
            const left = side === "left";
            const names = left ? ["SA", "SB", "SC", "SD"] : ["SE", "SF", "SG", "SH"];
            for (const name of names) {
                const input = wrapper.get<HTMLInputElement>(`input[aria-label="${name}"]`);
                expect(input.element.value).toBe("-1");
                const twoWay = ["SA", "SD", "SG", "SH"].includes(name);
                expect(input.element.step).toBe(twoWay ? "2" : "1");
                await input.setValue(twoWay ? "1" : "0");
            }
            expect(wrapper.emitted("switch")).toEqual(
                left
                    ? [
                          [0, 1],
                          [1, 0],
                          [2, 0],
                          [3, 1],
                      ]
                    : [
                          [4, 0],
                          [5, 0],
                          [6, 1],
                          [7, 1],
                      ],
            );
            for (const prefix of ["P", "S"]) {
                const input = wrapper.get<HTMLInputElement>(`input[aria-label="${prefix}${left ? 1 : 2}"]`);
                expect(input.element.value).toBe("2048");
                await input.setValue("1327");
            }
            expect(wrapper.emitted("analog")).toEqual(
                left
                    ? [
                          [4, 1327],
                          [6, 1327],
                      ]
                    : [
                          [5, 1327],
                          [7, 1327],
                      ],
            );
        }
    });

    it("does not let a short tap release a second, sustained trim press", async () => {
        vi.useFakeTimers();
        const { wrapper } = controls("left", true);
        const up = wrapper.get('button[aria-label="T3 +"]');
        await up.trigger("click");
        vi.advanceTimersByTime(40);
        await up.trigger("keydown", { key: "Enter" });
        vi.advanceTimersByTime(300);
        expect(wrapper.emitted("trim")).toEqual([[3, true]]);
        await up.trigger("keyup", { key: "Enter" });
        expect(wrapper.emitted("trim")?.at(-1)).toEqual([3, false]);
    });

    it("preserves a brief trim press for a scan and cancels a prolonged press when disabled", async () => {
        vi.useFakeTimers();
        const { wrapper } = controls("right", true);
        const up = wrapper.get('button[aria-label="T2 +"]');
        const down = wrapper.get('button[aria-label="T1 −"]');
        await up.trigger("keydown", { key: "Enter" });
        await up.trigger("keyup", { key: "Enter" });
        vi.advanceTimersByTime(69);
        expect(wrapper.emitted("trim")).toEqual([[5, true]]);
        vi.advanceTimersByTime(50);
        await down.trigger("keydown", { key: " " });
        vi.advanceTimersByTime(1000);
        expect(wrapper.emitted("trim")).toEqual([
            [5, true],
            [5, false],
            [6, true],
        ]);
        await wrapper.setProps({ disabled: true });
        vi.runAllTimers();
        expect(wrapper.emitted("trim")?.at(-1)).toEqual([6, false]);
    });
});

describe("TX16S / Mark II controls", () => {
    it.each(["left", "right"] as const)("does not bind a %s slider to the six-position selector", async (side) => {
        const { wrapper } = controls(side, false);
        await wrapper.setProps({ model: "tx16s" });
        const expected = side === "left" ? { S1: 4, LS: 7 } : { S2: 6, RS: 8 };
        for (const [name, index] of Object.entries(expected)) {
            const input = wrapper.get<HTMLInputElement>(`input[aria-label="${name}"]`);
            expect(input.element.value).toBe("2048");
            await input.setValue("831");
            expect(wrapper.emitted("analog")?.at(-1)).toEqual([index, 831]);
        }
        const names = side === "left" ? ["SA", "SB", "SC", "SD"] : ["SE", "SF", "SG", "SH"];
        for (const name of names) {
            const input = wrapper.get<HTMLInputElement>(`input[aria-label="${name}"]`);
            expect(input.element.step).toBe(["SF", "SH"].includes(name) ? "2" : "1");
        }
    });

    it.each([
        ["left", "T5", 8],
        ["right", "T6", 10],
    ] as const)("releases the %s auxiliary trim on a model change", async (side, label, index) => {
        vi.useFakeTimers();
        const { wrapper } = controls(side, true);
        await wrapper.setProps({ model: "tx16s" });
        await wrapper.get(`button[aria-label="${label} −"]`).trigger("click");
        vi.advanceTimersByTime(120);
        await wrapper.get(`button[aria-label="${label} +"]`).trigger("keydown", { key: "Enter" });
        await wrapper.setProps({ model: "gx12" });
        expect(wrapper.emitted("trim")).toEqual([
            [index, true],
            [index, false],
            [index + 1, true],
            [index + 1, false],
        ]);
        expect(wrapper.find(`button[aria-label="${label} +"]`).exists()).toBe(false);
    });
});

describe("Live radio input", () => {
    it("follows the right axes in board order without feeding remote frames back as manual events", async () => {
        const { wrapper, point, pad } = controls("right", true);
        const remote = { sticks: [0, 0, 3072, 4096], switches: [null, null, null, null, 0, -1, 1, null] };
        await wrapper.setProps({ remote });
        expect(pad.attributes("aria-disabled")).toBe("true");
        expect(pad.attributes("aria-valuetext")).toBe("水平 100%，油门 50%");
        point("pointerdown", 150, 175);
        point("pointerup", 150, 175);
        await pad.trigger("keydown", { key: "ArrowUp" });
        await wrapper.setProps({ remote: { ...remote, sticks: [4096, 4096, 0, 1024] } });
        expect(pad.attributes("aria-valuetext")).toBe("水平 -50%，油门 -100%");
        expect(wrapper.emitted("analog")).toBeUndefined();
        expect(wrapper.emitted("switch")).toBeUndefined();
    });

    it("allows unreported levers, sliders and trims while preserving local throttle and reported lever settings", async () => {
        vi.useFakeTimers();
        const { wrapper, point, pad } = controls("left", true);
        const input = (name: string) => wrapper.get<HTMLInputElement>(`input[aria-label="${name}"]`);
        point("pointerdown", 150, 125);
        point("pointerup", 150, 125);
        await input("SB").setValue("1");
        await wrapper.setProps({ remote: { sticks: [4096, 0, 0, 0], switches: [null, 0, 1, -1] } });
        expect(input("SB").element.disabled).toBe(true);
        expect(input("SB").element.value).toBe("0");
        expect(input("SA").element.disabled).toBe(false);
        await input("SA").setValue("1");
        await input("P1").setValue("500");
        await input("S1").setValue("600");
        await wrapper.setProps({ remoteMode: 1 });
        expect(pad.attributes("aria-valuetext")).toBe("水平 100%，垂直 -100%");
        expect(input("S1").element.value).toBe("600");
        await wrapper.get('button[aria-label="T3 +"]').trigger("click");
        vi.advanceTimersByTime(120);
        await wrapper.setProps({ remote: undefined });
        expect(pad.attributes("aria-disabled")).toBe("false");
        expect(pad.attributes("aria-valuenow")).toBe("50");
        expect(input("SA").element.value).toBe("1");
        expect(input("SB").element.value).toBe("1");
        expect(input("SB").element.disabled).toBe(false);
        expect(wrapper.emitted("analog")).toEqual([
            [1, 3072],
            [4, 500],
            [6, 600],
        ]);
        expect(wrapper.emitted("switch")).toEqual([
            [1, 1],
            [0, 1],
        ]);
        expect(wrapper.emitted("trim")).toEqual([
            [3, true],
            [3, false],
        ]);
    });

    it("drops a stale drag when a radio takes over and then disconnects", async () => {
        const { wrapper, point } = controls("left", true);
        point("pointerdown", 150, 150);
        await wrapper.setProps({ remote: { sticks: [0, 0, 0, 0], switches: [] } });
        await wrapper.setProps({ remote: undefined });
        point("pointermove", 175, 120);
        expect(wrapper.emitted("analog")).toEqual([[1, 2048]]);
        point("pointerdown", 150, 100, 2);
        expect(wrapper.emitted("analog")?.at(-1)).toEqual([1, 4096]);
    });
});
