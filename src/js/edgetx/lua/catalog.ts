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

export const types = {
    TELEMETRY: "遥测脚本",
    WIDGETS: "桌面组件",
    TOOLS: "工具脚本",
    FUNCTIONS: "功能脚本",
    MIXES: "混控脚本",
    RGBLED: "RGB 灯效",
};
// Older clients only accept single-directory scripts and reject a multi-root catalog.
export const catalogPath = "catalog/index-v2.json";

export type ScriptFile = {
    source: string;
    path: string;
    sha256: string;
    bytes: number;
    history: { sha256: string; version: string }[];
};
export type Variant = {
    bundle?: "wingman";
    type: keyof typeof types;
    screens: string[];
    steps: string[];
    files: ScriptFile[];
};
export type ScriptEntry = {
    id: string;
    name: string;
    alias: string;
    author: string;
    version: string;
    updated: string;
    category: string;
    official: boolean;
    logs: boolean;
    license: string;
    description: string;
    requirements: string;
    previews: string[];
    variants: Variant[];
    guide: { title: string; text: string }[];
    changelog: string[];
};
const sha = /^[a-f0-9]{64}$/;
const validText = (s: unknown) => typeof s === "string" && !!s.trim();
const labels = (a: unknown) => Array.isArray(a) && a.length > 0 && a.every(validText);
function assert(ok: unknown): asserts ok {
    if (!ok) throw Error("Lua 商店索引、说明或安装路径无效");
}

export function catalog(value: unknown): ScriptEntry[] {
    assert(Array.isArray(value) && value.length > 0 && value.length <= 200);
    const ids = new Set<string>(),
        paths = new Set<string>();
    for (const item of value as ScriptEntry[]) {
        assert(item && /^[a-z][a-z0-9-]{0,39}$/.test(item.id) && !ids.has(item.id));
        ids.add(item.id);
        assert(
            [
                item.name,
                item.alias,
                item.author,
                item.category,
                item.description,
                item.license,
                item.requirements,
                item.id,
                item.version,
                item.updated,
            ].every(validText),
        );
        assert(
            /^\d+\.\d+\.\d+$/.test(item.version) &&
                /^\d{4}-\d{2}-\d{2}$/.test(item.updated) &&
                typeof item.official === "boolean" &&
                typeof item.logs === "boolean",
        );
        assert(
            Array.isArray(item.guide) &&
                item.guide.length &&
                item.guide.every((g) => validText(g.title) && validText(g.text) && /[\u4e00-\u9fff]/.test(g.text)),
        );
        assert(
            labels(item.changelog) && labels(item.previews) && item.previews.every((p) => /^\d{2,4}x\d{2,4}$/.test(p)),
        );
        const screens = new Set<string>();
        const shared = new Map<string, string>();
        assert(Array.isArray(item.variants) && item.variants.length);
        for (const v of item.variants) {
            assert(
                Object.hasOwn(types, v.type) &&
                    labels(v.screens) &&
                    labels(v.steps) &&
                    v.steps.every((step) => /[\u4e00-\u9fff]/.test(step)),
            );
            for (const screen of v.screens) {
                assert(item.previews.includes(screen) && !screens.has(screen));
                screens.add(screen);
            }
            assert(v.bundle === undefined || (v.bundle === "wingman" && item.id === "wingman"));
            if (!v.bundle) validateFiles(v, paths);
            else {
                validateFiles(v);
                for (const f of v.files) {
                    const id = f.path.toLowerCase();
                    if (paths.has(id)) assert(shared.get(id) === f.sha256);
                    else {
                        shared.set(id, f.sha256);
                        paths.add(id);
                    }
                }
            }
        }
        assert(item.previews.length === screens.size && item.previews.every((p) => screens.has(p)));
    }
    return value as ScriptEntry[];
}
// A single signed release spans both screens. User configs, logs and arbitrary tools stay outside it.
function wingmanPath(path: string, widget: boolean) {
    if (
        /^SCRIPTS\/(WINGMAN|SNTNL|LIPONY|GPSHOMER)\/(core\.lua|manifest\.lua|icon\.png|lang\/(cn|de|en)\.lua)$/.test(
            path,
        )
    )
        return true;
    if (/^SCRIPTS\/(GPSHOMER\/(compass|qr)\.lua|WINGMAN\/(switches\.lua|LICENSE\.txt|NOTICE\.txt))$/.test(path))
        return true;
    if (
        /^SOUNDS\/en\/SCRIPTS\/(GPSHOMER\/((gps(ready|fix|lost|rec))|altitude|distance)|LIPONY\/(warn|crit|nopack|charge)|SNTNL\/(stage[12]|link(lost|conn|rec)|cfgerr|telelost))\.wav$/.test(
            path.replace(/\/(GPSHOMER|LIPONY|SNTNL)\/cn/, "/$1/"),
        )
    )
        return path.startsWith("SOUNDS/en/SCRIPTS/");
    return widget
        ? /^(WIDGETS\/WINGMAN\/(main|tiles|horizon|cn)|SCRIPTS\/TOOLS\/FLIGHTBAG|SCRIPTS\/FLIGHTBAG\/(apps|ui|(batteries|flights|models|settings)(_model)?|lang\/(cn|de|en)))\.lua$/.test(
              path,
          )
        : path === "SCRIPTS/TELEMETRY/WingMn.lua";
}
export function validateFiles(v: Variant, paths = new Set<string>()) {
    assert(Object.hasOwn(types, v.type));
    assert(Array.isArray(v.files) && v.files.length && v.files.length <= 128);
    const widget = v.type === "WIDGETS";
    if (v.bundle) {
        assert(v.bundle === "wingman" && (widget || v.type === "TELEMETRY"));
        for (const path of [
            "SCRIPTS/WINGMAN/core.lua",
            "SCRIPTS/GPSHOMER/core.lua",
            "SCRIPTS/LIPONY/core.lua",
            "SCRIPTS/SNTNL/core.lua",
            widget ? "WIDGETS/WINGMAN/main.lua" : "SCRIPTS/TELEMETRY/WingMn.lua",
        ])
            assert(v.files.some((f) => f.path === path));
    }
    const root = v.bundle
        ? widget
            ? "WIDGETS/WINGMAN/"
            : "SCRIPTS/TELEMETRY/"
        : widget
          ? `WIDGETS/${v.files[0].path.split("/")[1]}/`
          : `SCRIPTS/${v.type}/`;
    assert(v.files.some((f) => (widget ? f.path === `${root}main.lua` : f.path.endsWith(".lua"))));

    let total = 0;
    for (const f of v.files) {
        assert(
            validText(f.path) &&
                (v.bundle ? wingmanPath(f.path, widget) : f.path.startsWith(root)) &&
                f.path
                    .split("/")
                    .every(
                        (p) =>
                            /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(p) &&
                            !p.endsWith(".") &&
                            !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p),
                    ),
        );
        assert(
            /\.(lua|png|bmp|jpg|txt|wav|json)$/i.test(f.path) &&
                /^[a-z0-9_-]+\.[a-z0-9]+$/i.test(f.source) &&
                f.source.split(".").pop() === f.path.split(".").pop(),
        );
        const path = f.path.toLowerCase();
        assert(!paths.has(path));
        paths.add(path);
        assert(
            sha.test(f.sha256) &&
                Number.isSafeInteger(f.bytes) &&
                f.bytes > 0 &&
                (total += f.bytes) <= 32 * 1024 * 1024,
        );
        assert(
            Array.isArray(f.history) &&
                f.history.every((h) => sha.test(h.sha256) && h.sha256 !== f.sha256 && validText(h.version)),
        );
    }
}
export function assetPath(a: ScriptEntry, f: ScriptFile) {
    return `${a.id}/${a.version}/${f.source.replace(".", `-${f.sha256}.`)}`;
}
export async function verifiedCatalog(envelope: unknown, publicKey: JsonWebKey) {
    const { payload, signature } = envelope as { payload: string; signature: string };
    assert(typeof payload === "string" && typeof signature === "string");
    const key = await crypto.subtle.importKey("jwk", publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, [
        "verify",
    ]);
    const valid = await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        Uint8Array.from(atob(signature), (c) => c.charCodeAt(0)),
        new TextEncoder().encode(payload),
    );
    if (!valid) throw Error("Lua 商店签名无效，已阻止在线安装");
    return catalog(JSON.parse(payload));
}
