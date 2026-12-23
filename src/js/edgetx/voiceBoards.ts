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

// Hardware facts from EdgeTX (GPL-2.0, https://github.com/EdgeTX/edgetx).
// v2.10.5, v2.11.5, v2.12.6: tools/generate-hw-defs.sh, radio/src/targets/*/hal.h.
// v3.0.0-rc1 and 3.1.0 (68d4858c32): radio/src/boards/hw_defs/*.json.
// FLEX input order includes sliders and external inputs.
interface Layout {
    switches: string;
    threePosition: string;
    analogs: string[];
    buttons: number;
}

const layouts = new Map<string, Layout>();

// Letters omit the common S prefix. ADC switches can also be configured for 3 positions.
function define(boards: string, switches: string, threePosition: string, analogs = "P1 P2", buttons = 0) {
    const layout = { switches, threePosition, analogs: analogs ? analogs.split(" ") : [], buttons };
    for (const board of boards.split(" ")) layouts.set(board, layout);
}

const horus = "P1 P2 P3 SL1 SL2 EXT1 EXT2 EXT3 EXT4";
const sliders = "P1 P2 SL1 SL2";
define("boxer", "ABCDEF", "BC", "P1 P2 P3");
define("bumblebee tprov2", "ABCDEFGH", "AB", "P1 P2", 6);
define("c14", "ABCDEF", "ABCD", sliders);
define("commando8 t8", "ABCD", "BC", "");
define("el18 nv14", "ABCDEFGH", "ABCDEFGH");
define("f16", "ABCDEFGH", "ABCDEG", horus);
define("gx10", "ABCDEFGH", "BCEF", "SL1 SL2", 6);
define("gx12", "ABCDEFGH", "BCEF", sliders, 6);
define("gx15 tx16smk3", "ABCDEFGHIJ", "ABCDEG", "P1 P2 SL1 SL2 EXT1 EXT2", 6);
define("h17", "ABCDEFGHIJ", "ABCDE", "P1 SL1 SL2 P3 P2 EXT1 EXT2");
define("lr3pro tlite", "ABCD", "AB", "");
define("mt12", "ABCD", "A", "P1 P2 P3 P4");
define("n14", "ABCDEF", "ABCD", sliders);
define("nb4p", "AB", "");
define("pa01", "ABCDEF", "BC", "SL1 SL2", 4);
define("pl18", "ABCDEFGH", "BDEFGH", "P1 P2 P3 SL1 SL2");
define("pl18ev", "ABCDEFGH", "BDEFGH", horus);
define("pl18u", "ABCDEFGH", "ABCDEFGH", "P1 P2 P3 SL1 SL2");
define("pocket", "ABCDE", "BC", "P1");
define("st16", "ABCDEFGHIJ", "ABCDEF", sliders, 6);
define("t12", "ABCDGHIJ", "ABCD");
define("t12max t14", "ABCDEF", "CD");
define("t15 t15h7 t15pro v15", "ABCDEF", "ABCD", "P1 P2", 6);
define("t16 t18 tx16s v16 x10 x10express", "ABCDEFGHIJ", "ABCDEG", horus);
define("t18h7", "ABCDEFGH", "ABCDEG", "P1 P2 P3 P4", 6);
define("t20 t20v2", "ABCDEFGHIJ", "CD", "P1 P2 SL1 SL2 SL3 SL4", 6);
define("t22", "ABCDEFGHIJKL", "CD", "P1 P2 SL1 SL2 SL3 SL4", 6);
define("tpro", "ABCDEF", "AB", "P1 P2", 6);
define("tpros", "ABCDEF", "AB");
define("tx12", "ABCDEFIJ", "BCEF");
define("tx12mk2", "ABCDEF", "BCEF");
define("tx15", "ABCDEF", "ABCDEF", "P1 P2", 6);
define("v12", "ABCD", "BC", "P1 P2", 6);
define("v14 v14lcd", "ABCDEF", "BCEF", "P1 P2 P3");
define("x12s", "ABCDEFGHIJ", "ABCDEG", "P1 P2 P3 SL1 SL2 SL3 SL4 JSx JSy");
define("x7", "ABCDFHIJ", "ABCD");
define("x7access", "ABCDFHI", "ABCD");
define("x9d", "ABCDEFGH", "ABCDEG", sliders);
define("x9d+", "ABCDEFGH", "ABCDEG", "P1 P2 P3 SL1 SL2");
define("x9d+2019", "ABCDEFGHI", "ABCDEG", sliders);
define("x9e", "ABCDEFGHIJKLMNOPQR", "ABCDEGIJKLMNOPQR", "P1 P2 P3 P4 SL1 SL2 SL3 SL4");
define("x9lite", "ABCDE", "ABC", "P1");
define("x9lites", "ABCDEFG", "ABC", "P1");
define("xlite", "ABCD", "ABCD");
define("xlites", "ABCDEF", "ABCD");
define("zorro", "ABCDEFGH", "BC");

const since211 = "el18 f16 gx12 nb4p pl18 pl18ev st16 v12 v14".split(" ");
const since212 = "c14 gx10 gx15 h17 pa01 pl18u t15h7 t15pro t18h7 t22 tx15 tx16smk3 v14lcd v15 v16".split(" ");

export function voiceBoard(board: string, version: string) {
    const match = /^(2\.10|2\.11|2\.12|3\.0|3\.1)\.\d+(?:[-+][\w.+-]+)?$/.exec(version);
    if (!match) throw Error("无法识别或暂不支持此 EdgeTX 配置版本");
    const series = match[1];
    const legacy = series === "2.10" || series === "2.11";
    const profile = layouts.get(board === "v12" && legacy ? "v14" : board);
    if (
        !profile ||
        (series === "2.10" && since211.includes(board)) ||
        (legacy && since212.includes(board)) ||
        (series.startsWith("2.") && board === "n14")
    ) {
        throw Error("当前 EdgeTX 版本无法识别此遥控器机型");
    }

    return {
        ...profile,
        analogs: board === "h17" && series === "2.12" ? "P1 P2 P3 SL1 SL2 EXT1 EXT2".split(" ") : profile.analogs,
        custom: board === "gx12" && !legacy ? "AD" : "",
        flex: ["tx16s", "tx16smk3", "f16", "v16", "mt12"].includes(board) ? 2 : 0,
        legacy,
        maxName: series === "2.10" && !["x9d", "x9d+", "x9d+2019", "x9e"].includes(board) ? 6 : 8,
    };
}
