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

import { Card, hash, leaf } from "../filesystem";
import { validateFiles, type Variant } from "../lua/catalog";
import { encodeTable } from "../luaTable";
import { addBattery, defaults } from "../wingman";
import type { RadioModel } from "./radio";
import { simulatorDisk } from "./virtualCard";

// Wingman checks the model's sensor definitions at startup, even without a receiver.
// CRSF label, frame ID, instance, EdgeTX unit and precision. No readings are injected.
const wingmanSensors = [
    ["RxBt", 8, 0, 1, 1],
    ["Curr", 8, 1, 2, 1],
    ["Capa", 8, 2, 14, 0],
    ["1RSS", 20, 0, 29, 0],
    ["RQly", 20, 2, 13, 0],
    ["RFMD", 20, 5, 0, 0],
    ["GPS", 2, 0, 40, 0],
    ["GSpd", 2, 2, 7, 1],
    ["Hdg", 2, 3, 20, 2],
    ["Sats", 2, 5, 0, 0],
] as const;

function sensorDefinitions() {
    const sensors = wingmanSensors.map(
        ([label, id, instance, unit, prec], index) => `   ${index}:
      type: TYPE_CUSTOM
      id1:
         id: ${id}
      id2:
         instance: ${instance}
      label: "${label}"
      unit: ${unit}
      prec: ${prec}
`,
    );
    return `telemetrySensors:\n${sensors.join("")}`;
}

export function trialModel(variant: Variant) {
    const sensors = variant.bundle === "wingman" ? sensorDefinitions() : "";
    const header = `semver: 3.1.0\nheader:\n   name: "LUA TEST"\n${sensors}`;
    if (variant.type === "TELEMETRY") {
        const main = variant.files.find(({ path }) => /^SCRIPTS\/TELEMETRY\/[\w-]{1,6}\.lua$/.test(path));
        if (!main) return;
        const name = leaf(main.path).slice(0, -4);
        return {
            path: "MODELS/model00.yml",
            text: `${header}screens:
   0:
      type: SCRIPT
      u:
         script:
            file: "${name}"
`,
        };
    }
    if (variant.type === "WIDGETS") {
        const directory = variant.files.find(({ path }) => path.endsWith("/main.lua"))?.path.split("/")[1];
        // EdgeTX binds the case-sensitive registration name returned by main.lua.
        const name = variant.bundle === "wingman" ? "Wingman" : directory;
        if (!name || !/^[\w.-]+$/.test(name)) return;
        return {
            path: "MODELS/model1.yml",
            text: `${header}screenData:
   0:
      LayoutId: Layout1x1
      layoutData:
         zones:
            0:
               widgetName: "${name}"
`,
        };
    }
}

// A separate card lets the firmware save its generated layout without touching any user model.
export async function prepareTrial(model: RadioModel, variant: Variant, signal: AbortSignal) {
    validateFiles(variant);
    const demo = trialModel(variant);
    if (!demo || (model === "tx16s") !== (variant.type === "WIDGETS")) throw Error("此脚本不支持独立试运行。");
    const source = await simulatorDisk(model);
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("edgetx-web");
    const id = `hs-${model}-trial`;
    signal.throwIfAborted();
    await root.removeEntry(id, { recursive: true }).catch((e) => {
        if (e.name !== "NotFoundError") throw e;
    });
    const folder = await root.getDirectoryHandle(id, { create: true });
    const target = await Card.open(folder as Parameters<typeof Card.open>[0]);
    await target.put("LOGS", "dir");
    await target.put("MODELS", "dir");
    await target.put(demo.path, new Blob([demo.text]));
    for (const file of variant.files) {
        signal.throwIfAborted();
        const data = await source.read(file.path);
        if (!(data instanceof Blob) || data.size !== file.bytes || (await hash(data)) !== file.sha256)
            throw Error("虚拟卡上的脚本与商店版本不符，请重新安装。");
        let dir = folder;
        for (const part of file.path.split("/").slice(0, -1))
            dir = await dir.getDirectoryHandle(part, { create: true });
        await target.put(file.path, data);
    }
    if (variant.bundle === "wingman") {
        const { LIPONY } = defaults();
        addBattery(LIPONY, leaf(demo.path));
        await target.put("SCRIPTS/LIPONY/config.lua", new Blob([`return ${encodeTable(LIPONY)}\n`]));
    }
    return id;
}
