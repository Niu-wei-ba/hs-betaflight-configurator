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
import { hash, leaf, type Disk, type Edit } from "./filesystem";
import { plan } from "./changes";
import { parseTable, encodeTable } from "./luaTable";
export const modules = ["WINGMAN", "LIPONY", "SNTNL", "GPSHOMER"] as const;
export const alerts = {
    LIPONY: {
        warn: ["低电量", "warn"],
        crit: ["严重低电量", "crit"],
        charge: ["需要充电", "charge"],
        nopack: ["未选择电池", "nopack"],
    },
    SNTNL: {
        stage1: ["链路预警", "stage1"],
        stage2: ["链路严重", "stage2"],
        conn: ["连接", "linkconn"],
        lost: ["断链", "linklost"],
        rec: ["恢复链路", "linkrec"],
    },
    GPSHOMER: {
        ready: ["卫星定位就绪", "gpsready"],
        fix: ["已记录起飞点", "gpsfix"],
        lost: ["定位丢失", "gpslost"],
        rec: ["恢复定位", "gpsrec"],
        alt: ["超高", "altitude"],
        dist: ["超距", "distance"],
    },
};
export type Alarm = keyof typeof alerts;
type ID = string | number;
type Model = { gps?: boolean; lipo?: boolean; link?: boolean; gpsView?: string; barStyle?: string };
type BatteryModel = { parallel?: boolean; sensors?: Record<string, string>; cells?: number; batteryIds: ID[] };
type Battery = {
    id: ID;
    name: string;
    manufacturer: string;
    cells: number;
    capacityMah: number;
    chemistry: string;
    warnPct?: number;
    critPct?: number;
    instances: { id: ID; label: number; cycles: number; wear: number }[];
};
type Flight = { model: string; date: string; time: string; lat: number; lon: number };
const shared = () => ({ schemaVersion: 1, generation: 0, language: "cn" });
const audio = () => ({
    ...shared(),
    audio: true,
    haptic: false,
    hapticStrength: 2,
    sounds: {} as Record<string, string | false>,
});
export function defaults() {
    return {
        WINGMAN: {
            ...shared(),
            models: {} as Record<string, Model>,
            modes: {} as Record<string, unknown>,
            gpsView: "compass",
            barStyle: "solid",
            map: "cn",
            finderSound: true,
            finderRate: 100,
            mascot: "quad",
            flightTime: "timer",
            switchPage: true,
            channelPage: true,
            packSuggest: true,
        },
        LIPONY: {
            ...audio(),
            warnPct: 30,
            critPct: 20,
            flightTime: "timer",
            nextBatteryId: 1,
            nextPackId: 1,
            archive: {},
            models: {} as Record<string, BatteryModel>,
            batteries: [] as Battery[],
        },
        SNTNL: { ...audio(), warnOffsetDb: 10, rqlyThreshold: 42 },
        GPSHOMER: { ...audio(), homeMinSats: 6, maxAlt: 0, maxDist: 0 },
    };
}
type Config = ReturnType<typeof defaults>;
function list<T>(v: T[]): T[] {
    if (Array.isArray(v)) return v;
    if (v && typeof v === "object" && !Object.keys(v).length) return [];
    throw Error("列表格式错误");
}
function path(k: string) {
    return `SCRIPTS/${k}/config.lua`;
}
export const soundDir = (k: string) => `SOUNDS/en/SCRIPTS/${k}`;
async function read(d: Disk, p: string) {
    const f = await d.read(p);
    if (f === null) return;
    if (f === "dir" || f.size > 524288) throw Error(`文件无效 ${p}`);
    try {
        const v = parseTable(new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer()));
        if (v.schemaVersion !== 1) throw Error("暂不支持该版本");
        return { v, digest: await hash(f) };
    } catch (e) {
        throw Error(`${p} · ${(e as Error).message}`);
    }
}
async function names(d: Disk, p: string, pattern: RegExp) {
    return (await d.read(p)) === "dir"
        ? (await d.list(p))
              .filter((x) => !x.dir && pattern.test(x.path))
              .map((x) => leaf(x.path))
              .sort()
        : [];
}
export async function loadWingman(d: Disk) {
    if (d.scope) throw Error("请选择 SD 卡根目录");
    const config = defaults(),
        before: Record<string, string | null> = {},
        original: Record<string, string> = {},
        sounds: Record<string, string[]> = {};
    for (const k of modules) {
        const f = await read(d, path(k));
        if (f) {
            if (k === "LIPONY") {
                for (const key of ["warn", "crit"])
                    if (f.v[`${key}Pct`] === undefined && typeof f.v[`${key}_pct`] === "number")
                        f.v[`${key}Pct`] = f.v[`${key}_pct`];
            }
            Object.assign(config[k], f.v);
            for (const key of ["models", "sounds", "modes"]) {
                if (Object.hasOwn(f.v, key) && (!f.v[key] || typeof f.v[key] !== "object" || Array.isArray(f.v[key])))
                    throw Error(`${path(k)} · 配置结构异常`);
            }
        }
        before[path(k)] = f?.digest ?? null;
        if (k !== "WINGMAN") sounds[k] = await names(d, soundDir(k), /\.wav$/i);
    }
    const b = config.LIPONY;
    if (
        !Number.isSafeInteger(b.nextBatteryId) ||
        !Number.isSafeInteger(b.nextPackId) ||
        b.nextBatteryId < 1 ||
        b.nextPackId < 1 ||
        b.nextBatteryId > 1e9 ||
        b.nextPackId > 1e9
    )
        throw Error("电池编号无效，请先检查原始配置");
    b.batteries = list(b.batteries);
    for (const p of b.batteries) p.instances = list(p.instances ?? []);
    for (const m of Object.values(b.models)) m.batteryIds = list(m.batteryIds ?? []);
    for (const k of modules) original[k] = encodeTable(config[k]);
    const models = [
        ...new Set([
            ...(await names(d, "MODELS", /\.ya?ml$/i)),
            ...Object.keys(b.models),
            ...Object.keys(config.WINGMAN.models),
        ]),
    ].filter((k) => /^[^/\\]+\.ya?ml$/i.test(k));
    const positions: Record<string, string> = {};
    for (const model of models) {
        if (!/^[a-z0-9_.-]+$/i.test(model)) continue;
        for (const slot of ["a", "b"]) {
            const file = await d.read(`SCRIPTS/GPSHOMER/last-${model}.txt.${slot}`);
            if (!(file instanceof Blob) || file.size > 128) continue;
            const match = /^(-?[0-9.]+),(-?[0-9.]+) (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)$/.exec((await file.text()).trim());
            if (
                match &&
                Math.abs(Number(match[1])) <= 90 &&
                Math.abs(Number(match[2])) <= 180 &&
                match[3] > (positions[model] || "")
            )
                positions[model] = `${match[3]} · ${match[1]}, ${match[2]}`;
        }
    }
    let history: Flight[] = [],
        warning = "";
    try {
        const f = await read(d, "SCRIPTS/GPSHOMER/flights.lua");
        if (f)
            history = list(f.v.flights as Flight[]).filter(
                (v) =>
                    Number.isFinite(v.lat) && Number.isFinite(v.lon) && Math.abs(v.lat) <= 90 && Math.abs(v.lon) <= 180,
            );
    } catch (e) {
        warning = (e as Error).message;
    }
    return {
        config,
        before,
        original,
        sounds,
        models,
        history,
        warning,
        positions,
        uploads: {} as Record<string, Blob>,
    };
}
export type Session = Awaited<ReturnType<typeof loadWingman>>;
export function addPack(b: Config["LIPONY"], p: Battery) {
    let id: string;
    do {
        id = `pack_${String(b.nextPackId++).padStart(4, "0")}`;
    } while (b.batteries.some((x) => x.instances.some((y) => y.id === id)));
    p.instances.push({
        id,
        label: Math.max(0, ...p.instances.map((x) => Number(x.label) || 0)) + 1,
        cycles: 0,
        wear: 0,
    });
}
export function addBattery(b: Config["LIPONY"], model: string) {
    let id: string;
    do {
        id = `bat_${String(b.nextBatteryId++).padStart(3, "0")}`;
    } while (b.batteries.some((x) => x.id === id));
    const cells = b.models[model]?.cells || 6;
    const p = {
        id,
        name: `${cells}S 1300`,
        manufacturer: "",
        cells,
        capacityMah: 1300,
        chemistry: "LiPo",
        instances: [],
    };
    addPack(b, p);
    b.batteries.push(p);
    if (model) (b.models[model] ??= { batteryIds: [], cells }).batteryIds.push(id);
}
function validate({ WINGMAN: w, LIPONY: b, GPSHOMER: g, SNTNL: s }: Config) {
    function range(n: number, min: number, max: number, field: string) {
        if (!Number.isSafeInteger(n) || n < min || n > max) throw Error(`${field} 应在 ${min} 至 ${max} 之间`);
    }
    range(b.warnPct, 2, 99, "低电量");
    range(b.critPct, 1, b.warnPct - 1, "严重低电量");
    range(w.finderRate, 50, 200, "寻机提示频率");
    range(g.homeMinSats, 4, 20, "最低卫星数");
    range(g.maxAlt, 0, 500, "高度");
    range(g.maxDist, 0, 5000, "距离");
    range(s.warnOffsetDb, 10, 30, "链路余量");
    range(s.rqlyThreshold, 30, 70, "链路质量");
    for (const c of [b, g, s]) range(c.hapticStrength, 1, 3, "振动强度");
    for (const c of [w, b, g, s]) range(c.generation, 0, 2147483646, "配置代数");
    for (const p of b.batteries) {
        if (!p.name?.trim() || !["LiPo", "LiPoHV", "LiIon"].includes(p.chemistry)) throw Error("请检查电池名称和类型");
        range(p.cells, 1, 30, "电池串数");
        range(p.capacityMah, 10, 50000, "电池容量");
        range(p.warnPct ?? b.warnPct, 2, 99, "电池预警");
        range(p.critPct ?? b.critPct, 1, (p.warnPct ?? b.warnPct) - 1, "电池严重告警");
    }
    for (const [model, m] of Object.entries(b.models)) {
        const packs = m.batteryIds.map((id) => b.batteries.find((p) => p.id === id));
        if (packs.some((p) => !p || p.cells !== m.cells)) throw Error(`${model} 请绑定相同串数的电池`);
        if (m.parallel && (!packs.length || packs.some((p) => !p || p.instances.length < 2)))
            throw Error(`${model} 并联时每个型号至少需要两块电池`);
    }
}
export async function configChanges(d: Disk, state: Session) {
    validate(state.config);
    const edits: Edit[] = [];
    for (const k of Object.keys(alerts) as Alarm[]) {
        for (const name of new Set(Object.values(state.config[k].sounds))) {
            if (typeof name !== "string" || !/^wm[a-f0-9]{6}\.wav$/.test(name)) continue;
            const target = `${soundDir(k)}/${name}`,
                data = state.uploads[target];
            if (!data) continue;
            if ((await d.read(target)) !== null) throw Error("语音文件名冲突，请重新导入");
            state.before[target] = null;
            edits.push({ path: target, data });
        }
    }
    for (const k of modules) {
        const v = state.config[k],
            p = path(k);
        if ((await hash(await d.read(p))) !== state.before[p]) throw Error(`${p} 已变化，请重新读取`);
        if (encodeTable(v) === state.original[k]) continue;
        const text = `return ${encodeTable({ ...v, generation: v.generation + 1 })}\n`;
        parseTable(text);
        const data = new Blob([text]);
        if (data.size > 65536) throw Error(`配置超过 64 KiB ${p}`);
        edits.push({ path: p, data });
    }
    if (!edits.length) throw Error("设置没有变化");
    const changes = await plan(d, edits);
    for (const e of edits)
        if (changes.find((c) => c.path === e.path)?.before !== state.before[e.path])
            throw Error("文件已变化，请重新读取");
    // A partial write must never point a config at a clip that has not been installed.
    const priority = (e: Edit) => (e.data === "dir" ? 0 : e.path.startsWith("SOUNDS/") ? 1 : 2);
    return changes.sort((a, b) => priority(a) - priority(b));
}
