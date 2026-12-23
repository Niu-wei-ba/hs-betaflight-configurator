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

import { key, namePart } from "./filesystem";
import communityLabels from "./communityLabels.json";
import labels from "./voiceLabels.json";

// Relative paths distinguish script prompts from radio prompts with the same filename.
// Source: https://github.com/EdgeTX/edgetx-sdcard-sounds/tree/v2.12.3/voices
const voiceLabels = new Map(Object.entries(labels));
const chineseTracks = new Map(Object.entries(communityLabels));
export function voiceLabel(path: string) {
    const id = key(path)
        .replace(/^sounds\/[^/]*\//, "")
        .replace(/\.wav$/, "");
    return (
        (key(path).startsWith("sounds/cn/") ? chineseTracks.get(id) : undefined) ??
        voiceLabels.get(id) ??
        (id.startsWith("system/")
            ? "其他系统提示"
            : id.startsWith("scripts/")
              ? "其他脚本语音"
              : id.includes("/")
                ? "模型专属语音"
                : "自定义音轨")
    );
}
export function track(name: string) {
    const stem = namePart(name).replace(/\.wav$/i, "");
    if (!/^[a-z0-9_-]{1,6}$/i.test(stem)) throw Error("自定义音轨名称限 1–6 个英文字母、数字、短横线或下划线");
    return `${stem}.wav`;
}
export function encode(samples: Float32Array, rate: number, volume: number, fadeIn: number, fadeOut: number) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buf);
    function ascii(offset: number, s: string) {
        for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    }
    ascii(0, "RIFF");
    view.setUint32(4, buf.byteLength - 8, true);
    ascii(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    ascii(36, "data");
    view.setUint32(40, samples.length * 2, true);
    let peak = 0,
        clipped = false;
    for (const x of samples) peak = Math.max(peak, Math.abs(x));
    const gain = (volume / 100) * (peak > 0 ? 0.95 / peak : 1);
    for (let i = 0; i < samples.length; i++) {
        const value =
            samples[i] *
            gain *
            Math.min(
                1,
                fadeIn > 0 ? (i * 1000) / (rate * fadeIn) : 1,
                fadeOut > 0 ? ((samples.length - 1 - i) * 1000) / (rate * fadeOut) : 1,
            );
        if (Math.abs(value) > 1) clipped = true;
        view.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true);
    }
    return { blob: new Blob([buf], { type: "audio/wav" }), clipped };
}
export async function decode(f: Blob) {
    if (f.size > 64 * 1024 * 1024) throw Error("单个音频不能超过 64 MB");
    const ctx = new OfflineAudioContext(1, 1, 48000);
    return ctx.decodeAudioData(await f.arrayBuffer());
}
export async function convert(
    source: AudioBuffer,
    p: {
        start: number;
        end: number;
        rate: number;
        volume: number;
        fadeIn: number;
        fadeOut: number;
    },
) {
    if (!(
        p.end > p.start &&
        p.start >= 0 &&
        p.end <= source.duration + 0.001 &&
        p.volume >= 0 &&
        p.volume <= 300 &&
        p.fadeIn >= 0 &&
        p.fadeOut >= 0
    ))
        throw Error("请检查裁剪范围、音量和淡入淡出时间");
    const seconds = p.end - p.start;
    const ctx = new OfflineAudioContext(1, Math.max(1, Math.round(seconds * p.rate)), p.rate);
    const node = ctx.createBufferSource();
    node.buffer = source;
    node.connect(ctx.destination);
    node.start(0, p.start, seconds);
    const output = await ctx.startRendering();
    return encode(output.getChannelData(0), p.rate, p.volume, p.fadeIn, p.fadeOut);
}
