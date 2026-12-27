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

import { key, leaf, checkPath, hash, type Disk, type Edit, type Entry } from "./filesystem";
import { readVoiceConfig, type VoiceEntry } from "./voiceCodec";
import { voiceBoard } from "./voiceBoards";
import { voiceHardware } from "./voiceHardware";
import { wavInfo } from "./profiles";
import { voiceLabel } from "./audio";
import type { Change } from "./changes";

export const GLOBAL = "global";
export interface VoiceScope {
    id: string;
    path: string;
    title: string;
    name: string;
    text: string;
    before: string;
    entries: VoiceEntry[];
    free: number[];
    hardware: ReturnType<typeof voiceHardware>;
}

export interface VoiceCard {
    global: VoiceScope;
    models: VoiceScope[];
    active: string;
    language: string;
    folder: string;
    unavailable: string[];
}

type Progress = (title: string, done: number, total: number) => void;

function unique(entries: Entry[], pattern: RegExp, dir: boolean) {
    const found = entries.filter((e) => e.dir === dir && pattern.test(leaf(e.path)));
    if (found.length > 1) throw Error("存在同名文件或目录，请先检查 SD 卡");
    return found[0]?.path;
}

async function readFile(disk: Disk, path: string, pending: Change[], global: boolean, restoring: boolean) {
    const edit = pending.find((c) => key(c.path) === key(path));
    const original = await disk.read(path);
    if (!(original instanceof Blob) || original.size > 512 * 1024) throw Error("配置文件缺失或过大");
    const before = (await hash(original))!;
    if (edit && ((!edit.voice && !restoring) || edit.before !== before))
        throw Error("配置有其他修改，请先处理待修改清单并重新扫描");
    const blob = edit ? edit.data : original;
    if (!(blob instanceof Blob)) throw Error("无法读取配置");
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await blob.arrayBuffer());
    return { path, text, before, ...readVoiceConfig(text, global) };
}

export async function readVoiceCard(
    disk: Disk,
    pending: Change[] = [],
    progress?: Progress,
    restoring = false,
): Promise<VoiceCard> {
    const missing = "请选择包含 RADIO、MODELS 和 SOUNDS 的 SD 卡根目录或完整备份";
    if (disk.scope) throw Error(missing);
    const root = await disk.list("");
    const settings = unique(root, /^radio$/i, true);
    const modelsDir = unique(root, /^models$/i, true);
    const sounds = unique(root, /^sounds$/i, true);
    if (!settings || !modelsDir || !sounds) throw Error(missing);
    const path = unique(await disk.list(settings), /^radio\.yml$/i, false);
    if (!path) throw Error("缺少 RADIO/radio.yml，请重新选择 SD 卡根目录");
    const { data, ...radio } = await readFile(disk, path, pending, true, restoring);
    const hardware = voiceHardware(data);
    const language = String(data.ttsLanguage || data.voiceLanguage || "en");
    if (!/^[a-z]{2}$/i.test(language)) throw Error("无法识别遥控器语音语言");
    const folder = unique(await disk.list(sounds), new RegExp(`^${language}$`, "i"), true) || `${sounds}/${language}`;
    const global = { ...radio, id: GLOBAL, title: "全局", name: "全局", hardware };
    const numbered = !data.currModelFilename && Number.isInteger(data.currModel);
    const current = numbered
        ? `model${String(data.currModel).padStart(2, "0")}.yml`
        : String(data.currModelFilename || "");
    const files = (await disk.list(modelsDir)).filter(
        (e) =>
            !e.dir &&
            !leaf(e.path).startsWith(".") &&
            (numbered ? /^model[0-5]\d\.yml$/i.test(leaf(e.path)) : /^(?!labels\.yml$).+\.yml$/i.test(leaf(e.path))),
    );
    if (files.length > 512 || files.reduce((s, f) => s + f.size, 0) > 16 * 1024 * 1024)
        throw Error("模型数量或总大小超限");
    const models: VoiceScope[] = [];
    const unavailable: string[] = [];
    let active = "";
    const seen = new Set<string>();
    for (const [i, f] of files.entries()) {
        progress?.("读取模型", i + 1, files.length);
        const id = checkPath(f.path);
        if (seen.has(key(id))) throw Error(`模型文件重名，请核对 ${id}`);
        seen.add(key(id));
        try {
            const { data: modelData, ...model } = await readFile(disk, id, pending, false, restoring);
            const header = modelData.header;
            const version = typeof modelData.semver === "string" ? modelData.semver : "";
            const source = voiceBoard(hardware.board, version);
            const compatible = source.series === "2.8" && hardware.series === "2.9";
            if (
                !header ||
                typeof header !== "object" ||
                Array.isArray(header) ||
                (source.series !== hardware.series && !compatible)
            ) {
                throw Error("模型格式与遥控器不匹配，请先在遥控器上加载并保存");
            }
            const rawName = (header as Record<string, unknown>).name;
            const name = typeof rawName === "string" ? rawName.trim() : "";
            const title = name ? `${name} · ${leaf(id)}` : leaf(id);
            const hw = voiceHardware(data, modelData);
            models.push({ ...model, id, name, title, hardware: hw });
            if (key(leaf(id)) === key(current)) active = id;
        } catch (e) {
            unavailable.push(`${leaf(id)} · ${(e as Error).message}`);
        }
    }
    if (!models.length) throw Error(unavailable[0] || "未发现模型，请先在遥控器上创建并保存模型");
    return { global, models, active, language, folder, unavailable };
}

export function voiceScopes(card: VoiceCard) {
    return [card.global, ...card.models];
}

export function audioIndex(entries: Entry[], changes: Edit[]) {
    const index = new Map<string, string>();
    const folder = /^sounds\/[^/]+\/[^/]+$/i;
    for (const e of entries) {
        if (e.dir && folder.test(e.path)) index.set(key(e.path), e.path);
        else if (!e.dir && /\.wav$/i.test(e.path)) index.set(key(e.path), e.path);
    }
    for (const c of changes) {
        if (c.data === "dir" && folder.test(c.path)) index.set(key(c.path), c.path);
        else if (/\.wav$/i.test(c.path) || c.data === null) {
            if (c.data instanceof Blob) index.set(key(c.path), c.path);
            else index.delete(key(c.path));
        }
    }
    return index;
}
export const trackOf = (path: string) => leaf(path).replace(/\.wav$/i, "");
export function directTrack(card: VoiceCard, path: string) {
    return (
        key(path.slice(0, path.lastIndexOf("/"))) === key(card.folder) &&
        /^[\w-]+\.wav$/i.test(leaf(path)) &&
        trackOf(path).length <= card.global.hardware.maxName
    );
}
export function voiceOptions(card: VoiceCard, index: Map<string, string>) {
    return [...index.values()]
        .filter((path) => directTrack(card, path))
        .map((path) => ({ value: path, label: `${voiceLabel(path)} · ${leaf(path)}` }))
        .sort((a, b) => a.label.localeCompare(b.label, "zh-CN"));
}
export async function readAudio(disk: Disk, pending: Edit[], path: string) {
    if (!/^sounds\/.+\.wav$/i.test(checkPath(path))) throw Error("请选择 WAV 音频");
    const edit = pending.find((c) => key(c.path) === key(path));
    const blob = edit ? edit.data : await disk.read(path);
    if (!(blob instanceof Blob)) throw Error(`未找到音轨 ${path}`);
    return blob;
}
export function playableTrack(view: DataView, fileSize: number): boolean {
    // The radio's PCM decoder expects a leading fmt chunk and reads 16-bit samples.
    const info = wavInfo(view, fileSize);
    return (
        !!info?.valid &&
        info.bits === 16 &&
        view.getUint32(12) === 0x666d7420 &&
        view.getUint32(16, true) >= 16 &&
        view.getUint32(16, true) <= 255
    );
}
export async function validateAudio(blob: Blob, path: string) {
    if (!playableTrack(new DataView(await blob.slice(0, 4096).arrayBuffer()), blob.size))
        throw Error(`语音文件格式不兼容，请先在语音管理转换 · ${path}`);
}
export function freshTrack(card: VoiceCard, index: Map<string, string>, name = "") {
    const used = new Set(voiceScopes(card).flatMap((s) => s.entries.map((e) => key(e.track))));
    const preferred = trackOf(name)
        .replace(/[^\w-]/g, "")
        .slice(0, card.global.hardware.maxName);
    for (let i = 0; i <= 9999; i++) {
        const stem = (!i && preferred) || `vo${String(i).padStart(4, "0")}`;
        const path = `${card.folder}/${stem}.wav`;
        if (!index.has(key(path)) && !used.has(key(stem)) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem))
            return path;
    }
    throw Error("无法分配可用音轨名");
}
