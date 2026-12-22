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
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { effectScope } from "vue";
import { useGxSerial } from "@/composables/useGxSerial";

class TestPort extends EventTarget {
    open = vi.fn(async () => {});
    lockedAtClose?: boolean;
    close = vi.fn(async () => {
        this.lockedAtClose = this.readable.locked;
    });
    cancel = vi.fn();
    controller!: ReadableStreamDefaultController<Uint8Array>;
    readable = new ReadableStream<Uint8Array>({
        start: (controller) => {
            this.controller = controller;
        },
        cancel: this.cancel,
    });
    get writable(): never {
        throw Error("Unexpected access to the output stream");
    }
}

function pendingResult<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((accept) => {
        resolve = accept;
    });
    return { promise, resolve };
}

function setup(available = true) {
    const requestPort = vi.fn<() => Promise<TestPort>>();
    const getPorts = vi.fn();
    vi.stubGlobal("navigator", available ? { serial: { requestPort, getPorts } } : {});
    const scope = effectScope();
    const onChunk = vi.fn<(text: string) => void>();
    const onClosed = vi.fn();
    const serial = scope.run(() => useGxSerial(onChunk, onClosed))!;
    onTestFinished(async () => {
        scope.stop();
        await serial.disconnect();
    });
    return { ...serial, scope, requestPort, getPorts, onChunk, onClosed };
}

afterEach(() => vi.unstubAllGlobals());

describe("GX12 Web Serial input", () => {
    it("only opens the chosen port at 115200, preserves split UTF-8 and releases the lock before closing", async () => {
        const serial = setup();
        const port = new TestPort();
        serial.requestPort.mockResolvedValue(port);
        expect(serial.supported).toBe(true);
        expect(serial.requestPort).not.toHaveBeenCalled();
        await Promise.all([serial.connect(), serial.connect()]);
        expect(serial.requestPort.mock.calls).toEqual([[]]);
        expect(serial.getPorts).not.toHaveBeenCalled();
        expect(port.open).toHaveBeenCalledExactlyOnceWith({ baudRate: 115200 });
        expect(serial.state.value).toBe("reading");
        const data = new TextEncoder().encode("GX12 摇杆\r\n");
        port.controller.enqueue(data.subarray(0, 6));
        port.controller.enqueue(data.subarray(6));
        await vi.waitFor(() => expect(serial.onChunk.mock.calls.flat().join("")).toBe("GX12 摇杆\r\n"));

        await Promise.all([serial.disconnect(), serial.disconnect()]);
        expect(serial.state.value).toBe("idle");
        expect(port.cancel).toHaveBeenCalledOnce();
        expect(port.close).toHaveBeenCalledOnce();
        expect(port.lockedAtClose).toBe(false);
        expect(serial.onClosed).toHaveBeenCalledOnce();
        expect(serial.error.value).toBe("");
    });

    it.each(["missing", "insecure", "policy"])(
        "keeps the picker closed when Web Serial is unavailable (%s)",
        async (kind) => {
            if (kind === "insecure") vi.stubGlobal("isSecureContext", false);
            if (kind === "policy") vi.stubGlobal("document", { featurePolicy: { allowsFeature: () => false } });
            const serial = setup(kind !== "missing");
            expect(serial.supported).toBe(false);
            await serial.connect();
            expect(serial.requestPort).not.toHaveBeenCalled();
            expect(serial.state.value).toBe("idle");
            expect(serial.error.value).toBeTruthy();
        },
    );

    it("distinguishes picker cancellation from permission denial and a port already in use", async () => {
        const serial = setup();
        const busy = new TestPort();
        busy.open.mockRejectedValue(new DOMException("", "InvalidStateError"));
        serial.requestPort
            .mockRejectedValueOnce(new DOMException("", "NotFoundError"))
            .mockRejectedValueOnce(new DOMException("", "SecurityError"))
            .mockResolvedValueOnce(busy);
        await serial.connect();
        expect(serial.state.value).toBe("idle");
        expect(serial.error.value).toBe("");
        await serial.connect();
        expect(serial.error.value).toContain("权限");
        await serial.connect();
        expect(serial.error.value).toContain("占用");
        expect(busy.close).not.toHaveBeenCalled();
        expect(serial.onClosed).not.toHaveBeenCalled();
    });

    it("ignores a stale selection even after a new port is reading", async () => {
        const serial = setup();
        const first = new TestPort();
        const second = new TestPort();
        const selection = pendingResult<TestPort>();
        serial.requestPort.mockReturnValueOnce(selection.promise).mockResolvedValueOnce(second);
        const pending = serial.connect();
        expect(serial.state.value).toBe("opening");
        await serial.disconnect();
        await serial.connect();
        selection.resolve(first);
        await pending;
        expect(first.open).not.toHaveBeenCalled();
        expect(serial.state.value).toBe("reading");
        expect(second.readable.locked).toBe(true);
    });

    it("waits for a pending open to finish before releasing the port without starting a reader", async () => {
        const serial = setup();
        const port = new TestPort();
        const opening = pendingResult<void>();
        port.open.mockReturnValue(opening.promise);
        serial.requestPort.mockResolvedValue(port);
        const pending = serial.connect();
        await vi.waitFor(() => expect(port.open).toHaveBeenCalledOnce());
        const closing = serial.disconnect();
        await serial.connect();
        expect(serial.state.value).toBe("closing");
        expect(serial.requestPort).toHaveBeenCalledOnce();
        expect(port.close).not.toHaveBeenCalled();
        opening.resolve();
        await Promise.all([pending, closing]);
        expect(port.close).toHaveBeenCalledOnce();
        expect(port.cancel).not.toHaveBeenCalled();
        expect(serial.state.value).toBe("idle");
        expect(serial.onClosed).not.toHaveBeenCalled();
    });

    it.each(["unplug", "end", "error"])("releases on %s and allows a new user selection", async (reason) => {
        const serial = setup();
        const port = new TestPort();
        const next = new TestPort();
        serial.requestPort.mockResolvedValueOnce(port).mockResolvedValueOnce(next);
        await serial.connect();
        if (reason === "unplug") port.dispatchEvent(new Event("disconnect"));
        if (reason === "end") port.controller.close();
        if (reason === "error") port.controller.error(new Error("USB read failed"));
        await vi.waitFor(() => expect(serial.state.value).toBe("idle"));
        expect(port.readable.locked).toBe(false);
        expect(port.close).toHaveBeenCalledOnce();
        expect(serial.error.value).toBeTruthy();
        expect(serial.onClosed).toHaveBeenCalledOnce();
        await serial.connect();
        port.dispatchEvent(new Event("disconnect"));
        expect(serial.state.value).toBe("reading");
        expect(serial.error.value).toBe("");
        expect(serial.requestPort).toHaveBeenCalledTimes(2);
    });

    it("reports a failed close without leaving the connection stuck", async () => {
        const serial = setup();
        const port = new TestPort();
        port.close.mockRejectedValue(new Error("USB disconnected"));
        serial.requestPort.mockResolvedValue(port);
        await serial.connect();
        await serial.disconnect();
        expect(serial.state.value).toBe("idle");
        expect(serial.error.value).toContain("关闭");
        expect(serial.onClosed).toHaveBeenCalledOnce();
    });

    it("ignores the picker after its owner unmounts", async () => {
        const serial = setup();
        const port = new TestPort();
        serial.requestPort.mockResolvedValue(port);
        const pending = serial.connect();
        serial.scope.stop();
        await pending;
        expect(port.open).not.toHaveBeenCalled();
        expect(serial.onClosed).not.toHaveBeenCalled();
    });

    it("drops queued data on unmount, closes once and rejects further connection attempts", async () => {
        const serial = setup();
        const port = new TestPort();
        serial.requestPort.mockResolvedValue(port);
        await serial.connect();
        port.controller.enqueue(new Uint8Array([65]));
        serial.scope.stop();
        await vi.waitFor(() => expect(serial.state.value).toBe("idle"));
        await serial.connect();
        expect(serial.requestPort).toHaveBeenCalledOnce();
        expect(port.close).toHaveBeenCalledOnce();
        expect(serial.onClosed).toHaveBeenCalledOnce();
        expect(serial.onChunk).not.toHaveBeenCalled();
    });
});
