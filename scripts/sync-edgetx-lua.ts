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

import { createHash, sign } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir, homedir } from "node:os";
import { zipSync } from "fflate";
import COS from "cos-nodejs-sdk-v5";
import { assetPath, catalog, catalogPath, verifiedCatalog } from "../src/js/edgetx/lua/catalog.ts";

const root = join(import.meta.dirname, "../src/js/edgetx/lua");
const read = (path: string) => readFileSync(join(root, path));
const entries = catalog(
    readdirSync(root, { withFileTypes: true })
        .filter((f) => f.isDirectory())
        .map((f) => {
            const item = JSON.parse(read(`${f.name}/index.json`).toString());
            if (item.id !== f.name) throw Error("脚本目录与 ID 不符");
            return item;
        }),
);
const digest = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const files = new Map<string, Buffer>();
for (const a of entries) {
    const prefix = `${a.id}/${a.version}/`;
    const bundle: Record<string, Uint8Array> = {};
    for (const v of a.variants) {
        for (const f of v.files) {
            const bytes = read(`${a.id}/${f.source}`);
            if (bytes.length !== f.bytes || digest(bytes) !== f.sha256)
                throw Error(`请核对文件大小和 SHA-256 ${f.source}`);
            files.set(assetPath(a, f), bytes);
            if (bundle[f.path] && digest(bundle[f.path]) !== f.sha256) throw Error("同一 ZIP 路径有多个版本");
            bundle[f.path] = bytes;
        }
    }
    for (const size of a.previews) {
        const path = `previews/${size}.png`;
        const png = read(`${a.id}/${path}`);
        if (`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}` !== size || png.readUInt32BE(0) !== 0x89504e47)
            throw Error(`预览尺寸错误 ${path}`);
        files.set(prefix + path, png);
        bundle[path] = png;
    }
    const guide = Buffer.from(JSON.stringify({ guide: a.guide, variants: a.variants }));
    files.set(`${prefix}guide.json`, guide);
    bundle["使用说明.txt"] = Buffer.from(
        [
            a.name,
            a.requirements,
            ...a.variants.flatMap((v) => [v.screens.join(" / "), ...v.files.map((f) => f.path), ...v.steps]),
            ...a.guide.map((g) => `${g.title}\n${g.text}`),
        ].join("\n\n"),
    );
    const options = { mtime: new Date(2020, 0, 1) };
    if (a.id === "wingman") {
        for (const v of a.variants) {
            const screen = v.type === "WIDGETS" ? "color" : "mono";
            const card = Object.fromEntries(v.files.map((file) => [file.path, bundle[file.path]]));
            files.set(`${prefix}wingman-${a.version}-${screen}.zip`, Buffer.from(zipSync(card, options)));
        }
    } else {
        const zip = Buffer.from(zipSync(bundle, options));
        files.set(`${prefix + a.id}-${digest(zip)}.zip`, zip);
    }
}
const index = catalogPath;
const payload = JSON.stringify(entries);
const key = readFileSync(process.env.EDGETX_LUA_KEY || join(homedir(), ".config/hs-fpv/edgetx-lua-signing.pem"));
const signature = sign("sha256", Buffer.from(payload), { key, dsaEncoding: "ieee-p1363" }).toString("base64");
const pub = JSON.parse(read("public.json").toString());
await verifiedCatalog({ payload, signature }, pub);
const body = Buffer.from(JSON.stringify({ payload, signature }));
files.set(`catalog/history/${digest(body)}.json`, body);
files.set(index, body);
const out = mkdtempSync(join(tmpdir(), "edgetx-lua-"));
for (const [path, data] of files) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), data);
}
console.log("Verified signed catalog", out);
if (process.argv.includes("--publish")) {
    const { COS_SECRET_ID: SecretId, COS_SECRET_KEY: SecretKey } = process.env;
    if (!SecretId || !SecretKey) throw Error("Missing COS credentials");
    const client = new COS({ SecretId, SecretKey });
    const options = (path: string) => ({
        Bucket: "web-static-1322839452",
        Region: "ap-guangzhou",
        Key: `edgetx/lua/${path}`,
    });
    const load = async (path: string) =>
        client
            .getObject(options(path))
            .then((o) => o.Body as Buffer)
            .catch((e: { statusCode: number }) => {
                if (e.statusCode !== 404) throw e;
                return undefined;
            });
    const old = await load(index);
    if (old) {
        const env = JSON.parse(old.toString());
        await verifiedCatalog(env, pub);
        if (env.payload === payload) {
            files.delete(`catalog/history/${digest(body)}.json`);
            files.set(index, old);
        }
        const history = `catalog/history/${digest(old)}.json`;
        if (!(await load(history)))
            await client.putObject({ ...options(history), Body: old, ContentType: "application/json" });
    }
    const mime: Record<string, string> = {
        lua: "text/plain; charset=utf-8",
        json: "application/json",
        zip: "application/zip",
        png: "image/png",
        wav: "audio/wav",
        txt: "text/plain; charset=utf-8",
    };
    for (const [path, Body] of files) {
        const existing = await load(path);
        const mutable = path === index;
        const png = path.endsWith(".png");
        if (mutable && existing?.toString() !== old?.toString()) throw Error("索引已变化，请重新同步");
        if (!existing || (mutable && !existing.equals(Body))) {
            await client.putObject({
                ...options(path),
                Body,
                ContentType: mime[path.split(".").pop()!] || "application/octet-stream",
                CacheControl: mutable ? "no-cache, max-age=0, must-revalidate" : "public, max-age=31536000, immutable",
            });
        } else if (!existing.equals(Body) && !png) throw Error(`版本已存在，请增加版本号 ${path}`);
        const url = `https://download.hs-fpv.com/edgetx/lua/${path}`;
        const args = [
            "--http1.1",
            "-fsS",
            "--retry",
            "2",
            "--retry-all-errors",
            "--max-time",
            "30",
            "-H",
            "Origin: https://bf.hs-fpv.com",
            url,
        ];
        const headers = execFileSync("curl", ["-I", ...args]).toString();
        if (!/^access-control-allow-origin: (\*|https:\/\/bf\.hs-fpv\.com)\s*$/im.test(headers))
            throw Error(`CDN CORS ${path}`);
        const result = execFileSync("curl", args, { maxBuffer: 64 * 1024 * 1024 });
        if (
            !result.equals(Body) &&
            !(png && result.subarray(0, 24).equals(Body.subarray(0, 24)) && (await load(path))?.equals(result))
        )
            throw Error(`CDN 校验失败 ${path}`);
        console.log("Verified", path);
    }
}
