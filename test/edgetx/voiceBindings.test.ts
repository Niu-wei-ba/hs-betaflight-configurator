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
import { createPinia, setActivePinia } from "pinia";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { encode } from "@/js/edgetx/audio";
import { apply, plan, restore, type Backup } from "@/js/edgetx/changes";
import { backupFiles, readBackup } from "@/js/edgetx/backup";
import { Imported, key, type Edit, type Disk, type Data } from "@/js/edgetx/filesystem";
import { readVoiceCard, playableTrack } from "@/js/edgetx/voiceCard";
import { validateVoiceChanges } from "@/js/edgetx/voiceChanges";
import { useRadio } from "@/stores/edgetx/device";
import { useVoiceBindings } from "@/stores/edgetx/voice";

vi.mock("@/stores/connection", () => ({ useConnectionStore: () => ({}) }));

const settings = "RADIO/radio.yml";
const first = "MODELS/model00.yml";
const second = "MODELS/model01.yml";
const yes = "SOUNDS/cn/armed.wav";
const no = "SOUNDS/cn/disarm.wav";
const bytes = (s: string) => new Blob([s]);
const wav = encode(new Float32Array(1024), 16000, 100, 0, 0).blob;
const config = `semver: 2.12.6
board: gx12
currModel: 0
ttsLanguage: "cn"
switchConfig:
   SB:
      type: 3POS
   SC:
      type: 3POS
   SG:
      type: TOGGLE
`;
const model = `semver: 2.12.6
header:
   name: "Test One"
customSwitches:
   SW1:
      type: 2POS
      group: 1
   SW2:
      type: 2POS
      group: 1
mixData:
 -
   destCh: 0
   srcRaw: "I0"
`;
const other = model.replace("Test One", "Test Two");
const original = `customFn:
   2:
      swtch: "SB2"
      func: PLAY_TRACK
      def: "armed,1,!1x"
`;

function drive(extra: Edit[]) {
    const fs = new Map<string, Edit>();
    const put = vi.fn(async (path: string, data: Data) => {
        if (data === null) fs.delete(key(path));
        else fs.set(key(path), { path, data });
    });
    for (const item of [
        { path: settings, data: bytes(config) },
        { path: first, data: bytes(model) },
        { path: second, data: bytes(other) },
        { path: yes, data: wav },
        { path: no, data: wav },
        ...extra,
    ])
        fs.set(key(item.path), item);
    const copy = () => new Imported([...fs.values()]);
    const disk: Disk = { name: "GX12", scope: "", put, list: (p) => copy().list(p), read: (p) => copy().read(p) };
    return { disk, put };
}

async function open(extra: Edit[] = []) {
    const { disk, put } = drive(extra);
    const r = useRadio();
    r.disk = disk;
    await r.run("加载", r.refresh);
    const v = useVoiceBindings();
    await v.load();
    expect(v.error).toBe("");
    expect(v.scope).toBe(first);
    expect(v.controlId).toBe("SB");
    const pending = async (path: string) => (r.changes.find((c) => c.path === path)?.data as Blob).text();
    const settle = async () => vi.waitFor(() => expect(v.ready).toBe(true), { interval: 5 });
    return { disk, put, r, v, pending, settle };
}

beforeEach(() => {
    setActivePinia(createPinia());
    vi.stubGlobal("window", {});
});
afterEach(() => {
    vi.unstubAllGlobals();
});

describe("voice binding transactions", () => {
    it("does not carry a pending unbind across a firmware change at the same model path", async () => {
        const oldRadio = config.replace("gx12", "boxer").replace("2.12.6", "2.8.5");
        const oldModel = `semver: 2.8.5\nheader:\n   name: "Old"\n${original.replace("armed,1,", "armed,")}`;
        const { v, r, put } = await open([
            { path: settings, data: bytes(oldRadio) },
            { path: first, data: bytes(oldModel) },
            { path: second, data: bytes(oldModel) },
        ]);
        v.set("SB2", { path: "" });
        await v.load();
        expect(v.dirty).toBe(true);
        await put(settings, bytes(oldRadio.replace("2.8.5", "2.9.4")));
        await v.load();
        expect(v.rows.find((row) => row.trigger === "SB2")?.path).toBe(yes);
        expect(await v.save()).toBe(false);
        expect(await v.quick("SB2", true, no)).toBe(false);
        expect(r.changes).toEqual([]);
        expect(v.staleLabels).toHaveLength(1);
        v.discardStale();
        expect(v.hasDrafts).toBe(false);
        expect(await v.quick("SB2", true, no)).toBe(true);
        const text = await (r.changes[0].data as Blob).text();
        expect(text).toContain("semver: 2.8.5");
        expect(text).toContain('"disarm,1x"');
    });

    it("resets replaced copy targets and pauses only drafts whose source changed", async () => {
        const { v, put } = await open([{ path: first, data: bytes(model + original) }]);
        v.set("SB2", { path: "" });
        v.copies = [second];
        await put(second, bytes(other.replace("Two", "Replacement")));
        await v.load();
        expect(v.copies).toEqual([]);
        expect(v.dirty).toBe(true);
        await put(first, bytes(other + original));
        await v.load();
        expect(v.staleLabels).toHaveLength(1);
        expect(await v.save()).toBe(false);
        v.discardStale();
        expect(v.rows.find((row) => row.trigger === "SB2")?.path).toBe(yes);
    });

    it("merges successive state edits and keeps drafts on other controls until disconnection", async () => {
        const { r, v, disk, put, pending, settle } = await open();
        v.controlId = "SG";
        v.set("SG2", { path: no });
        v.controlId = "SB";
        v.set("SB0", { path: yes });
        v.set("SB1", { path: no, startup: true });
        expect(await v.save(), r.error).toBe(true);
        await settle();
        expect(r.voiceDraft).toBe(true);
        expect(await pending(first)).toContain('"armed,1,!1x"');
        expect(await pending(first)).toContain('"disarm,1,1x"');
        v.set("SB0", { path: "" });
        expect(await v.save(), r.error).toBe(true);
        await settle();
        expect(await pending(first)).not.toContain("SB0");
        expect(await pending(first)).toContain("SB1");
        expect(r.changes).toHaveLength(1);
        expect(await ((await disk.read(first)) as Blob).text()).toBe(model);
        expect(put).not.toHaveBeenCalled();
        v.controlId = "SG";
        expect(v.rows[0].path).toBe(no);
        r.reset();
        expect(r.voiceDraft).toBe(false);
        expect(v.rows).toEqual([]);
    });

    it("prevents double announcements across global, local, inverted and automatic triggers", async () => {
        const { v, r } = await open([
            { path: first, data: bytes(model + original.replace("SB2", "!SB2")) },
            { path: "SOUNDS/cn/Test_Two/SB-down.wav", data: wav },
        ]);
        v.scope = "global";
        v.set("SB0", { path: yes });
        v.set("SB2", { path: no });
        expect(v.issues.join(" ")).toContain("Test One");
        expect(v.issues.join(" ")).toContain("SB-down.wav");
        expect(await v.save()).toBe(false);
        expect(r.changes).toEqual([]);
    });

    it("checks staged global functions against each model and respects opt-outs", async () => {
        const { v, r, settle, pending } = await open([{ path: second, data: bytes(`${other}noGlobalFunctions: 1\n`) }]);
        v.scope = "global";
        v.set("SB2", { path: yes });
        expect(await v.save(), r.error).toBe(true);
        await settle();
        expect(await pending(settings)).toMatch(/^checksum: \d+/);
        v.scope = first;
        v.set("SB2", { path: no });
        expect(v.issues.join()).toContain("全局");
        expect(await v.save()).toBe(false);
        v.reset();
        v.scope = second;
        v.set("SB2", { path: no });
        expect(await v.save(), r.error).toBe(true);
        await settle();
        expect((await r.checkedChanges()).map((c) => c.path).sort()).toEqual([second, settings].sort());
    });

    it("copies assigned rows only and rejects all targets when one has a different assignment", async () => {
        const { r, v, pending, settle } = await open([{ path: second, data: bytes(other + original) }]);
        v.set("SB2", { path: no });
        v.copies = [second];
        expect(v.issues.join()).toContain("Test Two");
        expect(await v.save()).toBe(false);
        expect(r.changes).toEqual([]);
        v.set("SB2", { path: "" });
        v.set("SB0", { path: no });
        expect(await v.save(), r.error).toBe(true);
        await settle();
        expect(await pending(second)).toContain('"armed,1,!1x"');
        expect(await pending(second)).toContain('"disarm,1,!1x"');
        expect(await pending(first)).not.toContain("SB2");
    });

    it("does not copy a programmable key to a different group", async () => {
        const { r, v } = await open([{ path: second, data: bytes(other.replace("group: 1", "group: 2")) }]);
        v.controlId = "SW1";
        v.set("SW12", { path: yes });
        v.copies = [second];
        expect(v.issues.join()).toContain("分组");
        expect(await v.save()).toBe(false);
        expect(r.changes).toEqual([]);
    });

    it("rechecks untouched models and fresh audio before applying a global change", async () => {
        const { v, r, put, settle } = await open();
        v.scope = "global";
        v.set("SB2", { path: yes });
        expect(await v.save(), r.error).toBe(true);
        await settle();
        await put(second, bytes(other + original));
        await expect(r.checkedChanges()).rejects.toThrow(/已更改/);
        await put(second, bytes(other));
        await put(yes, bytes("bad"));
        await expect(r.checkedChanges()).rejects.toThrow(/格式不兼容/);
        await put(yes, encode(new Float32Array([0.5, 0.1]), 16000, 100, 0, 0).blob);
        await expect(r.checkedChanges()).rejects.toThrow(/音轨内容已改变/);
        await put(yes, wav);
        await put("SOUNDS/cn/Test One/SB-down.wav", wav);
        await expect(r.checkedChanges()).rejects.toThrow(/自动播报/);
        await put("SOUNDS/cn/Test_One/unused.wav", wav);
        await expect(r.checkedChanges()).resolves.toEqual(r.changes);
    });

    it("rejects switches with a conflicting model announcement on a multi-position or latching button", async () => {
        const pots =
            "potsConfig:\n   P2:\n      type: multipos_switch\ncalib:\n   P2:\n      mid: 773\n      spanNeg: 5388\n      spanPos: 9758\n";
        const { v } = await open([
            { path: settings, data: bytes(config + pots) },
            { path: "SOUNDS/cn/Test One/S22.wav", data: wav },
            { path: "SOUNDS/cn/Test One/SW2-up.wav", data: wav },
        ]);
        v.controlId = "P2";
        v.set("6P11", { path: yes });
        expect(v.issues.join()).toContain("S22.wav");
        v.controlId = "SW2";
        v.set("SW22", { path: yes });
        expect(v.issues.join()).toContain("SW2-up.wav");
    });

    it("rejects ambiguous filenames on case-sensitive storage before saving", async () => {
        const { v, r, disk } = await open();
        const list = disk.list;
        vi.spyOn(disk, "list").mockImplementation(async (dir) => {
            const entries = await list(dir);
            if (dir === "SOUNDS/cn") entries.push({ path: "SOUNDS/cn/ARMED.wav", size: wav.size, dir: false });
            return entries;
        });
        v.set("SB0", { path: yes });
        expect(await v.save()).toBe(false);
        expect(r.error).toContain("重名");
        expect(r.changes).toEqual([]);
    });

    it("requires the actual radio's PCM layout even for browser-playable audio", async () => {
        const raw = await wav.arrayBuffer();
        const view = new DataView(raw);
        expect(playableTrack(view, raw.byteLength)).toBe(true);
        view.setUint16(34, 8, true);
        expect(playableTrack(view, raw.byteLength)).toBe(false);
        view.setUint16(34, 16, true);
        const junk = new Blob([raw.slice(0, 12), "JUNK", new Uint8Array(4), raw.slice(12)]);
        const padded = new DataView(await junk.arrayBuffer());
        padded.setUint32(4, junk.size - 8, true);
        expect(playableTrack(padded, junk.size)).toBe(false);
    });

    it("does not write an unreadable model or a new function over occupied slots", async () => {
        const full = `customFn:\n${Array.from(
            { length: 64 },
            (_, i) => `   ${i}:\n      swtch: "SC0"\n      func: VOLUME\n      def: "P1,1"\n`,
        ).join("")}`;
        const { v, r } = await open([
            { path: second, data: bytes("invalid") },
            { path: first, data: bytes(model + full) },
        ]);
        v.set("SB0", { path: yes });
        expect(v.issues.join()).toContain("空闲");
        v.scope = "global";
        v.set("SB2", { path: yes });
        expect(v.issues.join()).toContain("model01.yml");
        expect(await v.save()).toBe(false);
        expect(r.changes).toEqual([]);
    });

    it("orders new files before configs and checks references on restore using a portable backup", async () => {
        const { v, r, disk, put, settle } = await open();
        expect(await v.quick("SB2", false, wav, "armed.wav"), r.error).toBe(true);
        await settle();
        const [addition, change] = await r.checkedChanges();
        expect(addition.path).toMatch(/^SOUNDS\/cn\/vo\d+.wav$/);
        expect(change.path).toBe(first);
        const backups: Backup[] = [];
        const log = {
            save: async (b: Backup) => {
                backups.push(b);
            },
            record: async () => {},
        };
        await apply(disk, r.changes, vi.fn(), log);
        const card = await readVoiceCard(disk);
        expect(card.models.find((s) => s.id === first)?.entries[0].trigger).toBe("SB2");
        const backup = await readBackup(backupFiles(backups[0]));
        const undo = await plan(disk, await restore(disk, backup!));
        expect(undo.map((c) => c.path)).toEqual([first, addition.path]);
        const stem = addition.path.split("/").at(-1)!.split(".")[0];
        await put(second, bytes(other + original.replace("armed", stem)));
        await expect(validateVoiceChanges(disk, undo)).rejects.toThrow(/仍引用/);
        await put(second, bytes(other));
        await validateVoiceChanges(disk, undo);
        await apply(disk, undo, vi.fn(), log);
        expect(await ((await disk.read(first)) as Blob).text()).toBe(model);
        expect(await disk.read(addition.path)).toBeNull();
        expect(await disk.read(yes)).toBe(wav);
    });
});
