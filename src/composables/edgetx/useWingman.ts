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
import { computed, onUnmounted, ref, watch } from "vue";
import { decode, convert } from "@/js/edgetx/audio";
import { useRadio } from "@/stores/edgetx/device";
import { isolated } from "@/js/edgetx/lua/installer";
import { wingAsset } from "@/js/edgetx/lua/resources";
import { loadWingman, configChanges, soundDir, type Alarm, type Session } from "@/js/edgetx/wingman";
export function useWingman() {
    const r = useRadio(),
        state = ref<Session>(),
        model = ref(""),
        cfg = computed(() => state.value?.config);
    let player: HTMLAudioElement | undefined,
        src = "",
        active = true;
    function stop() {
        player?.pause();
        if (src) URL.revokeObjectURL(src);
        src = "";
    }
    function clear() {
        stop();
        state.value = undefined;
        model.value = "";
    }
    watch(() => r.disk, clear, { flush: "sync" });
    onUnmounted(() => {
        active = false;
        clear();
    });
    async function read() {
        const d = r.disk;
        const session = await loadWingman(d);
        if (active && r.disk === d) {
            state.value = session;
            if (!session.models.includes(model.value)) model.value = session.models[0] ?? "";
        }
    }
    const load = () => r.run("读取 Flight Wingman 设置…", read);
    const save = () =>
        r.run(
            "核对 Flight Wingman 设置…",
            async () => {
                const d = r.disk,
                    session = state.value;
                if (!session) return;
                const changes = await configChanges(d, session);
                if (!active || r.disk !== d || session !== state.value) return;
                await r.write(isolated(changes, r.changes), "保存 Flight Wingman 设置");
                if (r.disk === d) {
                    state.value = undefined;
                    await read();
                }
            },
            false,
        );
    function upload(k: Alarm, id: string, event: Event) {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        input.value = "";
        if (!file || !state.value) return;
        const current = state.value;
        return r.run(
            "转换为 16 kHz 单声道语音…",
            async () => {
                const source = await decode(file);
                if (source.duration > 30) throw Error("告警语音不能超过 30 秒");
                const { blob } = await convert(source, {
                    start: 0,
                    end: source.duration,
                    rate: 16000,
                    volume: 100,
                    fadeIn: 0,
                    fadeOut: 0,
                });
                if (!active || current !== state.value) return;
                const name = `wm${crypto.randomUUID().slice(0, 6)}.wav`;
                current.uploads[`${soundDir(k)}/${name}`] = blob;
                current.sounds[k].push(name);
                current.config[k].sounds[id] = name;
                r.message = "语音已转换，可先试听。保存设置时写入 SD 卡。";
            },
            false,
        );
    }
    function preview(k: Alarm, name: string) {
        return r.run(
            "加载语音…",
            async () => {
                if (!/^[^/\\]+\.wav$/i.test(name)) throw Error("请重新选择语音文件");
                stop();
                const disk = r.disk;
                const path = `${soundDir(k)}/${name}`;
                const data =
                    state.value?.uploads[path] ??
                    (await disk.read(path)) ??
                    (await wingAsset(path.toLowerCase().replaceAll("/", "__")));
                if (!active || disk !== r.disk || !(data instanceof Blob)) return;
                src = URL.createObjectURL(data);
                player = new Audio(src);
                player.onended = stop;
                await player.play();
            },
            false,
        );
    }
    return { r, model, state, cfg, load, save, preview, upload };
}
