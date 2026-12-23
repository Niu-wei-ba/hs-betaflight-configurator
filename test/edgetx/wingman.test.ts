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
import { expect, it } from "vitest";
import { catalog } from "@/js/edgetx/lua/catalog";
import { builtins, loadFile } from "@/js/edgetx/lua/resources";
import { apply, type Backup, type Change } from "@/js/edgetx/changes";
import { readBackup, backupFiles } from "@/js/edgetx/backup";
import { prepareScript, recoverScript, inspect } from "@/js/edgetx/lua/installer";
import { hash, Imported, type Data, type Disk, key, parent } from "@/js/edgetx/filesystem";
import { parseTable, encodeTable } from "@/js/edgetx/luaTable";
import { loadWingman, configChanges, addBattery, addPack } from "@/js/edgetx/wingman";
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
const app = builtins.find((x) => x.id === "wingman")!;
const path = "SCRIPTS/LIPONY/config.lua";
it.each(app.variants)("loads every bundled asset for $type without modifying personal files", async (v) => {
    const disk = card();
    await disk.put(path, new Blob(["personal"]));
    const files = await Promise.all(v.files.map((f) => loadFile(app, f, new AbortController().signal)));
    const { changes } = await prepareScript(disk, app, v, [], files);
    expect(changes.filter((c) => c.data instanceof Blob)).toHaveLength(v.files.length);
    expect(changes.some((c) => c.path === path)).toBe(false);
    await disk.put(v.files[0].path, new Blob(["edited locally"]));
    await expect(prepareScript(disk, app, v, [], files)).rejects.toThrow("未知版本");
});
it.each([
    path,
    "SCRIPTS/TOOLS/other.lua",
    "MODELS/model1.yml",
    "SCRIPTS/GPSHOMER/flights.lua",
    "SCRIPTS/TELEMETRY/HSFind.lua",
])("rejects a manifest targeting %s", (p) => {
    const bad = structuredClone(app);
    bad.variants[0].files.push({ ...bad.variants[0].files[0], path: p });
    expect(() => catalog([bad])).toThrow();
});
it.each([
    'return os.execute("x")',
    'return {["x"]=1,x=2}',
    'return {} print("x")',
    'return {["__proto__"]={}}',
    "return {[900]=true}",
    "return {x=1e999}",
    `return ${"{".repeat(50)}`,
])("rejects non-data or ambiguous Lua %s", (source) => expect(() => parseTable(source)).toThrow());
it("round trips generated tables with unknown fields, cycles and escaped names", async () => {
    const disk = card();
    await disk.put(
        path,
        new Blob([
            '-- saved\nreturn {schemaVersion=1,generation=77,extra="保留",batteries={{name="old",id="bat_001",manufacturer="abc",chemistry="LiPo",cells=6,capacityMah=1000,instances={{cycles=412,id="pack_0001"}}}},models={["model1.yml"]={batteryIds={"bat_001"},cells=6}}}',
        ]),
    );
    const s = await loadWingman(disk);
    await expect(configChanges(disk, s)).rejects.toThrow("没有变化");
    addBattery(s.config.LIPONY, "model1.yml");
    const p = s.config.LIPONY.batteries[1];
    p.name = '名字 "a"\\test';
    addPack(s.config.LIPONY, p);
    const changes = await configChanges(disk, s);
    const file = changes.find((c) => c.path === path)!.data as Blob;
    const data = parseTable(await file.text());
    expect(data).toMatchObject({
        extra: "保留",
        generation: 78,
        batteries: [
            { instances: [{ cycles: 412 }] },
            { id: "bat_002", name: p.name, instances: [{ id: "pack_0002" }, { id: "pack_0003" }] },
        ],
    });
    expect(parseTable(`return ${encodeTable(data)}`)).toEqual(data);
});
it("stops on concurrent edits and invalid thresholds", async () => {
    const disk = card();
    const s = await loadWingman(disk);
    s.config.LIPONY.critPct = 35;
    await expect(configChanges(disk, s)).rejects.toThrow("严重低电量");
    s.config.LIPONY.critPct = 15;
    await disk.put(path, new Blob(["return {}"]));
    await expect(configChanges(disk, s)).rejects.toThrow("已变化");
    await expect(loadWingman(disk)).rejects.toThrow("版本");
});
it("reads flights and newest valid model position without writing", async () => {
    const s = await loadWingman(
        new Imported([
            { path: "MODELS/model1.yml", data: new Blob(["test"]) },
            {
                path: "SCRIPTS/GPSHOMER/flights.lua",
                data: new Blob(["return {schemaVersion=1,flights={{lat=35,lon=110}}}"]),
            },
            { path: "SCRIPTS/GPSHOMER/last-model1.yml.txt.a", data: new Blob(["35.0,110.0 2026-12-11 12:01:01\n"]) },
        ]),
    );
    expect(s.history).toHaveLength(1);
    expect(s.positions["model1.yml"]).toContain("35.0, 110.0");
});

async function execute(d: Disk, changes: Change[]) {
    let backup: Backup | undefined;
    await apply(d, changes, () => {}, {
        async save(b) {
            backup = await readBackup(backupFiles(b));
        },
        async record() {},
    });
    return backup!;
}
it.each(app.variants)("upgrades $type, detects later edits, restores, and keeps shared files on removal", async (v) => {
    const disk = card();
    const entry = structuredClone(app);
    const variant = entry.variants.find((item) => item.type === v.type)!;
    const oldRoot = process.env.WINGMAN_ORIGINAL;
    const files = await Promise.all(v.files.map((f) => loadFile(app, f, new AbortController().signal)));
    const old = new Blob(["-- old"]);
    if (oldRoot) {
        const { readFile } = await import("node:fs/promises");
        for (const f of variant.files) {
            const bytes = await readFile(`${oldRoot}/${f.path}`).catch(() => undefined);
            if (!bytes) continue;
            const blob = new Blob([new Uint8Array(bytes)]);
            const actual = await hash(blob);
            expect([f.sha256, ...f.history.map((h) => h.sha256)]).toContain(actual);
            await disk.put(f.path, blob);
        }
    } else {
        const primary = variant.files.find((f) => f.path === "SCRIPTS/WINGMAN/core.lua")!;
        primary.history = [{ sha256: (await hash(old))!, version: "1.5.1" }];
        await disk.put(primary.path, old);
    }
    const personal = [
        path,
        "MODELS/model1.yml",
        "SCRIPTS/TOOLS/LIPONY.lua",
        "SCRIPTS/GPSHOMER/flights.lua",
        "SOUNDS/en/SCRIPTS/LIPONY/own.wav",
    ];
    for (const p of personal) await disk.put(p, new Blob(["personal"]));
    const first = await prepareScript(disk, entry, variant, [], files);
    expect(first.state.state).toBe("可更新");
    // An audio-only update leaves the core unchanged and outside the backup.
    const primary = first.state.files.find((f) => f.old)!;
    const original = await hash(await disk.read(primary.path));
    expect(first.changes.some((c) => c.path === primary.path)).toBe(true);
    const backup = await execute(disk, first.changes);
    expect((await prepareScript(disk, entry, variant, [], files)).changes).toHaveLength(0);
    await disk.put(primary.path, new Blob(["modified"]));
    await expect(recoverScript(disk, variant, backup, [])).rejects.toThrow("停止恢复");
    await disk.put(primary.path, files[variant.files.findIndex((f) => f.path === primary.path)]);
    await execute(disk, (await recoverScript(disk, variant, backup, [])).changes);
    expect(await hash(await disk.read(primary.path))).toBe(original);
    await execute(disk, (await prepareScript(disk, entry, variant, [], files)).changes);
    await execute(disk, (await prepareScript(disk, entry, variant, [], null)).changes);
    expect((await inspect(disk, variant)).state).toBe("未安装");
    expect(await disk.read("SCRIPTS/SNTNL/core.lua")).toBeInstanceOf(Blob);
    for (const p of personal) expect(await ((await disk.read(p)) as Blob).text()).toBe("personal");
});
it("does not overwrite an existing voice or write if backup is cancelled", async () => {
    const d = card(),
        session = await loadWingman(d);
    session.config.LIPONY.sounds.warn = "wm123abc.wav";
    const dest = "SOUNDS/en/SCRIPTS/LIPONY/wm123abc.wav";
    session.uploads[dest] = new Blob(["test"]);
    const changes = await configChanges(d, session);
    expect(changes.findIndex((c) => c.path === dest)).toBeLessThan(changes.findIndex((c) => c.path === path));
    await expect(
        apply(d, changes, () => {}, {
            async save() {
                throw Error("取消");
            },
            async record() {},
        }),
    ).rejects.toThrow("取消");
    expect(await d.read(dest)).toBeNull();
    expect(await d.read(path)).toBeNull();
    await d.put(dest, new Blob(["owned"]));
    await expect(configChanges(d, session)).rejects.toThrow("语音文件名冲突");
});
