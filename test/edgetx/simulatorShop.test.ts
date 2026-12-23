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
import { createPinia, disposePinia, setActivePinia } from "pinia";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { Card } from "@/js/edgetx/filesystem";
import { bundled } from "@/js/edgetx/lua/resources";
import { installToCard } from "@/js/edgetx/simulator/shop";
import { sections, simulatorSection, useRadio } from "@/stores/edgetx/device";
import { useLuaStore } from "@/stores/edgetx/lua";

vi.mock("@/stores/connection", () => ({ useConnectionStore: vi.fn() }));
vi.mock("@/js/edgetx/simulator/shop", async (original) => ({
    ...(await original<typeof import("@/js/edgetx/simulator/shop")>()),
    installToCard: vi.fn(),
}));

const install = vi.mocked(installToCard);
const telemetry = bundled.variants.find((variant) => variant.type === "TELEMETRY")!;
const widget = bundled.variants.find((variant) => variant.type === "WIDGETS")!;
const shopSection = sections.indexOf("Lua 商店");

function setup() {
    const pinia = createPinia();
    setActivePinia(pinia);
    onTestFinished(() => disposePinia(pinia));
    const picker = vi.fn();
    vi.stubGlobal("window", { showDirectoryPicker: picker });
    const radio = useRadio();
    radio.current = shopSection;
    const store = useLuaStore();
    const write = vi.spyOn(radio, "write").mockRejectedValue(Error("Unexpected SD write"));
    const connect = vi.spyOn(radio, "connect").mockImplementation(() => {
        throw Error("Unexpected SD connection");
    });
    return { store, radio, write, picker, connect };
}

afterEach(() => {
    install.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("Lua store installation into a simulated radio", () => {
    it.each([
        ["gx12", telemetry],
        ["tx16s", widget],
    ] as const)("opens %s without a real SD card and keeps the bundled resource identity", async (model, variant) => {
        const { store, radio, write, picker, connect } = setup();
        install.mockResolvedValue(variant);
        await store.installToSimulator(store.entries[0], model);
        expect(install).toHaveBeenCalledOnce();
        const [target, entry, signal] = install.mock.calls[0];
        expect(target).toBe(model);
        expect(entry).toBe(bundled);
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(radio.current).toBe(simulatorSection);
        expect(store.launch?.model).toBe(model);
        expect(store.launch?.id).toBe(bundled.id);
        expect(radio.error).toBe("");
        expect(radio.busy).toBe("");
        expect(write).not.toHaveBeenCalled();
        expect(picker).not.toHaveBeenCalled();
        expect(connect).not.toHaveBeenCalled();
    });

    it("keeps a connected GX12 and its pending SD changes untouched when installing a TX16S widget", async () => {
        const { store, radio, write } = setup();
        const card = await Card.open({ name: "Mounted" } as Parameters<typeof Card.open>[0]);
        vi.spyOn(card, "read").mockResolvedValue(null);
        const put = vi.spyOn(card, "put").mockRejectedValue(Error("Unexpected SD mutation"));
        const permission = vi.spyOn(card, "permission").mockRejectedValue(Error("Unexpected permission request"));
        radio.disk = card;
        radio.choose("GX12");
        await radio.queue([{ path: "SOUNDS/cn/hello.wav", data: new Blob(["test"]) }]);
        const pending = [...radio.changes];
        expect(radio.live).toBe(true);
        expect(pending.length).toBeGreaterThan(0);
        install.mockResolvedValue(widget);
        await store.installToSimulator(bundled, "tx16s");
        expect(install).toHaveBeenCalledOnce();
        expect(install.mock.calls[0][0]).toBe("tx16s");
        expect(radio.disk).toBe(card);
        expect(radio.model).toBe("GX12");
        expect(radio.screen).toBe("128x64");
        expect(radio.changes).toEqual(pending);
        expect(write).not.toHaveBeenCalled();
        expect(put).not.toHaveBeenCalled();
        expect(permission).not.toHaveBeenCalled();
        expect(store.review).toBeUndefined();
    });

    it("rejects a substituted catalog item even if it claims a trusted id and version", async () => {
        const { store, radio } = setup();
        const substituted = { ...bundled, variants: [{ ...telemetry, files: [] }] };
        await store.installToSimulator(substituted, "gx12");
        expect(install).not.toHaveBeenCalled();
        expect(radio.error).toBeTruthy();
        expect(radio.current).toBe(shopSection);
        expect(store.launch).toBeFalsy();
    });

    it("stays in the shop after a failed write or a declined replacement, then allows another attempt", async () => {
        const { store, radio } = setup();
        install.mockRejectedValueOnce(Error("卡已占用")).mockRejectedValueOnce(new DOMException("取消", "AbortError"));
        await store.installToSimulator(bundled, "tx16s");
        expect(radio.error).toContain("卡已占用");
        expect(radio.busy).toBe("");
        expect(radio.current).toBe(shopSection);
        expect(store.launch).toBeFalsy();
        await store.installToSimulator(bundled, "tx16s");
        expect(radio.error).toBe("");
        expect(radio.current).toBe(shopSection);
        expect(store.launch).toBeFalsy();
        install.mockResolvedValue(telemetry);
        await store.installToSimulator(bundled, "gx12");
        expect(store.launch?.model).toBe("gx12");
        expect(radio.current).toBe(simulatorSection);
    });

    it("admits only one install and never redirects a user who left the shop before completion", async () => {
        const { store, radio } = setup();
        let finish!: () => void;
        install.mockResolvedValue(telemetry).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finish = () => resolve(widget);
                }),
        );
        const first = store.installToSimulator(bundled, "tx16s");
        await vi.waitFor(() => expect(install).toHaveBeenCalledOnce());
        expect(radio.busy).toBeTruthy();
        const report = install.mock.calls[0][3];
        report("写入模拟器", 40);
        expect(radio.busy).toContain("写入模拟器");
        expect(radio.percent).toBe(40);
        const second = store.installToSimulator(bundled, "gx12");
        store.leave();
        radio.current = 0;
        expect(install.mock.calls[0][2].aborted).toBe(true);
        report("已过期", 90);
        expect(radio.busy).not.toContain("已过期");
        finish();
        await Promise.all([first, second]);
        expect(install).toHaveBeenCalledOnce();
        expect(store.launch).toBeFalsy();
        expect(radio.current).toBe(0);
        expect(radio.busy).toBe("");
    });
});
