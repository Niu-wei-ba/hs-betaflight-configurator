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
import { describe, it, vi, expect } from "vitest";
import { apply, plan, type Backup } from "@/js/edgetx/changes";
import { hash, Imported, key, parent, type Disk, type Data } from "@/js/edgetx/filesystem";
import { readBackup, backupFiles } from "@/js/edgetx/backup";
import { screenOf } from "@/js/edgetx/profiles";
import { catalog, verifiedCatalog } from "@/js/edgetx/lua/catalog";
import { variantFor, prepareScript, recoverScript, inspect } from "@/js/edgetx/lua/installer";
import { bundled, loadFile, online } from "@/js/edgetx/lua/resources";

const [telemetry, widget] = bundled.variants;
const t = telemetry.files[0].path,
    w = widget.files[0].path;
const blob = (s: string) => new Blob([s]);
const load = (v = telemetry) => loadFile(bundled, v.files[0], new AbortController().signal);
function card(scope = "") {
    const fs = new Map<string, Data>();
    const disk: Disk = {
        scope,
        name: "radio",
        read: async (path) => fs.get(key(path)) ?? null,
        list: async (dir) =>
            Array.from(fs, ([path, data]) => ({
                path,
                dir: data === "dir",
                size: data instanceof Blob ? data.size : 0,
            })).filter((e) => parent(e.path) === key(dir)),
        put: async (path, data) => {
            if (data === null) fs.delete(key(path));
            else fs.set(key(path), data);
        },
    };
    return disk;
}
async function execute(d: Disk, items: Awaited<ReturnType<typeof plan>>) {
    let saved: Backup | undefined;
    await apply(d, items, vi.fn(), {
        save: async (b) => {
            saved = await readBackup(backupFiles(b));
        },
        record: vi.fn(),
    });
    return saved!;
}
describe("Lua device selection", () => {
    it.each([
        ["GX12", "128x64", t],
        ["X9D+ 2019", "212x64", t],
        ["GX10", "320x240", w],
        ["TX16S", "480x272", w],
        ["TX15", "480x320", w],
        ["T15 Pro", "480x320", w],
        ["EL18", "320x480", w],
        ["TX16S MK3", "800x480", w],
    ])("%s", (model, screen, path) => {
        expect(screenOf(model)).toBe(screen);
        expect(variantFor(bundled, screen)?.files[0].path).toBe(path);
        expect(variantFor(bundled, "")).toBeUndefined();
    });
    it("installs offline without applying an unrelated sound replacement and rolls back from a checked ZIP manifest", async () => {
        const d = card(),
            sound = "SOUNDS/cn/SYSTEM/hello.wav";
        for (const p of ["SOUNDS", "SOUNDS/cn", "SOUNDS/cn/SYSTEM"]) await d.put(p, "dir");
        await d.put(sound, blob("original"));
        const pending = await plan(d, [{ path: sound, data: blob("new") }]);
        const { changes } = await prepareScript(d, bundled, telemetry, pending, [await load()]);
        expect(changes.map((c) => c.path).sort()).toEqual(["LOGS", "SCRIPTS", "SCRIPTS/TELEMETRY", t]);
        const backup = await execute(d, changes);
        expect((await inspect(d, telemetry)).state).toBe("已安装");
        expect(await hash(await d.read(sound))).toBe(await hash(blob("original")));
        expect(pending).toHaveLength(1);
        const undo = await recoverScript(d, telemetry, backup, pending);
        await execute(d, undo.changes);
        expect(await d.read(t)).toBeNull();
        expect(await d.read("LOGS")).toBe("dir");
    });
    it.each([
        [telemetry, "SCRIPTS"],
        [widget, "WIDGETS"],
    ] as const)("restricts scope to authorized paths for %s", async (v, scope) => {
        const data = await load(v);
        const { changes } = await prepareScript(card(scope), bundled, v, [], [data]);
        expect(changes.every((c) => c.path.startsWith(`${scope}/`))).toBe(true);
        await expect(prepareScript(card("RADIO"), bundled, v, [], [data])).rejects.toThrow(/授权/);
    });
    it("rejects pending edits to a parent folder", async () => {
        const d = card();
        await d.put("WIDGETS", "dir");
        const pending = await plan(d, [{ path: "widgets", data: null }]);
        await expect(prepareScript(d, bundled, widget, pending, [await load(widget)])).rejects.toThrow(/冲突/);
    });
    it("updates only known versions, removes only this cache and keeps user files and logs on uninstall", async () => {
        const a = structuredClone(bundled),
            v = a.variants[1],
            d = card(),
            old = blob("old lua");
        v.files[0].history.push({ version: "0.9", sha256: (await hash(old))! });
        const log = "LOGS/HSFdemo.txt",
            extra = "WIDGETS/HSFind/mine.luac";
        await d.put("WIDGETS/HSFind", "dir");
        for (const p of [extra, `${w}c`, log, w]) await d.put(p, old);
        const update = await prepareScript(d, a, v, [], [await load(widget)]);
        expect(update.state.version).toBe("0.9");
        expect(update.state.state).toBe("可更新");
        const undo = await execute(d, update.changes);
        expect(await d.read(`${w}c`)).toBeNull();
        const remove = await prepareScript(d, a, v, [], null);
        expect(remove.changes.map((c) => c.path)).toEqual([w]);
        await execute(d, remove.changes);
        expect(await d.read(extra)).toBe(old);
        expect(await d.read(log)).toBe(old);
        await d.put(w, blob("subsequent change"));
        const back = await recoverScript(d, v, undo, []);
        expect(back.conflicts).toContain(w);
        await execute(d, back.changes);
        expect(await hash(await d.read(w))).toBe(await hash(old));
        expect(await hash(await d.read(`${w}c`))).toBe(await hash(old));
    });
    it("never deletes unrecognized files or trusts a marker as proof of ownership", async () => {
        const d = card();
        await d.put(`${t}c`, blob("cache"));
        expect((await inspect(d, telemetry)).state).toBe("文件缺失");
        for (const [text, state] of [
            ["user script", "同名冲突"],
            ["-- HS FINDER | modified", "本地已修改"],
        ]) {
            await d.put(t, blob(text));
            expect((await inspect(d, telemetry)).state).toBe(state);
            await expect(prepareScript(d, bundled, telemetry, [], null)).rejects.toThrow(/归属/);
            expect((await prepareScript(d, bundled, telemetry, [], [await load()])).conflicts).toContain(t);
        }
    });
    it("stops before writing on backup failure or stale file state", async () => {
        const d = card(),
            { changes } = await prepareScript(d, bundled, telemetry, [], [await load()]);
        const put = vi.spyOn(d, "put");
        await expect(
            apply(d, changes, vi.fn(), {
                save: async () => {
                    throw Error("quota");
                },
                record: vi.fn(),
            }),
        ).rejects.toThrow("quota");
        expect(put).not.toHaveBeenCalled();
        await d.put(t, blob("another process"));
        await expect(execute(d, changes)).rejects.toThrow(/变化/);
        expect(put).toHaveBeenCalledTimes(1);
    });
});
describe("Lua release trust boundary", () => {
    it.each([
        "/SCRIPTS/TELEMETRY/a.lua",
        "SCRIPTS/TELEMETRY/../a.lua",
        "SCRIPTS/TOOLS/a.lua",
        "SCRIPTS/TELEMETRY/CON.lua",
        "RADIO/x.lua",
        "MODELS/y.lua",
        "FIRMWARE/update.lua",
        "WIDGETS/X/main.lua",
    ])("blocks %s even at installation time", async (path) => {
        const a = structuredClone(bundled),
            v = a.variants[0];
        v.files[0].path = path;
        expect(() => catalog([a])).toThrow();
        await expect(prepareScript(card(), a, v, [], [await load()])).rejects.toThrow();
    });
    it("requires Chinese instructions, forbids duplicates and detects partial installs", async () => {
        const a = structuredClone(bundled),
            v = a.variants[0];
        expect(() => catalog([{ ...a, guide: [] }])).toThrow();
        v.files.push({ ...v.files[0], path: "SCRIPTS/TELEMETRY/hsfind.lua" });
        expect(() => catalog([a])).toThrow();
        v.files[1].path = "SCRIPTS/TELEMETRY/extra.lua";
        expect((await inspect(new Imported([{ path: t, data: await load() }]), v)).state).toBe("文件缺失");
    });
    it("checks signature over original bytes and rejects changed download content", async () => {
        const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
        const pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
        const payload = JSON.stringify([bundled]);
        const signature = Buffer.from(
            await crypto.subtle.sign(
                { name: "ECDSA", hash: "SHA-256" },
                pair.privateKey,
                new TextEncoder().encode(payload),
            ),
        ).toString("base64");
        expect(await verifiedCatalog({ payload, signature }, pub)).toEqual([bundled]);
        await expect(verifiedCatalog({ payload: `${payload} `, signature }, pub)).rejects.toThrow(/签名/);
        vi.stubGlobal(
            "fetch",
            vi
                .fn()
                .mockResolvedValueOnce(Response.json({ payload, signature }))
                .mockResolvedValueOnce(new Response(new Uint8Array(telemetry.files[0].bytes))),
        );
        try {
            await expect(online(new AbortController().signal)).rejects.toThrow(/签名/);
            await expect(
                loadFile(structuredClone(bundled), telemetry.files[0], new AbortController().signal),
            ).rejects.toThrow(/校验/);
            expect((await load()).size).toBe(telemetry.files[0].bytes);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
