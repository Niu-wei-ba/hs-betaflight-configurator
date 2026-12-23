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

export const keys = { RTN: 1, ENT: 2, "PAGE−": 3, "PAGE+": 4, MDL: 11, TELE: 12, SYS: 13 } as const;
export type RadioKey = keyof typeof keys;
export type LuaKind = "TOOLS" | "TELEMETRY";

export function stickMode(yaml: string | null) {
    const value = yaml?.match(/^stickMode:[ \t]*([0-3])[ \t]*$/m)?.[1];
    return Number(value ?? 0) + 1;
}

export function luaPath(name: string, kind: LuaKind, model: RadioModel = "gx12") {
    if (model === "tx16s") {
        if (kind !== "TOOLS" || !/^[a-z0-9_-](?:[a-z0-9_ -]{0,30}[a-z0-9_-])?\.lua$/i.test(name)) {
            throw Error("彩屏工具名请用 1 至 32 个英文字母、数字、下划线或短横线，中间可含空格，扩展名为 .lua。");
        }
    } else if (!["TOOLS", "TELEMETRY"].includes(kind) || !/^[a-z0-9_-]{1,6}\.lua$/i.test(name)) {
        throw Error("文件名请用 1 至 6 个英文字母、数字、下划线或短横线，扩展名为 .lua。");
    }
    return `/SCRIPTS/${kind}/${name.slice(0, -4)}.lua`;
}

// GX12 stores a vertical strip of eight pixels in each byte. The CSS backlight shows through zero bits.
export function decodeLcd(frame: Uint8Array, pixels: Uint8ClampedArray) {
    if (frame.length !== 1024 || pixels.length !== 32768) throw RangeError("GX12 屏幕数据长度不匹配");
    pixels.fill(0);
    for (let i = 0; i < 8192; i++) {
        const byte = frame[(i >> 10) * 128 + (i & 127)];
        if (byte & (1 << ((i >> 7) & 7))) pixels[i * 4 + 3] = 255;
    }
}

export const radios = {
    tx16s: { label: "TX16S", width: 480, height: 272, depth: 16, inputs: 13, switches: 10 },
    gx12: { label: "GX12", width: 128, height: 64, depth: 1, inputs: 8, switches: 14 },
} as const;
export type RadioModel = keyof typeof radios;

const modelPreference = "edgetx-simulator-model";

export function preferredRadio(): RadioModel {
    const params = new URLSearchParams(location.search);
    const radio = params.get("radio");
    if (radio === "gx12" || radio === "tx16s") return radio;
    try {
        return localStorage.getItem(modelPreference) === "gx12" ? "gx12" : "tx16s";
    } catch {
        return "tx16s";
    }
}

export function rememberRadio(model: RadioModel) {
    try {
        localStorage.setItem(modelPreference, model);
    } catch {
        // Site storage policies can disable preferences independently of OPFS.
    }
}

export function decodeColorLcd(frame: Uint8Array, pixels: Uint8ClampedArray) {
    const count = radios.tx16s.width * radios.tx16s.height;
    if (frame.length !== count * 2 || pixels.length !== count * 4) throw RangeError("TX16S 屏幕数据长度不匹配");
    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    for (let i = 0; i < count; i++) {
        const rgb565 = view.getUint16(i * 2, true);
        pixels[i * 4] = (rgb565 >> 11) << 3;
        pixels[i * 4 + 1] = ((rgb565 >> 5) & 63) << 2;
        pixels[i * 4 + 2] = (rgb565 & 31) << 3;
        pixels[i * 4 + 3] = 255;
    }
}

export function touchPoint(rect: Pick<DOMRect, "left" | "top" | "width" | "height">, clientX: number, clientY: number) {
    const { width, height } = radios.tx16s;
    return {
        x: Math.max(0, Math.min(width - 1, Math.floor(((clientX - rect.left) * width) / rect.width))),
        y: Math.max(0, Math.min(height - 1, Math.floor(((clientY - rect.top) * height) / rect.height))),
    };
}
