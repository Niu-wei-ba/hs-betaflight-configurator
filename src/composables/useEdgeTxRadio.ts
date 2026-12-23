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

import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch, type Ref } from "vue";
import { useAircraftTelemetry } from "./useAircraftTelemetry";
import type { ScriptEntry, Variant } from "@/js/edgetx/lua/catalog";
import { sensorDefinitions } from "@/js/edgetx/simulator/aircraft";
import { clearTrial, prepareTrial } from "@/js/edgetx/simulator/luaTrial";
import type { RemoteControls } from "@/js/edgetx/simulator/gxProbe";
import { WasmRunner } from "../../libraries/edgetx/wasm-runner";
import gx12 from "../../libraries/edgetx/edgetx-gx12-simulator.wasm?url";
import tx16s from "../../libraries/edgetx/edgetx-tx16s-simulator.wasm?url";
import firstMonoModel from "@/js/edgetx/simulator/gx12-model00.yml?raw";
import firstColorModel from "@/js/edgetx/simulator/tx16s-model1.yml?raw";
import colorDemo from "@/js/edgetx/simulator/HScolor.lua?raw";
import demo from "@/js/edgetx/simulator/HSdemo.lua?raw";
import {
    preferredRadio,
    rememberRadio,
    decodeLcd,
    decodeColorLcd,
    radios,
    type RadioModel,
    keys,
    luaPath,
    stickMode,
    type LuaKind,
    type RadioKey,
} from "@/js/edgetx/simulator/radio";

const firmware = { gx12, tx16s };
const channelBytes = 32 * Int16Array.BYTES_PER_ELEMENT;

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

function lockCard(card: string, label: string) {
    return new Promise<() => void>((acquired, reject) => {
        void navigator.locks
            .request(card, { ifAvailable: true }, (lock) => {
                if (!lock) throw Error(`另一页正在使用这台 ${label}。请先在那一页关机。`);
                return new Promise<void>((release) => acquired(release));
            })
            .catch(reject);
    });
}

interface Script {
    path: string;
    text: string;
}

async function installScript(card: string, { path, text }: Script, signal: AbortSignal) {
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
    const telemetry = useAircraftTelemetry();
    const needsDiscovery = ref(false);
    const model = ref<RadioModel>(preferredRadio());
    const profile = computed(() => radios[model.value]);
    const color = computed(() => model.value === "tx16s");
    const position = ref(1);
    const phase = ref<"off" | "starting" | "on" | "saving">("off");
    const running = computed(() => phase.value === "on");
    const installing = ref(false);
    const progress = ref<number>();
    const trial = shallowRef<{ name: string; variant: Variant }>();
    const busy = computed(() => installing.value || phase.value === "starting" || phase.value === "saving");
    const lifetime = new AbortController();
    let teleTimer: number | undefined;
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
    const localSticks = [2048, 2048, 2048, 2048];
    const localSwitches = Array<number>(8).fill(-1);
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
        telemetry.reset();
        cancelAnimationFrame(frame);
        window.clearTimeout(teleTimer);
        trial.value = undefined;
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
        telemetry.panel.gps.stop();
        dispose();
        error.value = reason instanceof Error ? reason.message : "模拟器启动失败，请重试。";
    }

    function render(runner: WasmRunner, ptr: number, lcdSize: number) {
        const ex = runner.exports!;
        const context = canvas.value?.getContext("2d");
        if (!context) throw Error("无法初始化遥控器屏幕。");
        const { width, height } = profile.value;
        const image = context.createImageData(width, height);
        const decode = color.value ? decodeColorLcd : decodeLcd;
        const start = performance.now();
        let lastUpdate = 0;
        function draw(now: number) {
            if (session !== runner) return;
            try {
                if (ex.simuLcdChanged()) {
                    const data = runner.copyLcd(lcdSize);
                    if (data) {
                        decode(data, image.data);
                        context!.putImageData(image, 0, 0);
                        ex.simuLcdFlushed();
                    }
                }
                if (phase.value === "starting") {
                    if (runner.isBootComplete()) {
                        telemetry.init(ex);
                        phase.value = "on";
                        status.value = "运行中";
                        if (trial.value && !color.value) {
                            teleTimer = window.setTimeout(() => {
                                key("TELE", true);
                                teleTimer = window.setTimeout(() => key("TELE", false), 120);
                            }, 450);
                        }
                    } else if (now - start > 30000) throw Error("固件启动超时，请检查运行日志后重试。");
                }
                if (running.value)
                    telemetry.tick(now, ex, ptr + channelBytes, trial.value?.variant.bundle === "wingman");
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
            const normal = `hs-${model.value}`;
            const { width, height, depth, inputs, switches: switchCount, label } = profile.value;
            const unlock = await lockCard(normal, label);
            if (signal.aborted) return unlock();
            release = unlock;
            const card = trial.value ? await prepareTrial(model.value, trial.value.variant, signal) : normal;
            signal.throwIfAborted();
            if (script) await installScript(card, script, signal);
            signal.throwIfAborted();
            try {
                await runner.initFs(card);
            } catch (reason) {
                throw Error("无法打开虚拟 SD 卡，请检查浏览器的站点存储权限。", { cause: reason });
            }
            const files = await runner.fsListFiles();
            // Seed new cards only. Existing models keep their own sensor IDs and mix references.
            const settings = await runner.fsReadTextFile("/RADIO/radio.yml");
            needsDiscovery.value = false;
            if (!files.some((path) => /^\/(MODELS|RADIO)\//i.test(path))) {
                const initial = color.value ? firstColorModel : firstMonoModel;
                const path = color.value ? "/MODELS/model1.yml" : "/MODELS/model00.yml";
                await runner.fsWriteFile(
                    path,
                    new TextEncoder().encode(`${initial.trimEnd()}\n${sensorDefinitions()}`).buffer,
                );
            } else if (!trial.value) {
                const name = color.value
                    ? (settings?.match(/^currModelFilename:\s*"([\w.-]+\.yml)"/m)?.[1] ?? "model1.yml")
                    : `model${(settings?.match(/^currModel:\s*(\d+)/m)?.[1] ?? "0").padStart(2, "0")}.yml`;
                const activeModel = await runner.fsReadTextFile(`/MODELS/${name}`);
                needsDiscovery.value = !!activeModel && !/^[ \t]*label:[ \t]*"?GPS"?[ \t]*$/m.test(activeModel);
            }
            const demoPath = "/SCRIPTS/TOOLS/HSdemo.lua";
            if (!trial.value && !files.includes(demoPath)) {
                await runner.fsWriteFile(demoPath, new TextEncoder().encode(color.value ? colorDemo : demo).buffer);
                files.push(demoPath);
            }
            scripts.value = files
                .filter((file) => /^\/(SCRIPTS\/(TOOLS|TELEMETRY)\/[^/]+\.lua|WIDGETS\/[^/]+\/main\.lua)$/i.test(file))
                .sort();
            mode.value = stickMode(settings);
            status.value = `正在启动 ${label}…`;
            await runner.load(firmware[model.value], signal);
            signal.throwIfAborted();
            const ex = runner.exports!;
            if (ex.simuLcdGetWidth() !== width || ex.simuLcdGetHeight() !== height || ex.simuLcdGetDepth() !== depth) {
                throw Error("固件屏幕规格与所选机型不匹配。");
            }
            const lcdSize = (width * height * depth) / 8;
            const throttle = mode.value % 2 === 0 ? 1 : 2;
            localSticks.fill(2048);
            localSticks[throttle] = 0;
            localSwitches.fill(-1);
            position.value = 1;
            for (let i = 0; i < inputs; i++) runner.setAnalog(i, i === throttle || (color.value && i === 5) ? 0 : 2048);
            for (let i = 0; i < switchCount; i++) ex.simuSetSwitch(i, -1);
            ex.simuInit();
            runner.setFatfsPaths("/", "/");
            ex.simuCreateDefaults();
            runner.allocLcd(lcdSize);
            // Allocate before the firmware threads can take the WASM heap lock.
            const ptr = ex.malloc(channelBytes + 64);
            if (!ptr) throw Error("无法分配通道缓冲区。");
            runner.start(false, -new Date().getTimezoneOffset() * 60);
            render(runner, ptr, lcdSize);
        } catch (reason) {
            if (!signal.aborted) fail(reason);
        }
    }

    async function start(script?: Script) {
        if (phase.value !== "off" || lifetime.signal.aborted) return;
        try {
            await bounded(boot(script), 20000, "加载超时，请检查浏览器存储权限和网络后重试。");
        } catch (reason) {
            fail(reason);
        }
    }

    async function stop(restarting = false) {
        const runner = session;
        if (!running.value || !runner) return false;
        if (!restarting) telemetry.panel.gps.stop();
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
            if (trial.value) await clearTrial(model.value);
            dispose();
            return true;
        } catch (reason) {
            fail(reason);
            return false;
        }
    }

    async function changeModel(next: RadioModel) {
        if (!supported || busy.value || model.value === next) return;
        if (running.value && !(await stop())) return;
        model.value = next;
        mode.value = 1;
        scripts.value = [];
        rememberRadio(next);
        await start();
    }

    async function installFromShop(entry: ScriptEntry) {
        if (busy.value || trial.value) return;
        const restart = running.value;
        if (restart && !(await stop(true))) return;
        const { signal } = lifetime;
        if (signal.aborted) return;
        installing.value = true;
        error.value = "";
        status.value = "正在准备安装…";
        let failure = "";
        try {
            const { installToCard } = await import("@/js/edgetx/simulator/shop");
            await installToCard(model.value, entry, signal, (label, percent) => {
                status.value = label;
                progress.value = percent;
            });
        } catch (reason) {
            failure = reason instanceof Error ? reason.message : "安装失败，请重新尝试。";
        } finally {
            progress.value = undefined;
            installing.value = false;
            status.value = "已关机";
        }
        if (signal.aborted) return;
        if (!failure || restart) await start();
        if (failure) error.value ||= failure;
    }

    async function tryScript(name: string, variant: Variant) {
        if (busy.value || trial.value) return;
        if (running.value && !(await stop(true))) return;
        trial.value = { name, variant };
        await start();
    }

    async function exitTrial() {
        if (busy.value || !trial.value) return;
        if (await stop()) await start();
    }

    async function importLua(file: File, kind: LuaKind) {
        if (busy.value) return;
        error.value = "";
        try {
            const target = model.value;
            const path = luaPath(file.name, kind, target);
            if (!file.size || file.size > 512 * 1024) throw Error("请选择 512 KB 以内的非空 Lua 源文件。");
            const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
            if (text.includes("\0") || text.startsWith("\x1b")) throw Error("请选择 Lua 源文件。");
            if (model.value !== target || busy.value) return;
            if (scripts.value.includes(path) && !confirm(`替换虚拟卡中的 ${path}？`)) return;
            if (running.value && !(await stop())) return;
            await start({ path, text });
        } catch (reason) {
            error.value = reason instanceof Error ? reason.message : "读取 Lua 文件失败。";
        }
    }

    function touch(point?: { x: number; y: number }) {
        if (!running.value || !color.value) return;
        if (point) session?.exports?.simuTouchDown(point.x, point.y);
        else session?.exports?.simuTouchUp();
    }

    function auxiliary(i: number) {
        if (!running.value) return;
        if (color.value) {
            position.value = i;
            analog(5, Math.round(((i - 1) * 4096) / 5));
        } else {
            setSwitch(i + 7, switches.value[i - 1] ? -1 : 1);
        }
    }
    function key(name: RadioKey, down: boolean) {
        if (running.value) session?.exports?.simuSetKey(keys[name], Number(down));
    }
    function rotary(steps: number) {
        if (running.value) session?.exports?.simuRotaryEncoderEvent(steps);
    }
    function driveProbe(controls?: RemoteControls) {
        if (!running.value || color.value || !session) return;
        for (let i = 0; i < 4; i++) session.setAnalog(i, controls?.sticks[i] ?? localSticks[i]);
        for (let i = 0; i < 8; i++) session.exports?.simuSetSwitch(i, controls?.switches[i] ?? localSwitches[i]);
    }
    function analog(index: number, value: number) {
        if (!running.value) return;
        if (index < 4) localSticks[index] = value;
        session?.setAnalog(index, value);
    }
    function setSwitch(index: number, value: number) {
        if (!running.value) return;
        if (index >= 8) switches.value[index - 8] = value > 0;
        else localSwitches[index] = value;
        session?.exports?.simuSetSwitch(index, value);
    }
    function trim(index: number, pressed: boolean) {
        if (running.value) session?.exports?.simuSetTrim(index, Number(pressed));
    }
    watch([phase, installing], ([state, writing]) => {
        if (window.parent !== window) {
            window.parent.postMessage(
                { type: "edgetx-simulator-saving", saving: writing || state === "saving" },
                location.origin,
            );
        }
    });
    onMounted(() => void start());
    onBeforeUnmount(() => {
        lifetime.abort();
        dispose();
    });

    return {
        supported,
        aircraft: telemetry.panel,
        needsDiscovery,
        model,
        profile,
        color,
        changeModel,
        position,
        auxiliary,
        touch,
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
        progress,
        trial,
        installFromShop,
        tryScript,
        exitTrial,
        key,
        rotary,
        analog,
        setSwitch,
        trim,
        driveProbe,
    };
}
