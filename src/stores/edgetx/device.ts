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
import { saveBackup } from "@/js/edgetx/backup";
import { defineStore } from "pinia";
import {
    Card,
    Imported,
    picker,
    hash,
    key,
    leaf,
    filesAt,
    under,
    join,
    type Disk,
    type Edit,
} from "@/js/edgetx/filesystem";
import {
    apply,
    plan,
    restore,
    historyList,
    progressList,
    forget,
    type Backup,
    type Change,
    type Status,
} from "@/js/edgetx/changes";
import { color, releaseOK, scan, screenOf } from "@/js/edgetx/profiles";
import { exportZip, fromFiles, unpack, packageGroups } from "@/js/edgetx/archive";
import { useConnectionStore } from "@/stores/connection";

export const sections = ["设备概览", "语音管理", "图片管理", "主题管理", "在线资源", "文件管理", "备份恢复"];
export const useRadio = defineStore("edgetx", () => {
    const disk = shallowRef<Disk>(new Imported());
    const info = shallowRef<Awaited<ReturnType<typeof scan>>>();
    const changes = shallowRef<Change[]>([]);
    const percent = ref<number>();
    const recent: Backup[] = [];
    const records = new Map<string, Status>();
    const backups = shallowRef<Backup[]>([]);
    const statuses = ref<Status[]>([]);
    const packages = shallowRef(new Map<string, Edit[]>());
    const category = ref("语音包");
    const current = ref(0),
        screen = ref(""),
        model = ref(""),
        language = ref(""),
        theme = ref("");
    const sound = ref(""),
        image = ref(""),
        imageKind = ref("壁纸");
    const path = ref(""),
        message = ref(""),
        error = ref(""),
        busy = ref(""),
        review = ref(false);
    const live = computed(() => disk.value instanceof Card);
    const scope = computed(() => disk.value.scope);
    const can = (section: string) => !scope.value || key(section) === key(scope.value);
    const isColor = computed(() => color(screen.value));
    const entries = computed(() => info.value?.entries ?? []);
    const canPick = !!picker();
    const modified = computed(() => changes.value.length > 0);
    let session = 0;
    const keepNotice = ref(false);
    watch(current, () => {
        if (!keepNotice.value) message.value = "";
    });
    watch(message, (value, _, cleanup) => {
        if (!value || keepNotice.value) return;
        const timer = window.setTimeout(() => {
            message.value = "";
        }, 3500);
        cleanup(() => window.clearTimeout(timer));
    });
    async function run(label: string, fn: () => Promise<void>, announce = true) {
        if (busy.value) return;
        const id = session;
        percent.value = undefined;
        keepNotice.value = false;
        busy.value = label;
        error.value = "";
        message.value = "";
        try {
            await fn();
            if (announce && id === session && !error.value && !message.value)
                message.value = `${label.replace(/…+$/, "")} · 已完成`;
        } catch (e) {
            if (id === session && (e as Error).name === "AbortError") message.value = "已取消操作";
            else if (id === session) error.value = (e as Error).message || String(e);
        } finally {
            if (session === id) busy.value = "";
        }
    }
    const manual = ref(false);
    const monochrome = computed(() => !!screen.value && !isColor.value);
    function detect(result: Awaited<ReturnType<typeof scan>>) {
        info.value = result;
        if (manual.value || modified.value) return;
        model.value = result.conflict ? "" : result.model;
        screen.value = result.hint;
        if (monochrome.value) {
            category.value = "语音包";
            if ([2, 3].includes(current.value)) current.value = 0;
        }
    }
    function reset() {
        manual.value = false;
        session++;
        disk.value = new Imported();
        info.value = undefined;
        changes.value = [];
        packages.value = new Map();
        current.value = 0;
        category.value = "语音包";
        model.value =
            screen.value =
            language.value =
            theme.value =
            path.value =
            sound.value =
            image.value =
            message.value =
            error.value =
            busy.value =
                "";
        imageKind.value = "壁纸";
        review.value = false;
    }
    function progress(title: string, i: number, total: number) {
        busy.value = `${title} ${i} / ${total}`;
        percent.value = (100 * i) / total;
    }
    async function refresh() {
        const target = disk.value;
        const result = await scan(target, progress);
        if (target !== disk.value) return;
        detect(result);
        language.value =
            result.languages.find((l) => l === language.value) ||
            result.language ||
            (result.languages.length === 1 ? result.languages[0] : "");
        theme.value =
            result.themes.find((t) => t.folder === theme.value)?.folder ||
            result.theme ||
            (result.themes.length === 1 ? result.themes[0].folder : "");
    }
    function open(load: () => Promise<Disk>) {
        if (modified.value && !confirm("放弃待修改清单并切换目录？")) return;
        const id = session;
        void run("正在扫描资源…", async () => {
            const next = await load();
            const result = await scan(next, progress);
            if (id !== session) return;
            reset();
            disk.value = next;
            message.value = `扫描完成 · ${next.name}`;
            detect(result);
            path.value = next.scope;
            language.value = result.language || (result.languages.length === 1 ? result.languages[0] : "");
            theme.value = result.theme || (result.themes.length === 1 ? result.themes[0].folder : "");
        });
    }
    function connect() {
        open(async () => Card.open(await picker()!.call(window, { mode: "read" })));
    }
    function importCard(files: File[]) {
        open(async () => {
            const data =
                files.length === 1 && /\.zip$/i.test(files[0].name)
                    ? await unpack(files[0])
                    : fromFiles(files, !/^(SOUNDS|IMAGES|THEMES)\//i.test(files[0].webkitRelativePath));
            return new Imported(data);
        });
    }
    function choose(value: string) {
        const next = screenOf(value) || value;
        if (modified.value && next !== screen.value && changes.value.some((c) => /^(THEMES|IMAGES)\//i.test(c.path))) {
            if (!confirm("切换屏幕将移除清单中的图片和主题操作。继续？")) return;
            // Cross-directory moves cannot safely be split.
            if (changes.value.some((c) => c.after === null)) {
                error.value = "请先处理包含移动或删除的修改清单";
                return;
            }
            changes.value = changes.value.filter((c) => !/^(THEMES|IMAGES)(\/|$)/i.test(c.path));
        }
        manual.value = true;
        if (next && !color(next)) category.value = "语音包";
        model.value = screenOf(value) ? value : "";
        screen.value = screenOf(value) || value;
        image.value = "";
    }
    async function stage(edits: Edit[]) {
        const target = disk.value;
        const next = await plan(target, edits, changes.value, progress);
        if (target !== disk.value) return;
        message.value = next.length === changes.value.length ? "没有内容差异" : "已加入待修改清单，尚未写入。";
        changes.value = next;
    }
    function queue(edits: Edit[]) {
        return run("检查文件…", () => stage(edits));
    }
    async function loadBackups() {
        backups.value = [...recent, ...(await historyList().catch(() => []))].sort((a, b) => b.time - a.time);
        statuses.value = [...records.values(), ...(await progressList().catch(() => []))];
    }
    async function commit() {
        if (!modified.value || !(disk.value instanceof Card)) return;
        const card = disk.value;
        const conn = useConnectionStore();
        if (conn.connectLock || conn.connectionValid) throw Error("请先断开飞控");
        let started = false;
        conn.connectLock = true;
        try {
            const target = await card.backupTarget();
            busy.value = "正在检查 SD 卡写入权限…";
            await card.permission();
            if (!navigator.locks) throw Error("此环境不支持独占写入，请导出 ZIP");
            await navigator.locks.request("edgetx-write", { ifAvailable: true }, async (lock) => {
                if (!lock) throw Error("其他窗口正在写入");
                const report = (s: string, n?: number) => {
                    busy.value = s;
                    percent.value = n;
                };
                await apply(card, changes.value, report, {
                    async save(b) {
                        await saveBackup(b, await target.create(), report);
                        started = true;
                        recent.unshift({ ...b, name: `${b.name} · ${target.label}` });
                    },
                    async record(state) {
                        records.set(state.id, state);
                    },
                });
                changes.value = [];
                keepNotice.value = true;
                message.value = `备份已保存至 ${target.label}。写入与回读校验完成。请安全弹出磁盘，再在遥控器上重载资源或选择新主题。`;
            });
        } finally {
            conn.connectLock = false;
            review.value = false;
            if (started) {
                await loadBackups().catch(() => {});
                busy.value = "正在重新扫描 SD 卡…";
                percent.value = undefined;
                await refresh().catch(() => {
                    keepNotice.value = true;
                    message.value = "请重新授权目录并检查备份记录。";
                });
            }
        }
    }
    function recover(b: Backup, only?: string) {
        void run("校验备份…", async () => {
            if (!live.value) throw Error("请先连接目标 SD 卡");
            if (!confirm(`从 ${b.name} 恢复到 ${disk.value.name}？请确认是同一张卡。`)) return;
            if (modified.value && !confirm("恢复前会清空当前待修改清单，是否继续？")) return;
            const target = disk.value;
            const undo = await restore(target, b, only);
            if (!undo.length) {
                message.value = "文件已经是备份前的状态";
                return;
            }
            const pending = await plan(target, undo);
            if (target !== disk.value) return;
            changes.value = pending;
            review.value = modified.value;
        });
    }
    function recoverPath(p: string) {
        const b = backups.value.find((b) => b.items.some((c) => key(c.path) === key(p)));
        if (b) recover(b, p);
        else error.value = "没有此文件的修改前备份";
    }
    function erase(id: string) {
        if (confirm("移除此记录及浏览器中的旧副本？电脑上的 ZIP 会保留。"))
            void run("删除备份…", async () => {
                const i = recent.findIndex((b) => b.id === id);
                if (i >= 0) {
                    recent.splice(i, 1);
                    records.delete(id);
                } else await forget(id);
                await loadBackups();
            });
    }
    function archive(paths: string[], name = "EdgeTX.zip") {
        const source = disk.value;
        void run("导出备份…", () =>
            exportZip(
                name,
                async () => {
                    const files: Edit[] = [];
                    for (const p of paths) files.push(...(await filesAt(source, p)));
                    return files;
                },
                true,
            ),
        );
    }
    async function ingest(files: File[] | Blob) {
        const data =
            files instanceof Blob
                ? await unpack(files)
                : files.length === 1 && /\.zip$/i.test(files[0].name)
                  ? await unpack(files[0])
                  : fromFiles(files);
        const result = await packageGroups(data);
        packages.value = result;
    }
    function allowed(group: string) {
        const root = group.split("/")[0];
        return (
            can(root) &&
            (!live.value || releaseOK(info.value?.version ?? "") || !!scope.value) &&
            (key(root) === "sounds" || isColor.value)
        );
    }
    async function install(selected: string[]) {
        if (!selected.length || selected.some((s) => !allowed(s)))
            throw Error("请检查授权目录、屏幕选择及 SD 资源版本。");
        await stage(selected.flatMap((s) => packages.value.get(s) ?? []));
        packages.value = new Map();
        review.value = modified.value;
    }
    async function manage(paths: string[], mode: "删除" | "复制" | "移动" | "重命名", target = "") {
        const edits: Edit[] = [];
        for (const p of paths) {
            const to = mode === "重命名" ? target : join(target, leaf(p));
            if (mode !== "删除" && (under(to, p) || under(p, to))) throw Error("不能复制到自身、父项或子目录");
            const files = await filesAt(disk.value, p);
            if (mode !== "删除") {
                const copies = files.map((e) => ({ ...e, path: to + e.path.slice(p.length) }));
                if (mode !== "复制")
                    for (const copied of copies) {
                        if (
                            copied.data instanceof Blob &&
                            (await hash(await disk.value.read(copied.path))) === (await hash(copied.data))
                        )
                            throw Error(`目标已有相同文件，请改用其他名称 ${copied.path}`);
                    }
                edits.push(...copies);
            }
            if (mode !== "复制") edits.push(...files.map((e) => ({ path: e.path, data: null })));
        }
        await stage(edits);
    }
    return {
        disk,
        info,
        current,
        category,
        manual,
        monochrome,
        screen,
        model,
        language,
        theme,
        sound,
        image,
        imageKind,
        path,
        message,
        error,
        progress,
        percent,
        busy,
        review,
        live,
        scope,
        can,
        isColor,
        entries,
        modified,
        canPick,
        changes,
        backups,
        statuses,
        packages,
        run,
        reset,
        refresh,
        connect,
        importCard,
        choose,
        stage,
        queue,
        loadBackups,
        commit,
        recover,
        recoverPath,
        erase,
        archive,
        ingest,
        allowed,
        install,
        manage,
    };
});
