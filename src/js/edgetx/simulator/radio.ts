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

export function luaPath(name: string, kind: LuaKind) {
    if (!["TOOLS", "TELEMETRY"].includes(kind) || !/^[a-z0-9_-]{1,6}\.lua$/i.test(name)) {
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
