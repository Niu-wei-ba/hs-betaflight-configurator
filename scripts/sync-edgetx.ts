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

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parse } from "yaml";
import { unzipSync, zipSync } from "fflate";
import COS from "cos-nodejs-sdk-v5";

const base = "https://download.hs-fpv.com/edgetx/";
const publish = process.argv.includes("--publish");
const output = join(tmpdir(), "edgetx-sync");
const digest = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const files = new Map<string, Buffer>();
const put = (path: string, b: Uint8Array | string) => {
    files.set(path, Buffer.from(b));
    return path;
};
function get(url: string, origin = "") {
    // A retried stdout download can contain bytes from the failed attempt.
    for (let i = 0; ; i++) {
        try {
            return execFileSync(
                "curl",
                [
                    "-fsSL",
                    "--max-time",
                    "180",
                    "--proto",
                    "=https",
                    ...(origin ? ["-H", `Origin: ${origin}`] : []),
                    url,
                ],
                { maxBuffer: 160 * 1024 * 1024 },
            );
        } catch {
            if (i >= 3) throw Error(`Failed to download ${url}`);
        }
    }
}
type Asset = { name: string; size: number; digest: string; browser_download_url: string };
type Release = { assets: Asset[]; tag_name: string; html_url: string };
function release(repo: string): Release {
    return JSON.parse(get(`https://api.github.com/repos/EdgeTX/${repo}/releases/latest`).toString());
}
function asset(a: Asset) {
    if (!a?.browser_download_url.startsWith("https://github.com/EdgeTX/") || a.size > 150e6)
        throw Error("Unexpected asset");
    const cached = join(output, "cache", a.name);
    if (!/^[a-zA-Z0-9_.-]+\.zip$/.test(a.name)) throw Error("Invalid release filename");
    const file = existsSync(cached) ? readFileSync(cached) : null;
    const b = file && `sha256:${digest(file)}` === a.digest ? file : get(a.browser_download_url);
    if (`sha256:${digest(b)}` !== a.digest || b.length !== a.size) throw Error(`Invalid release digest ${a.name}`);
    mkdirSync(join(output, "cache"), { recursive: true });
    writeFileSync(cached, b);
    return b;
}
function extract(b: Buffer) {
    let total = 0,
        count = 0;
    const names = new Set<string>();
    return unzipSync(b, {
        filter: (e) => {
            total += e.originalSize;
            const key = e.name.toLowerCase();
            if (names.has(key) || ++count > 5000 || total > 256e6 || /\\|(^|\/)\.\.?(\/|$)|^\/|:/.test(key))
                throw Error(`Invalid ZIP ${key}`);
            names.add(key);
            return !e.name.endsWith("/");
        },
    });
}
function packed(prefix: string, b: Uint8Array, preview?: Uint8Array, ext = "png") {
    const sha256 = digest(b);
    return {
        path: put(`${prefix}-${sha256}.zip`, b),
        sha256,
        bytes: b.length,
        preview: preview ? put(`previews/${digest(preview)}.${ext}`, preview) : undefined,
    };
}
const voices = release("edgetx-sdcard-sounds"),
    version = voices.tag_name.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Unexpected version");
const license = put(
    `licenses/${version}/GPL-2.0.txt`,
    get(`https://raw.githubusercontent.com/EdgeTX/edgetx-sdcard-sounds/v${version}/LICENSE`),
);
const sounds = voices.assets
    .filter((a) => a.name.endsWith(".zip"))
    .map((a) => {
        const id = a.name.replace("edgetx-sdcard-sounds-", "").replace(`-${version}.zip`, "");
        const info = {
            id,
            name: id === "cn" ? "中文普通话" : id === "en" ? "标准英文" : id,
            version,
            official: a.browser_download_url,
            bytes: a.size,
            source: `https://github.com/EdgeTX/edgetx-sdcard-sounds/tree/v${version}`,
            license,
            author: "EdgeTX",
            language: id.slice(0, 2),
        };
        if (!["cn", "en"].includes(id)) return info;
        const b = asset(a),
            contents = extract(b),
            prefix = `SOUNDS/${id}/`;
        if (
            Object.keys(contents).some((p) => !p.startsWith(prefix) || !p.endsWith(".wav")) ||
            !contents[`${prefix}SYSTEM/hello.wav`]
        )
            throw Error("Unexpected voice contents");
        return { ...info, ...packed(`sounds/${version}/${id}`, b, contents[`${prefix}SYSTEM/hello.wav`], "wav") };
    });
if (sounds.filter((s) => "path" in s).length !== 2) throw Error("Missing standard voice packs");
const releaseThemes = release("themes"),
    bundle = asset(releaseThemes.assets.find((a) => a.name === "edgetx-themes.zip")!),
    all = extract(bundle);
const snapshot = digest(bundle).slice(0, 16);
const approved: Record<string, RegExp> = {
    Clean_Theme: /License: Public Domain/i,
    Dark_Theme: /License: Public Domain/i,
    Finca_La_Maria: /MIT License[\s\S]*Permission is hereby granted/i,
    debian_light: /This theme uses the same licenses[\s\S]*Attribution-ShareAlike 3\.0/i,
    debian_dark: /This theme uses the same licenses[\s\S]*Attribution-ShareAlike 3\.0/i,
};
const themes = Object.keys(all)
    .filter((p) => /^THEMES\/[^/]+\/theme\.yml$/i.test(p))
    .map((p) => {
        const id = p.split("/")[1],
            dir = `THEMES/${id}/`;
        const items = Object.fromEntries(Object.entries(all).filter(([s]) => s.startsWith(dir)));
        const summary = parse(Buffer.from(all[p]).toString(), { maxAliasCount: 0 })?.summary;
        const sizes = Object.keys(items).flatMap((s) => /background_(\d+x\d+)\.png$/i.exec(s)?.[1] ?? []);
        const info = {
            id,
            name: String(summary?.name || id),
            author: String(summary?.author || "EdgeTX community"),
            version: snapshot,
            sizes,
            official: releaseThemes.html_url,
            source: "https://github.com/EdgeTX/themes",
        };
        const readme = Buffer.from(items[`${dir}readme.txt`] ?? []).toString();
        if (!Object.hasOwn(approved, id) || !approved[id].test(readme)) return info;
        const notice =
            readme +
            (id.startsWith("debian_") ? "\nCC BY-SA 3.0 https://creativecommons.org/licenses/by-sa/3.0/\n" : "");
        const license = put(`licenses/${snapshot}/${id}.txt`, notice);
        return {
            ...info,
            license,
            ...packed(
                `themes/${snapshot}/${id}`,
                zipSync(items, { level: 0, mtime: new Date(2000, 0, 1) }),
                items[`${dir}screenshot1.png`] ?? items[`${dir}background_480x272.png`],
            ),
        };
    });
if (!themes.length) throw Error("No themes");
const catalog = { sounds, themes };
for (const [id, resources] of Object.entries(catalog))
    put(`catalog/${id}-${digest(Buffer.from(JSON.stringify(resources))).slice(0, 16)}.json`, JSON.stringify(resources));
const index = JSON.stringify(catalog);
put(`catalog/history/${digest(Buffer.from(index))}.json`, index);
put("catalog/index.json", index);
console.log(
    "Catalog",
    sounds.length,
    themes.length,
    "mirror",
    themes.filter((t) => "path" in t).map((t) => t.id),
    output,
);
for (const [path, data] of files) {
    const dest = join(output, path);
    mkdirSync(join(dest, ".."), { recursive: true });
    writeFileSync(dest, data);
}
if (publish) {
    const { COS_SECRET_ID: SecretId, COS_SECRET_KEY: SecretKey } = process.env;
    if (!SecretId || !SecretKey) throw Error("Missing COS credentials");
    const client = new COS({ SecretId, SecretKey });
    for (const [path, Body] of files) {
        const mime: Record<string, string> = {
            zip: "application/zip",
            json: "application/json",
            png: "image/png",
            wav: "audio/wav",
            txt: "text/plain",
        };
        const mutable = path === "catalog/index.json";
        const options = { Bucket: "web-static-1322839452", Region: "ap-guangzhou", Key: `edgetx/${path}` };
        const existing = mutable
            ? undefined
            : await client.headObject(options).catch((e: { statusCode: number }) => {
                  if (e.statusCode !== 404) throw Error(`COS HEAD ${path}`);
                  return undefined;
              });
        if (!existing)
            await client.putObject({
                ...options,
                Body,
                ContentType: mime[path.split(".").pop()!],
                CacheControl: mutable ? "no-cache, max-age=0, must-revalidate" : "public, max-age=31536000, immutable",
            });
        const url = base + path;
        const headers = execFileSync("curl", [
            "-fsSI",
            "--http1.1",
            "--retry",
            "3",
            "--retry-all-errors",
            "--max-time",
            "20",
            "-H",
            "Origin: https://betaflight.hs-fpv.com",
            url,
        ]).toString();
        if (!/^access-control-allow-origin: (\*|https:\/\/betaflight\.hs-fpv\.com)\s*$/im.test(headers))
            throw Error(`CDN CORS ${path}`);
        const served = get(url, "https://bf.hs-fpv.com");
        if (digest(served) !== digest(Body)) {
            // The COS bucket recompresses PNGs on upload. Verify preview dimensions and compare CDN bytes to the stored object.
            if (
                !path.startsWith("previews/") ||
                !path.endsWith(".png") ||
                !served.subarray(0, 24).equals(Body.subarray(0, 24))
            )
                throw Error(`CDN digest ${path}`);
            const original = await client.getObject(options);
            if (digest(original.Body as Buffer) !== digest(served)) throw Error(`COS digest ${path}`);
        }
        console.log("Verified", path);
    }
}
