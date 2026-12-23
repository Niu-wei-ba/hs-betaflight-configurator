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

import { computed, ref, shallowRef, watch } from "vue";
import { defineStore } from "pinia";
import { simulatorSection, useRadio } from "./device";
import { exportZip, unpack } from "@/js/edgetx/archive";
import { readBackup } from "@/js/edgetx/backup";
import type { Backup, Change } from "@/js/edgetx/changes";
import type { Disk, Edit } from "@/js/edgetx/filesystem";
import type { ScriptEntry, Variant } from "@/js/edgetx/lua/catalog";
import {
    inScope,
    inspect,
    isolated,
    prepareScript,
    recoverScript,
    variantFor,
    type Installed,
} from "@/js/edgetx/lua/installer";
import { builtins, online, loadFile, instructions } from "@/js/edgetx/lua/resources";
import { installToCard } from "@/js/edgetx/simulator/shop";
import { rememberRadio, type RadioModel } from "@/js/edgetx/simulator/radio";

type Review = {
    entry: ScriptEntry;
    variant: Variant;
    disk: Disk;
    screen: string;
    action: string;
    changes: Change[];
    conflicts: string[];
    state: Installed;
    backup?: Backup;
};
export const useLuaStore = defineStore("edgetx-lua", () => {
    const r = useRadio();
    const entries = shallowRef(builtins);
    const screen = computed(() => (r.model || r.manual ? r.screen : ""));
    const review = shallowRef<Review>();
    const launch = shallowRef<{ model: RadioModel; id: string }>();
    const tutorial = shallowRef<ScriptEntry>();
    const statuses = shallowRef(new Map<string, Installed>());
    const loading = ref(false),
        checking = ref(false),
        notice = ref(""),
        scanError = ref("");
    let controller = new AbortController();
    let generation = 0;
    async function refresh(manual = false) {
        controller.abort();
        controller = new AbortController();
        const { signal } = controller;
        loading.value = true;
        try {
            const next = await online(signal);
            if (signal.aborted || review.value) return;
            entries.value = next;
            notice.value = "";
            if (manual) r.message = "Lua 商店已刷新，索引签名验证通过。";
        } catch (e) {
            if (signal.aborted) return;
            entries.value = builtins;
            notice.value = "在线索引不可用，仅展示内置脚本。";
            if (manual) r.error = `${notice.value} ${(e as Error).message}`;
        } finally {
            if (!signal.aborted) loading.value = false;
        }
    }
    function leave() {
        controller.abort();
        loading.value = false;
        review.value = undefined;
        tutorial.value = undefined;
    }
    watch([() => r.disk, screen], () => {
        review.value = undefined;
        tutorial.value = undefined;
    });
    watch(
        [entries, () => r.info, screen, () => r.current],
        async () => {
            const id = ++generation;
            statuses.value = new Map();
            scanError.value = "";
            checking.value = false;
            if (!r.live || !screen.value || r.current !== 4) return;
            const found = new Map<string, Installed>();
            checking.value = true;
            try {
                for (const a of entries.value) {
                    const v = variantFor(a, screen.value);
                    if (v && inScope(r.disk, v)) found.set(a.id, await inspect(r.disk, v));
                    if (id !== generation) return;
                }
                statuses.value = found;
            } catch (e) {
                if (id === generation) scanError.value = (e as Error).message;
            } finally {
                if (id === generation) checking.value = false;
            }
        },
        { immediate: true },
    );
    function installToSimulator(entry: ScriptEntry, model: RadioModel) {
        return r.run(
            "正在准备模拟器…",
            async () => {
                if (!entries.value.includes(entry)) throw Error("商店资源已更新，请重新选择脚本。");
                const { signal } = controller;
                await installToCard(model, entry, signal, (label, percent) => {
                    if (signal.aborted) return;
                    r.busy = label;
                    r.percent = percent;
                });
                signal.throwIfAborted();
                rememberRadio(model);
                launch.value = { model, id: entry.id };
                r.current = simulatorSection;
            },
            false,
        );
    }
    function download(a: ScriptEntry, variant?: Variant) {
        const selection = variant ? { ...a, variants: [variant] } : a;
        const suffix = variant ? (variant.type === "WIDGETS" ? "-color" : "-mono") : "";
        return r.run("打包脚本…", () =>
            exportZip(`${a.id}-${a.version}${suffix}.zip`, async () => {
                const edits: Edit[] = [];
                const files = [
                    ...new Map(selection.variants.flatMap((v) => v.files.map((f) => [f.path, f] as const))).values(),
                ];
                for (const [i, f] of files.entries()) {
                    r.progress("下载并校验脚本", i + 1, files.length);
                    edits.push({ path: f.path, data: await loadFile(a, f, controller.signal) });
                }
                edits.push({ path: "使用说明.txt", data: new Blob([instructions(selection)]) });
                return edits;
            }),
        );
    }
    function prepare(entry: ScriptEntry, mode: "安装" | "卸载" | "恢复", source?: Backup | File) {
        return r.run(
            "检查安装目录…",
            async () => {
                const disk = r.disk,
                    size = screen.value,
                    variant = variantFor(entry, size);
                if (!r.live || !variant || !inScope(disk, variant)) throw Error("请核对屏幕型号和授权目录");
                const { signal } = controller;
                let changes: Change[], conflicts: string[], state: Installed, backup: Backup | undefined;
                let action: string = mode;
                if (mode === "恢复") {
                    r.busy = "正在读取并校验备份…";
                    backup = source instanceof File ? await readBackup(await unpack(source, true)) : source;
                    if (!backup) throw Error("请选择写入前保存的备份 ZIP");
                    state = await inspect(disk, variant);
                    ({ changes, conflicts } = await recoverScript(disk, variant, backup, r.changes));
                } else {
                    const contents: Blob[] | null = mode === "安装" ? [] : null;
                    if (contents) {
                        for (const [i, file] of variant.files.entries()) {
                            r.progress("正在获取脚本", i, variant.files.length);
                            contents.push(await loadFile(entry, file, signal));
                            r.progress("SHA-256 校验通过", i + 1, variant.files.length);
                        }
                    }
                    r.busy = "正在核对文件和编译缓存…";
                    r.percent = undefined;
                    ({ changes, conflicts, state } = await prepareScript(disk, entry, variant, r.changes, contents));
                    if (contents)
                        action =
                            (
                                {
                                    已安装: "重新安装",
                                    可更新: "更新",
                                    文件缺失: "修复",
                                    同名冲突: "替换",
                                    本地已修改: "替换",
                                } as Record<string, string>
                            )[state.state] || mode;
                }
                if (signal.aborted || disk !== r.disk || size !== screen.value) return;
                review.value = { entry, variant, disk, screen: size, changes, conflicts, state, action, backup };
            },
            false,
        );
    }
    function confirm() {
        const task = review.value;
        if (!task) return;
        return r.run("请选择电脑上的备份文件夹…", async () => {
            if (task.disk !== r.disk || task.screen !== screen.value) throw Error("设备已变化，请重新检查");
            try {
                await r.write(isolated(task.changes, r.changes), task.action + task.entry.name);
                if (!task.backup && task.action !== "卸载") tutorial.value = task.entry;
            } finally {
                review.value = undefined;
            }
        });
    }
    return {
        entries,
        launch,
        installToSimulator,
        review,
        tutorial,
        statuses,
        loading,
        checking,
        scanError,
        notice,
        screen,
        refresh,
        leave,
        download,
        prepare,
        confirm,
    };
});
