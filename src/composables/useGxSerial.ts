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

import { onScopeDispose, ref } from "vue";
import type { WebSerialPort } from "@/js/protocols/WebSerial";

type State = "idle" | "opening" | "reading" | "closing";
interface Session {
    port?: WebSerialPort;
    opening?: Promise<void>;
    reader?: ReadableStreamDefaultReader<Uint8Array>;
    closing?: Promise<void>;
}

interface SerialPicker {
    requestPort(): Promise<WebSerialPort>;
}

function picker(): SerialPicker | undefined {
    try {
        const policy = (globalThis.document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } })
            ?.featurePolicy;
        if (globalThis.isSecureContext === false || policy?.allowsFeature("serial") === false) return;
        const serial = (navigator as Navigator & { serial?: SerialPicker }).serial;
        if (typeof serial?.requestPort === "function") return serial;
    } catch {
        return;
    }
}

export function useGxSerial(onChunk: (text: string) => void, onClosed: () => void) {
    const serial = picker();
    const state = ref<State>("idle");
    const error = ref("");
    let current: Session | undefined;
    let disposed = false;

    function unplugged() {
        if (!current || current.closing) return;
        error.value = "遥控器串口已断开，请重新连接。";
        void disconnect();
    }

    async function release({ port, opening, reader }: Session) {
        try {
            port?.removeEventListener("disconnect", unplugged);
            if (!port || !opening) return;
            try {
                await opening;
            } catch {
                // A failed open may mean another tab owns the port. Never close it.
                return;
            }
            if (reader) {
                try {
                    await reader.cancel();
                } catch {
                    // A disconnected device may already have errored the stream.
                } finally {
                    reader.releaseLock();
                }
            }
            await port.close();
        } catch {
            error.value ||= "无法关闭串口，请重新插拔遥控器。";
        } finally {
            current = undefined;
            state.value = "idle";
            if (reader) onClosed();
        }
    }

    function disconnect(): Promise<void> {
        if (!current) return Promise.resolve();
        const session = current;
        if (!session.closing) {
            session.closing = Promise.resolve().then(() => release(session));
            state.value = "closing";
        }
        return session.closing;
    }

    async function read(session: Session, reader: ReadableStreamDefaultReader<Uint8Array>) {
        const decoder = new TextDecoder();
        try {
            while (!session.closing) {
                const { done, value } = await reader.read();
                if (session.closing) return;
                if (done) break;
                const text = decoder.decode(value, { stream: true });
                if (text) onChunk(text);
            }
        } catch {
            if (!session.closing) error.value = "串口读取失败，请检查连接。";
        }
        if (!session.closing) {
            error.value ||= "遥控器串口已断开，请重新连接。";
            await disconnect();
        }
    }

    async function connect() {
        if (disposed || current) return;
        if (!serial) {
            error.value = "当前页面无法使用串口，请用桌面版 Chrome 或 Edge 打开 HTTPS 或本机页面。";
            return;
        }
        const session: Session = {};
        current = session;
        error.value = "";
        state.value = "opening";
        try {
            // A picker cannot be aborted. Ignore a late selection after closing or reconnecting.
            const port = await serial.requestPort();
            if (session !== current || session.closing) return;
            session.port = port;
            port.addEventListener("disconnect", unplugged);
            session.opening = port.open({ baudRate: 115200 });
            await session.opening;
            if (session.closing) return;
            session.reader = port.readable.getReader();
            state.value = "reading";
            void read(session, session.reader);
        } catch (cause) {
            if (session !== current || session.closing) return;
            const name = cause instanceof Error ? cause.name : "";
            if (name === "SecurityError" || name === "NotAllowedError") {
                error.value = "串口访问未获授权，请检查浏览器权限。";
            } else if (session.port || (name !== "NotFoundError" && name !== "AbortError")) {
                error.value = "无法打开串口，请检查 USB 连接并关闭占用串口的程序。";
            }
            await disconnect();
        }
    }

    onScopeDispose(() => {
        disposed = true;
        void disconnect();
    });

    return { supported: !!serial, state, error, connect, disconnect };
}
