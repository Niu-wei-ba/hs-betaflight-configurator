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

import { computed, onBeforeUnmount, onMounted, ref, watch, type Ref } from "vue";
import { WasmRunner } from "../../libraries/edgetx/wasm-runner";
import firmware from "../../libraries/edgetx/edgetx-gx12-simulator.wasm?url";
import demo from "@/js/edgetx/simulator/HSdemo.lua?raw";
import { decodeLcd, keys, luaPath, stickMode, type LuaKind, type RadioKey } from "@/js/edgetx/simulator/radio";

const card = "hs-gx12";
const demoPath = "/SCRIPTS/TOOLS/HSdemo.lua";

async function bounded<T>(work: Promise<T>, ms: number, message: string) {
    let timer: number | undefined;
    const timeout = new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(Error(message)), ms);
    });
    try {
        return await Promise.race([work, timeout]);
    } finally {
        window.clearTimeout(timer);
    }
}

function lockCard() {
    return new Promise<() => void>((acquired, reject) => {
        void navigator.locks
            .request(card, { ifAvailable: true }, (lock) => {
                if (!lock) throw Error("另一页正在使用这台 GX12。请先在那一页关机。");
                return new Promise<void>((release) => acquired(release));
            })
            .catch(reject);
    });
}

interface Script {
    path: string;
    text: string;
}

async function installScript({ path, text }: Script, signal: AbortSignal) {
    const [, , kind, filename] = path.split("/");
    const root = await navigator.storage.getDirectory();
    const store = await root.getDirectoryHandle("edgetx-web", { create: true });
    const radio = await store.getDirectoryHandle(card, { create: true });
    const scripts = await radio.getDirectoryHandle("SCRIPTS", { create: true });
    const directory = await scripts.getDirectoryHandle(kind, { create: true });
    const file = await directory.getFileHandle(filename, { create: true });
    const writer = await file.createWritable();
    await writer.write(text);
    if (signal.aborted) {
        await writer.abort();
        signal.throwIfAborted();
    }
    await writer.close();
    if ((await (await file.getFile()).text()) !== text) throw Error("虚拟卡上的 Lua 脚本未通过回读检查。");
    try {
        await directory.removeEntry(`${filename}c`);
    } catch (error) {
        if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
    }
}

export function useEdgeTxRadio(canvas: Readonly<Ref<HTMLCanvasElement | null>>) {
    const supported =
        window.crossOriginIsolated &&
        typeof SharedArrayBuffer === "function" &&
        !!navigator.storage?.getDirectory &&
        !!navigator.locks;
    const phase = ref<"off" | "starting" | "on" | "saving">("off");
    const running = computed(() => phase.value === "on");
    const busy = computed(() => phase.value === "starting" || phase.value === "saving");
    const mode = ref(1);
    const status = ref("已关机");
    const error = ref("");
    const scripts = ref<string[]>([]);
    const channels = ref<number[]>([]);
    const switches = ref<boolean[]>([]);
    const logs = ref<string[]>([]);
    const sound = ref(false);
    let audio: AudioContext | undefined;
    let nextSample = 0;
    let session: WasmRunner | undefined;
    let controller: AbortController | undefined;
    let release: (() => void) | undefined;
    let frame = 0;
    let saved: (() => void) | undefined;

    function setSound() {
        if (!sound.value) {
            audio ??= new AudioContext({ sampleRate: 32000 });
            void audio.resume();
        } else if (audio) void audio.suspend();
        sound.value = !sound.value;
        nextSample = 0;
    }

    function play(samples: Int16Array) {
        if (!sound.value || audio?.state !== "running") return;
        const buffer = audio.createBuffer(1, samples.length, 32000);
        const output = buffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) output[i] = samples[i] / 32768;
        const source = audio.createBufferSource();
        source.buffer = buffer;
        source.connect(audio.destination);
        if (nextSample < audio.currentTime || nextSample > audio.currentTime + 0.5)
            nextSample = audio.currentTime + 0.05;
        source.start(nextSample);
        nextSample += buffer.duration;
    }

    function trace(message: string) {
        const line = message.trim();
        if (phase.value === "saving" && line.endsWith(": sdDone")) saved?.();
        if (!line || line.startsWith("[fs-worker] channel")) return;
        logs.value = [...logs.value.slice(-59), line.slice(0, 500)];
        if (phase.value === "starting" && line.includes("YAML model")) status.value = "正在加载模型…";
        if (phase.value !== "saving" && /^\[worker (error|rejection)\]/.test(line)) {
            fail(Error("固件线程异常，请查看运行日志后重新开机。"));
        }
    }

    function dispose() {
        cancelAnimationFrame(frame);
        controller?.abort();
        session?.stopSim();
        session?.terminateFs();
        session = undefined;
        saved = undefined;
        if (audio) {
            void audio.close();
            audio = undefined;
            sound.value = false;
        }
        release?.();
        release = undefined;
        switches.value = [];
        channels.value = [];
        phase.value = "off";
        status.value = "已关机";
    }

    function fail(reason: unknown) {
        dispose();
        error.value = reason instanceof Error ? reason.message : "模拟器启动失败，请重试。";
    }

    function render(runner: WasmRunner, ptr: number) {
        const ex = runner.exports!;
        const context = canvas.value?.getContext("2d");
        if (!context) throw Error("无法初始化 GX12 屏幕。");
        const image = context.createImageData(128, 64);
        const start = performance.now();
        let lastUpdate = 0;
        function draw(now: number) {
            if (session !== runner) return;
            try {
                if (ex.simuLcdChanged()) {
                    const data = runner.copyLcd(1024);
                    if (data) {
                        decodeLcd(data, image.data);
                        context!.putImageData(image, 0, 0);
                        ex.simuLcdFlushed();
                    }
                }
                if (phase.value === "starting") {
                    if (runner.isBootComplete()) {
                        phase.value = "on";
                        status.value = "运行中";
                    } else if (now - start > 30000) throw Error("固件启动超时，请检查运行日志后重试。");
                }
                if (running.value && now - lastUpdate >= 75) {
                    lastUpdate = now;
                    const count = ex.simuCopyChannelOutputs(ptr, 32);
                    const values = new Int16Array(ex.memory.buffer, ptr, count);
                    if (channels.value.length !== count || values.some((v, i) => channels.value[i] !== v)) {
                        channels.value = Array.from(values);
                    }
                }
                frame = requestAnimationFrame(draw);
            } catch (reason) {
                fail(reason);
            }
        }
        frame = requestAnimationFrame(draw);
    }

    async function boot(script?: Script) {
        if (!supported || phase.value !== "off") return;
        phase.value = "starting";
        error.value = "";
        status.value = "正在打开虚拟 SD 卡…";
        logs.value = [];
        controller = new AbortController();
        const { signal } = controller;
        const runner = new WasmRunner((line) => {
            if (!signal.aborted) trace(line);
        }, play);
        session = runner;
        try {
            const unlock = await lockCard();
            if (signal.aborted) return unlock();
            release = unlock;
            if (script) await installScript(script, signal);
            signal.throwIfAborted();
            try {
                await runner.initFs(card);
            } catch (reason) {
                throw Error("无法打开虚拟 SD 卡，请检查浏览器的站点存储权限。", { cause: reason });
            }
            const files = await runner.fsListFiles();
            if (!files.includes(demoPath)) {
                await runner.fsWriteFile(demoPath, new TextEncoder().encode(demo).buffer);
                files.push(demoPath);
            }
            scripts.value = files.filter((file) => /^\/SCRIPTS\/(TOOLS|TELEMETRY)\/[^/]+\.lua$/i.test(file)).sort();
            mode.value = stickMode(await runner.fsReadTextFile("/RADIO/radio.yml"));
            status.value = "正在启动 EdgeTX…";
            await runner.load(firmware, signal);
            signal.throwIfAborted();
            const ex = runner.exports!;
            const throttle = mode.value % 2 === 0 ? 1 : 2;
            for (let i = 0; i < 8; i++) runner.setAnalog(i, i === throttle ? 0 : 2048);
            for (let i = 0; i < 14; i++) ex.simuSetSwitch(i, -1);
            ex.simuInit();
            runner.setFatfsPaths("/", "/");
            ex.simuCreateDefaults();
            runner.allocLcd(1024);
            // Allocate before the firmware threads can take the WASM heap lock.
            const ptr = ex.malloc(32 * 2);
            if (!ptr) throw Error("无法分配通道缓冲区。");
            runner.start(false, -new Date().getTimezoneOffset() * 60);
            render(runner, ptr);
        } catch (reason) {
            if (!signal.aborted) fail(reason);
        }
    }

    async function start(script?: Script) {
        if (phase.value !== "off") return;
        try {
            await bounded(boot(script), 20000, "加载超时，请检查浏览器存储权限和网络后重试。");
        } catch (reason) {
            fail(reason);
        }
    }

    async function stop() {
        const runner = session;
        if (!running.value || !runner) return false;
        phase.value = "saving";
        status.value = "正在保存模型…";
        cancelAnimationFrame(frame);
        try {
            // This build emits sdDone after flushing the virtual card. A fixed delay can cut slow writes short.
            const flushed = new Promise<void>((resolve) => {
                saved = resolve;
            });
            // The firmware signals shutdown before attempting a join, which browsers forbid on the UI thread.
            try {
                runner.exports?.simuStop();
            } catch (reason) {
                if (!(reason instanceof WebAssembly.RuntimeError || reason instanceof TypeError)) throw reason;
            }
            await bounded(flushed, 15000, "固件未确认保存，请重新开机检查模型数据。");
            runner.stopSim();
            await bounded(runner.stopFs(), 3000, "虚拟 SD 卡关闭超时，请重新开机核对设置。");
            dispose();
            return true;
        } catch (reason) {
            fail(reason);
            return false;
        }
    }

    async function importLua(file: File, kind: LuaKind) {
        if (busy.value) return;
        error.value = "";
        try {
            const path = luaPath(file.name, kind);
            if (!file.size || file.size > 512 * 1024) throw Error("请选择 512 KB 以内的非空 Lua 源文件。");
            const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
            if (text.includes("\0") || text.startsWith("\x1b")) throw Error("请选择 Lua 源文件。");
            if (scripts.value.includes(path) && !confirm(`替换虚拟卡中的 ${path}？`)) return;
            if (running.value && !(await stop())) return;
            await start({ path, text });
        } catch (reason) {
            error.value = reason instanceof Error ? reason.message : "读取 Lua 文件失败。";
        }
    }

    function key(name: RadioKey, down: boolean) {
        if (running.value) session?.exports?.simuSetKey(keys[name], Number(down));
    }
    function rotary(steps: number) {
        if (running.value) session?.exports?.simuRotaryEncoderEvent(steps);
    }
    function analog(index: number, value: number) {
        if (running.value) session?.setAnalog(index, value);
    }
    function setSwitch(index: number, value: number) {
        if (!running.value) return;
        if (index >= 8) switches.value[index - 8] = value > 0;
        session?.exports?.simuSetSwitch(index, value);
    }
    function trim(index: number, pressed: boolean) {
        if (running.value) session?.exports?.simuSetTrim(index, Number(pressed));
    }
    watch(phase, (state) => {
        if (window.parent !== window) {
            window.parent.postMessage({ type: "edgetx-simulator-saving", saving: state === "saving" }, location.origin);
        }
    });
    onMounted(() => void start());
    onBeforeUnmount(dispose);

    return {
        supported,
        phase,
        running,
        busy,
        mode,
        status,
        error,
        scripts,
        logs,
        channels,
        switches,
        sound,
        setSound,
        start,
        stop,
        importLua,
        key,
        rotary,
        analog,
        setSwitch,
        trim,
    };
}
