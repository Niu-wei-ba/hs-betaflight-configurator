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
// Parse the subset the radio writes. Never evaluate scripts from an SD card.
export function parseTable(source: string) {
    if (source.length > 524288) throw Error("配置文件过大");
    let i = 0;
    function fail(): never {
        throw Error(`无法安全解析 Lua 配置，位置 ${i}`);
    }
    function take(re: RegExp) {
        re.lastIndex = i;
        const m = re.exec(source);
        if (!m) return "";
        i = re.lastIndex;
        return m[0];
    }
    function skip() {
        while (take(/\s+|--(?!\[\[)[^\n]*/y)) continue;
    }
    function token(s: string) {
        skip();
        if (!source.startsWith(s, i)) return false;
        i += s.length;
        return true;
    }
    function value(depth: number): unknown {
        if (depth > 20) fail();
        skip();
        if (token("{")) {
            const result: Record<string, unknown> = Object.create(null);
            let index = 1,
                numeric = false,
                named = false;
            while (!token("}")) {
                let k: unknown;
                if (token("[")) {
                    k = value(depth + 1);
                    if (!token("]") || !token("=")) fail();
                } else {
                    const name = take(/[a-zA-Z_]\w*(?=\s*=)/y);
                    if (name) {
                        k = name;
                        token("=");
                    } else k = index++;
                }
                if (typeof k === "number" && Number.isSafeInteger(k) && k > 0) numeric = true;
                else if (
                    typeof k === "string" &&
                    !["__proto__", "prototype", "constructor", "__v_isRef", "__v_raw"].includes(k)
                )
                    named = true;
                else fail();
                if ((numeric && named) || Object.hasOwn(result, String(k))) fail();
                result[String(k)] = value(depth + 1);
                if (!token(",") && !token(";")) {
                    if (!token("}")) fail();
                    break;
                }
            }
            if (!numeric) return result;
            const list = Object.values(result);
            if (!Object.hasOwn(result, list.length) || Object.keys(result).some((k, n) => Number(k) !== n + 1)) fail();
            return list;
        }
        if (token("true")) return true;
        if (token("false")) return false;
        const num = take(/-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?/y);
        if (num && Number.isFinite(Number(num))) return Number(num);
        const str = take(/"(?:[^"\\\r\n]|\\["\\ntrbf])*"/y);
        if (str) return JSON.parse(str);
        return fail();
    }
    if (!token("return")) fail();
    const data = value(0);
    skip();
    if (i !== source.length || !data || typeof data !== "object" || Array.isArray(data)) fail();
    return data as Record<string, unknown>;
}
export function encodeTable(v: unknown): string {
    if (typeof v === "string" && !Array.from(v).some((c) => c.charCodeAt(0) < 32 && !"\n\t\r\b\f".includes(c)))
        return JSON.stringify(v);
    if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) return String(v);
    if (Array.isArray(v)) return `{${v.map(encodeTable).join(",")}}`;
    if (v && typeof v === "object")
        return `{${Object.entries(v)
            .map(([k, x]) => `[${encodeTable(k)}]=${encodeTable(x)}`)
            .join(",")}}`;
    throw Error("配置含无效字段");
}
