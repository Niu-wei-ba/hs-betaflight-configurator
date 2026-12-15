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

import { parse } from "yaml";
import { key, leaf, join, walk, type Disk, type Entry } from "./filesystem";

export const profiles: Record<string, string[]> = {
    "480x320": ["T15 Pro", "TX15", "T15", "PL18"],
    "480x272": ["TX16S", "TX16S MKII", "T16", "T18"],
    "800x480": ["TX16S MK3"],
    "320x480": ["EL18", "NV14"],
    "320x240": ["PA01"],
    "128x64": ["GX12", "Pocket", "Boxer", "TX12"],
    "212x64": ["X9D+ 2019"],
};
export const color = (screen: string) => !!profiles[screen] && !screen.endsWith("x64");
function canonicalModel(name: string) {
    const simplify = (s: string) =>
        s
            .toLowerCase()
            .replace(/^(jumper|radiomaster|flysky|frsky)\s*/, "")
            .replace(/[-_ ]/g, "");
    return (
        Object.values(profiles)
            .flat()
            .find((n) => simplify(n) === simplify(name.trim())) ?? ""
    );
}
export function screenOf(name: string) {
    const model = canonicalModel(name);
    return Object.keys(profiles).find((p) => profiles[p].includes(model)) ?? "";
}
export function background(theme: string, screen: string, entries: Entry[]) {
    const base = `THEMES/${nameForTheme(theme)}/`;
    const specific = `${base}background_${screen}.png`;
    for (const path of [specific, `${base}background.png`]) {
        const e = entries.find((f) => key(f.path) === key(path) && !f.dir);
        if (e) return e.path;
    }
    return specific;
}
function nameForTheme(name: string) {
    if (!name || name.includes("/") || name.includes("\\")) throw Error("请选择主题");
    return name;
}
export function wavInfo(view: DataView, fileSize = view.byteLength) {
    const text = (i: number) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + i, 4));
    if (view.byteLength < 44 || text(0) !== "RIFF" || text(8) !== "WAVE") return;
    const end = view.getUint32(4, true) + 8;
    if (end > fileSize) return;
    let format: { rate: number; bits: number; channels: number; codec: number; valid: boolean } | undefined;
    for (let i = 12; i + 8 <= view.byteLength;) {
        const n = view.getUint32(i + 4, true);
        if (i + 8 + n > end) return;
        if (text(i) === "data" && format && n && n % (format.bits / 8) === 0) return format;
        if (text(i) === "fmt " && n >= 16 && i + 24 <= view.byteLength) {
            const codec = view.getUint16(i + 8, true),
                channels = view.getUint16(i + 10, true),
                rate = view.getUint32(i + 12, true),
                bits = view.getUint16(i + 22, true);
            format = {
                rate,
                bits,
                channels,
                codec,
                valid: codec === 1 && channels === 1 && [8000, 16000, 32000].includes(rate) && [8, 16].includes(bits),
            };
        }
        i += 8 + n + (n % 2);
    }
}
export function pngSize(v: DataView) {
    if (
        v.byteLength < 24 ||
        v.getUint32(0) !== 0x89504e47 ||
        v.getUint32(4) !== 0x0d0a1a0a ||
        v.getUint32(8) !== 13 ||
        v.getUint32(12) !== 0x49484452 ||
        !v.getUint32(16) ||
        !v.getUint32(20)
    )
        return "";
    return `${v.getUint32(16)}x${v.getUint32(20)}`;
}
export async function metadata(data: Blob) {
    if (data.size > 512 * 1024) throw Error("配置过大");
    const obj: unknown = parse(await data.text(), { maxAliasCount: 0, schema: "core" });
    if (typeof obj !== "object" || !obj || Array.isArray(obj)) throw Error("配置格式异常");
    return obj as Record<string, unknown>;
}
export type Theme = {
    folder: string;
    name: string;
    author: string;
    info: string;
    palette: string[];
    sizes: string[];
    preview: string;
};
export async function themeInfo(disk: Disk, folder: string, entries: Entry[]): Promise<Theme> {
    const files = entries.filter((e) => key(e.path).startsWith(`themes/${key(folder)}/`) && !e.dir);
    const config = files.find((e) => key(leaf(e.path)) === "theme.yml");
    const source = config ? await disk.read(config.path) : null;
    const obj = source instanceof Blob ? await metadata(source) : {};
    const summary = obj.summary as Record<string, string> | undefined;
    const colors = Object.values(obj.colors ?? {}).filter(
        (v): v is number => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 16777215,
    );
    return {
        folder,
        name: String(summary?.name || (key(folder) === "edgetx" ? "EdgeTX Default" : folder)),
        author: String(summary?.author ?? ""),
        info: String(summary?.info ?? ""),
        palette: colors.map((v) => `#${v.toString(16).padStart(6, "0")}`),
        sizes: files.flatMap((e) => /background_(\d+x\d+)\.png$/i.exec(e.path)?.[1] ?? []),
        preview:
            (
                files.find((e) => /\/screenshot1\.png$/i.test(e.path)) ??
                files.find((e) => /\/background.*\.png$/i.test(e.path))
            )?.path ?? "",
    };
}
export const releaseOK = (v: string) => /^2\.(10|11|12)(\.\d+)?$/.test(v);
export const resources = ["SOUNDS", "IMAGES", "THEMES"];
export async function scan(disk: Disk, report?: (title: string, i: number, total: number) => void) {
    const root = disk.scope ? [{ path: disk.scope, dir: true, size: 0 }] : await disk.list("");
    const find = (p: string) => root.find((f) => key(f.path) === key(p));
    const entries = [...root];
    const warnings: string[] = [];
    for (const r of resources) {
        const e = find(r);
        if (e?.dir) entries.push(...(await walk(disk, e.path)));
    }
    const versionFile = find("edgetx.sdcard.version");
    const ver = versionFile ? await disk.read(versionFile.path) : null;
    const version = ver instanceof Blob ? (await ver.slice(0, 64).text()).trim() : "";
    const known = !!version || ["RADIO", "MODELS", ...resources].filter((x) => find(x)?.dir).length >= 2;
    const folders = (r: string) =>
        entries
            .filter((e) => e.dir && key(e.path.split("/")[0]) === key(r) && e.path.split("/").length === 2)
            .map((e) => leaf(e.path));
    const languages = folders("SOUNDS");
    const themes: Theme[] = [];
    for (const name of folders("THEMES")) {
        try {
            themes.push(await themeInfo(disk, name, entries));
        } catch {
            warnings.push(`${name} 主题配置无法读取`);
        }
    }
    let model = "",
        language = "",
        theme = "";
    if (find("RADIO")?.dir) {
        const radio = (await disk.list(find("RADIO")!.path)).find((e) => /^radio\.ya?ml$/i.test(leaf(e.path)));
        if (radio)
            try {
                const raw = await disk.read(radio.path);
                if (raw instanceof Blob) {
                    const cfg = await metadata(raw);
                    model = canonicalModel(String(cfg.board ?? "")) || canonicalModel(String(cfg.radioType ?? ""));
                    language =
                        languages.find((v) => key(v) === key(String(cfg.ttsLanguage ?? cfg.voiceLanguage))) ?? "";
                    theme =
                        themes.find((t) =>
                            [t.folder, t.name].includes(String(cfg.selectedTheme ?? cfg.themeName ?? cfg.theme)),
                        )?.folder ?? "";
                }
            } catch {
                warnings.push("无法识别遥控器设置，请手动确认。");
            }
    }
    const sizes = new Set<string>();
    const images = entries.filter((e) => !e.dir && /^(IMAGES\/|THEMES\/[^/]+\/background).*\.png$/i.test(e.path));
    for (const e of images) {
        const f = await disk.read(e.path);
        if (!(f instanceof Blob)) continue;
        const size = pngSize(new DataView(await f.slice(0, 24).arrayBuffer()));
        if (!size || (/background_(\d+x\d+)\.png$/i.exec(e.path)?.[1] ?? size) !== size)
            warnings.push(`图片尺寸异常 ${e.path}`);
        if (color(size) && /\/(background|splash|shutdown)\.png$/i.test(e.path)) sizes.add(size);
    }
    const audio = entries.filter((e) => !e.dir && /^SOUNDS\/.*\.wav$/i.test(e.path));
    for (let i = 0; i < audio.length; i += 10) {
        report?.("检查语音", i, audio.length);
        await Promise.all(
            audio.slice(i, i + 10).map(async (e) => {
                const f = await disk.read(e.path);
                if (f instanceof Blob && !wavInfo(new DataView(await f.slice(0, 4096).arrayBuffer()), f.size)?.valid)
                    warnings.push(`音频格式异常 ${e.path}`);
            }),
        );
    }
    for (const l of languages)
        if (!audio.some((e) => key(e.path) === key(join(`SOUNDS/${l}`, "SYSTEM/hello.wav"))))
            warnings.push(`${l} 缺少开机语音`);
    if (screenOf(model)) sizes.add(screenOf(model));
    if (sizes.size > 1) warnings.push("屏幕规格存在冲突，请手动选择。");
    return {
        known,
        model,
        language,
        theme,
        version,
        entries,
        languages,
        themes,
        warnings,
        audio,
        images,
        conflict: sizes.size > 1,
        hint: sizes.size === 1 ? [...sizes][0] : "",
    };
}
