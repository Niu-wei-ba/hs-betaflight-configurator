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
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { hash, join, leaf, parent } from "@/js/edgetx/filesystem";
import { parseTable } from "@/js/edgetx/luaTable";
import { builtins, bundled } from "@/js/edgetx/lua/resources";
import { clearTrial, prepareTrial } from "@/js/edgetx/simulator/luaTrial";
import { installSimulatorLua, simulatorVariant } from "@/js/edgetx/simulator/luaInstall";

const wingman = builtins.find((entry) => entry.id === "wingman")!;
const gx = "edgetx-web/hs-gx12";
const tx = "edgetx-web/hs-tx16s";
const telemetry = "SCRIPTS/TELEMETRY/HSFind.lua";
const widget = "WIDGETS/HSFind/main.lua";
const blob = (s: string) => new Blob([s]);

function storage() {
    const files = new Map<string, Blob | "dir">();
    const write = vi.fn((path: string, data: Blob) => files.set(path, data));
    function put(path: string, data: Blob | "dir") {
        for (let dir = parent(path); dir; dir = parent(dir)) files.set(dir, "dir");
        files.set(path, data);
    }
    class Handle {
        constructor(readonly path: string) {}
        get name() {
            return leaf(this.path);
        }
        get kind() {
            return files.get(this.path) === "dir" ? "directory" : "file";
        }
        async *values() {
            for (const path of files.keys()) if (parent(path) === this.path) yield new Handle(path);
        }
        private child(name: string, dir: boolean, create?: boolean) {
            const path = join(this.path, name);
            if (!files.has(path)) {
                if (!create) throw new DOMException(path, "NotFoundError");
                files.set(path, dir ? "dir" : new Blob());
            }
            if ((files.get(path) === "dir") !== dir) throw new DOMException(path, "TypeMismatchError");
            return new Handle(path);
        }
        async getDirectoryHandle(name: string, options?: { create?: boolean }) {
            return this.child(name, true, options?.create);
        }
        async getFileHandle(name: string, options?: { create?: boolean }) {
            return this.child(name, false, options?.create);
        }
        async getFile() {
            return files.get(this.path);
        }
        async createWritable() {
            let data: Blob;
            return {
                write: async (v: Blob) => {
                    data = v;
                },
                close: async () => write(this.path, data),
                abort: async () => {},
            };
        }
        async removeEntry(name: string, options?: { recursive?: boolean }) {
            const path = join(this.path, name);
            if (options?.recursive) {
                for (const key of files.keys()) if (key.startsWith(path + "/")) files.delete(key);
            }
            if ([...files.keys()].some((p) => parent(p) === path)) throw Error("not empty");
            if (!files.delete(path)) throw new DOMException("missing", "NotFoundError");
        }
    }
    const getDirectory = vi.fn(async () => new Handle(""));
    vi.stubGlobal("navigator", { storage: { getDirectory } });
    const ctl = new AbortController(),
        report = vi.fn<(label: string, percent: number) => void>();
    const confirm = vi.fn((_paths: string[]) => false);
    const install = (model: "gx12" | "tx16s" = "gx12", entry = bundled) =>
        installSimulatorLua(model, entry, ctl.signal, report, confirm);
    return { install, files, write, put, confirm, ctl, report, getDirectory };
}

afterEach(() => vi.unstubAllGlobals());

describe("Lua store on a virtual EdgeTX card", () => {
    it.each([
        ["gx12", gx, telemetry, 0, tx],
        ["tx16s", tx, widget, 1, gx],
    ] as const)(
        "installs the bundled %s version offline, opens no device and removes just its stale cache",
        async (model, base, path, index, other) => {
            const { files, put, install, confirm, write, report } = storage();
            const original = blob("personal model");
            put(`${base}/MODELS/model00.yml`, original);
            put(`${base}/LOGS/keep.txt`, original);
            put(`${base}/SCRIPTS/TOOLS/Demo.luac`, original);
            const variant = await install(model);
            expect(variant).toBe(bundled.variants[index]);
            const target = `${base}/${path}`;
            expect(await hash(files.get(target) ?? null)).toBe(variant.files[0].sha256);
            expect(files.has(other)).toBe(false);
            expect(report.mock.calls.at(-1)?.[1]).toBe(100);
            put(`${target}c`, blob("cached code"));
            await install(model);
            expect(confirm).not.toHaveBeenCalled();
            expect(files.has(`${target}c`)).toBe(false);
            expect(files.get(`${base}/SCRIPTS/TOOLS/Demo.luac`)).toBe(original);
            expect(files.get(`${base}/MODELS/model00.yml`)).toBe(original);
            expect(files.get(`${base}/LOGS/keep.txt`)).toBe(original);
            expect(write).toHaveBeenCalledTimes(1);
        },
    );

    it.each([telemetry, "SCRIPTS/TELEMETRY/hsfind.lua", `${telemetry}c`])(
        "requires approval before replacing %s",
        async (path) => {
            const { put, files, confirm, install } = storage();
            const personal = blob("modified");
            const existing = join(gx, path);
            put(existing, personal);
            await expect(install()).rejects.toMatchObject({ name: "AbortError" });
            expect(confirm).toHaveBeenCalledWith([path]);
            expect(files.get(existing)).toBe(personal);
            expect(files.has(`${gx}/LOGS`)).toBe(false);
            confirm.mockReturnValue(true);
            await install();
            expect(await hash(files.get(join(gx, telemetry)) ?? null)).toBe(bundled.variants[0].files[0].sha256);
            if (path !== telemetry) expect(files.has(existing)).toBe(false);
        },
    );

    it("declines a package for the wrong display and blocks invalid store paths before any download or write", async () => {
        const { install, getDirectory } = storage();
        const fetch = vi.fn();
        vi.stubGlobal("fetch", fetch);
        const a = structuredClone(bundled);
        a.variants[0].screens = ["480x272"];
        a.variants.length = 1;
        a.previews = ["480x272"];
        expect(simulatorVariant(a, "gx12")).toBeUndefined();
        await expect(install("tx16s", a)).rejects.toThrow(/不支持/);
        a.variants[0].files[0].path = "SCRIPTS/TELEMETRY/../../RADIO/radio.lua";
        await expect(install("tx16s", a)).rejects.toThrow();
        expect(getDirectory).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });

    it("downloads all verified resources for a tool, and rejects a corrupt asset before touching the card", async () => {
        const { install, files, getDirectory } = storage();
        const a = structuredClone(bundled);
        const main = blob("return {run=function() return 0 end}");
        const image = new Blob([Uint8Array.of(0, 12, 128, 255)]);
        a.variants[0].type = "TOOLS";
        const assets: [string, Blob][] = [
            ["demo.lua", main],
            ["demo/logo.png", image],
        ];
        a.variants[0].files = await Promise.all(
            assets.map(async ([path, data]) => ({
                path: `SCRIPTS/TOOLS/${path}`,
                source: leaf(path),
                sha256: (await hash(data))!,
                bytes: data.size,
                history: [],
            })),
        );
        const fetch = vi
            .fn()
            .mockResolvedValueOnce(new Response(main))
            .mockResolvedValueOnce(new Response("BAD!"))
            .mockResolvedValueOnce(new Response(main))
            .mockResolvedValueOnce(new Response(image));
        vi.stubGlobal("fetch", fetch);
        await expect(install("gx12", a)).rejects.toThrow(/校验/);
        expect(getDirectory).not.toHaveBeenCalled();
        await install("gx12", a);
        expect(files.get(`${gx}/LOGS`)).toBe("dir");
        expect(await hash(files.get(`${gx}/SCRIPTS/TOOLS/demo/logo.png`) ?? null)).toBe(await hash(image));
        expect(await hash(files.get(`${gx}/SCRIPTS/TOOLS/demo.lua`) ?? null)).toBe(await hash(main));
    });

    it("undoes a failed write including the empty file handle and only newly created directories", async () => {
        const { install, files, write, put } = storage();
        put(`${gx}/SCRIPTS`, "dir");
        const before = new Map(files);
        write.mockImplementationOnce(() => {
            throw Error("quota");
        });
        await expect(install()).rejects.toThrow(/quota/);
        expect(files).toEqual(before);
    });

    it("recovers the user's original bytes on readback failure", async () => {
        const { install, files, write, put, confirm } = storage();
        const path = join(gx, telemetry),
            original = blob("personal");
        put(path, original);
        confirm.mockReturnValue(true);
        write.mockImplementationOnce((p) => files.set(p, blob("truncated")));
        await expect(install()).rejects.toThrow(/回读/);
        expect(await hash(files.get(path) ?? null)).toBe(await hash(original));
        expect(files.has(`${gx}/LOGS`)).toBe(false);
    });

    it("restores code and compilation cache when cancelled after the final write", async () => {
        const { install, files, put, confirm, ctl, report } = storage();
        const path = join(gx, telemetry);
        put(path, blob("personal"));
        put(`${path}c`, blob("compiled"));
        confirm.mockReturnValue(true);
        report.mockImplementation((_label, n) => {
            if (n === 100) ctl.abort();
        });
        await expect(install()).rejects.toMatchObject({ name: "AbortError" });
        expect(await (files.get(path) as Blob).text()).toBe("personal");
        expect(await (files.get(`${path}c`) as Blob).text()).toBe("compiled");
    });
});

describe("Isolated simulator script trials", () => {
    it.each([
        ["gx12", gx, telemetry, "model00.yml", "type: SCRIPT"],
        ["tx16s", tx, widget, "model1.yml", 'widgetName: "HSFind"'],
    ] as const)(
        "uses the installed %s entry without changing the saved model",
        async (model, base, path, filename, binding) => {
            const { files, put, install, ctl } = storage();
            const original = blob("custom model");
            put(`${base}/MODELS/${filename}`, original);
            const variant = await install(model);
            const card = await prepareTrial(model, variant, ctl.signal);
            expect(files.get(`${base}/MODELS/${filename}`)).toBe(original);
            const demo = await (files.get(`edgetx-web/${card}/MODELS/${filename}`) as Blob).text();
            expect(demo).toContain(binding);
            expect(demo).toContain('label: "GPS"');
            expect(demo).toContain('label: "Sats"');
            expect(await hash(files.get(`edgetx-web/${card}/${path}`) ?? null)).toBe(variant.files[0].sha256);
            put(`${base}/${path}`, blob("local changes"));
            await expect(prepareTrial(model, variant, ctl.signal)).rejects.toThrow(/版本不符/);
            expect(files.get(`${base}/MODELS/${filename}`)).toBe(original);
        },
    );

    it.each([
        ["gx12", gx, telemetry, "model00.yml"],
        ["tx16s", tx, widget, "model1.yml"],
    ] as const)(
        "binds the %s Wingman trial to its real entry and keeps example settings isolated",
        async (model, base, finder, filename) => {
            const { files, put, install, ctl } = storage();
            const config = "SCRIPTS/LIPONY/config.lua";
            const personal = blob("personal battery profile");
            put(join(base, config), personal);
            await install(model);
            const previous = files.get(join(base, finder));
            const variant = await install(model, wingman);
            const card = await prepareTrial(model, variant, ctl.signal);
            const trial = async (path: string) => (files.get(`edgetx-web/${card}/${path}`) as Blob).text();
            expect(files.get(join(base, config))).toBe(personal);
            expect(files.get(join(base, finder))).toBe(previous);
            expect(files.has(`${base}/MODELS/${filename}`)).toBe(false);
            for (const file of variant.files)
                expect(await hash(files.get(join(base, file.path)) ?? null), file.path).toBe(file.sha256);
            const demo = parse(await trial(`MODELS/${filename}`));
            expect(demo.moduleData[1].type).toBe("TYPE_CROSSFIRE");
            const sensors = Object.values<{ label: string }>(demo.telemetrySensors).map((s) => s.label);
            expect(sensors).toEqual(
                expect.arrayContaining(["RxBt", "Capa", "1RSS", "RQly", "RFMD", "GPS", "Sats", "GSpd", "Hdg"]),
            );
            const battery = parseTable(await trial(config));
            expect(battery.models).toMatchObject({ [filename]: { batteryIds: [expect.any(String)] } });
            if (model === "gx12") {
                expect(files.has(`edgetx-web/${card}/RADIO/radio.yml`)).toBe(false);
                const screen = demo.screens[0];
                expect(screen.type).toBe("SCRIPT");
                expect(await trial(`SCRIPTS/TELEMETRY/${screen.u.script.file}.lua`)).toContain("Flight Wingman");
            } else {
                const main = await trial("WIDGETS/WINGMAN/main.lua");
                const registered = main.match(/return\s*\{\s*name\s*=\s*"([^"]+)"/)?.[1];
                expect(registered).toBeTruthy();
                expect(demo.screenData[0].layoutData.zones[0].widgetName).toBe(registered);
            }
        },
    );

    it.each([bundled, wingman])("loads Chinese glyphs only on the temporary TX16S card for $name", async (entry) => {
        const { files, put, install, ctl } = storage();
        const personal = blob('uiLanguage: "en"\nttsLanguage: "de"\nstickMode: 2\n');
        put(`${tx}/RADIO/radio.yml`, personal);
        const variant = await install("tx16s", entry);
        const card = await prepareTrial("tx16s", variant, ctl.signal);
        const settings = files.get(`edgetx-web/${card}/RADIO/radio.yml`);
        expect(settings).toBeInstanceOf(Blob);
        expect(parse(await (settings as Blob).text())).toMatchObject({ uiLanguage: "cn", ttsLanguage: "en" });
        await clearTrial("tx16s");
        expect(files.get(`${tx}/RADIO/radio.yml`)).toBe(personal);
    });

    it("discards trial location logs on exit without clearing unrelated personal files", async () => {
        const { files, put, install, ctl } = storage();
        const variant = await install("gx12");
        const card = await prepareTrial("gx12", variant, ctl.signal);
        const saved = blob("personal log");
        const log = "LOGS/HSF.txt";
        put(join(gx, log), saved);
        put(`edgetx-web/${card}/${log}`, blob("trial location"));
        await clearTrial("gx12");
        expect(files.get(join(gx, log))).toBe(saved);
        expect(files.has(`edgetx-web/${card}/${log}`)).toBe(false);
        expect(files.has(join(gx, telemetry))).toBe(true);
    });

    it("blocks a case-only collision with a shared Wingman module before any virtual card writes", async () => {
        const { put, install, confirm, write } = storage();
        put(`${gx}/SCRIPTS/LIPONY/CORE.lua`, blob("local module"));
        confirm.mockReturnValue(true);
        await expect(install("gx12", wingman)).rejects.toThrow("SCRIPTS/LIPONY/CORE.lua");
        expect(confirm).not.toHaveBeenCalled();
        expect(write).not.toHaveBeenCalled();
    });
});
