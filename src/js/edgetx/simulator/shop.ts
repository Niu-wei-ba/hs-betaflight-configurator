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

import type { ScriptEntry } from "../lua/catalog";
import { installSimulatorLua } from "./luaInstall";
import { radios, type RadioModel } from "./radio";

export async function installToCard(
    model: RadioModel,
    entry: ScriptEntry,
    signal: AbortSignal,
    report: (label: string, percent: number) => void,
) {
    if (!navigator.locks || !navigator.storage?.getDirectory)
        throw Error("当前浏览器无法使用虚拟 SD 卡，请使用桌面版 Chrome 或 Edge。");
    const label = radios[model].label;
    return navigator.locks.request(`hs-${model}`, { ifAvailable: true }, (lock) => {
        if (!lock) throw Error(`另一页正在使用 ${label} 模拟器，请先在那一页保存并关机。`);
        return installSimulatorLua(model, entry, signal, report, (paths) =>
            confirm(`将替换 ${label} 模拟器中的同名文件，是否继续？\n${paths.join("\n")}`),
        );
    });
}
