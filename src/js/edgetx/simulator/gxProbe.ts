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

import { keys, type RadioKey } from "./radio";

export interface ProbeFrame {
    time: number;
    event: number;
    axes: (number | null)[];
    switches: (number | null)[];
}

export interface RemoteControls {
    sticks: number[];
    switches: (number | null)[];
}

export function parseProbeFrame(line: string): ProbeFrame | null {
    const data = line.trim().split(",");
    if (data.length !== 15 || data[0] !== "GX" || !/^\d{1,10}$/.test(data[1]) || !/^\d{1,5}$/.test(data[2]))
        return null;
    const time = Number(data[1]);
    const event = Number(data[2]);
    if (time > 0xffffffff || event > 65535) return null;
    const fields = data.slice(3).map((s) => (s === "-" ? null : /^-?\d{1,4}(?:\.\d+)?$/.test(s) ? Number(s) : NaN));
    if (fields.some((v) => v !== null && (!Number.isFinite(v) || Math.abs(v) > 2048))) return null;
    return {
        time,
        event,
        axes: fields.slice(0, 4),
        switches: fields.slice(4).map((v) => (v === null ? null : Math.abs(v) < 512 ? 0 : Math.sign(v))),
    };
}

export function probeDecoder(emit: (frame: ProbeFrame) => void) {
    let tail = "";
    let dropping = false;
    return (chunk: string) => {
        for (const part of chunk.split(/(?<=\n)/)) {
            if (tail.length + part.length > 256) dropping = true;
            if (!dropping) tail += part;
            if (part.endsWith("\n")) {
                const frame = dropping ? null : parseProbeFrame(tail);
                tail = "";
                dropping = false;
                if (frame) emit(frame);
            }
        }
    };
}

// Lua returns logical Rud/Ele/Thr/Ail. Firmware ADC order is left X/Y, right Y/X.
export function probeControls(frame: ProbeFrame, mode: number): RemoteControls | undefined {
    const { axes, switches } = frame;
    if (axes.some((v) => v === null)) return;
    const [rud, ele, thr, ail] = axes.map((v) => Math.max(0, Math.min(4096, Math.round(2048 + 2 * Number(v)))));
    const left = mode === 2 || mode === 4;
    return { sticks: [mode > 2 ? ail : rud, left ? thr : ele, left ? ele : thr, mode > 2 ? rud : ail], switches };
}

const keyById = new Map<number, RadioKey>(Object.entries(keys).map(([key, id]) => [id, key as RadioKey]));
export function probeEvent(code: number) {
    if (!Number.isInteger(code)) return;
    if (code === 0x1003 || code === 0x1004) return { kind: "wheel" as const, steps: code === 0x1003 ? -1 : 1 };
    if (code < 0 || code > 255) return;
    const key = keyById.get(code & 31);
    if (!key) return;
    const kind = ({ 32: "up", 64: "repeat", 96: "down", 128: "long" } as const)[code & 224];
    if (kind) return { key, kind };
}
