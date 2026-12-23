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

import { webcrypto } from "node:crypto";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { nextTick, type ComponentPublicInstance } from "vue";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import USelectMenu from "@nuxt/ui/components/SelectMenu.vue";
import USelect from "@nuxt/ui/components/Select.vue";
import EdgeTxVoiceBindings from "@/components/tabs/edgetx/EdgeTxVoiceBindings.vue";
import EdgeTxAudioEditor from "@/components/tabs/edgetx/EdgeTxAudioEditor.vue";
import EdgeTxPick from "@/components/tabs/edgetx/EdgeTxPick.vue";
import { Imported } from "@/js/edgetx/filesystem";
import * as audio from "@/js/edgetx/audio";
import { useRadio } from "@/stores/edgetx/device";
import { useVoiceBindings } from "@/stores/edgetx/voice";

const radio = `semver: 2.12.6
board: boxer
ttsLanguage: cn
currModelFilename: model1.yml
switchConfig:
   SA:
      type: 2POS
   SB:
      type: 3POS
`;
const global = `customFn:
   0:
      swtch: "SB2"
      func: PLAY_TRACK
      def: "down,1,!1x"
`;
const primary = "MODELS/model1.yml";
const other = "MODELS/model2.yml";
const third = "MODELS/model3.yml";
const upper = "SOUNDS/cn/up.wav";
const middle = "SOUNDS/cn/mid.wav";
const wav = audio.encode(new Float32Array(160), 16000, 100, 0, 0).blob;

async function card(withGlobal = false, modelFunctions = "") {
    const r = useRadio();
    r.disk = new Imported([
        { path: "RADIO/radio.yml", data: new Blob([radio, withGlobal ? global : ""]) },
        { path: primary, data: new Blob(["semver: 2.12.6\nheader:\n   name: First\n", modelFunctions]) },
        { path: other, data: new Blob(["semver: 2.12.6\nheader:\n   name: Second\n"]) },
        { path: third, data: new Blob(["semver: 2.12.6\nheader:\n   name: Third\n"]) },
        { path: upper, data: wav },
        { path: middle, data: wav },
        { path: "SOUNDS/cn/down.wav", data: wav },
    ]);
    await r.run("读取语音", r.refresh);
    r.sound = upper;
    return r;
}

function button(wrapper: VueWrapper, label: string) {
    const found = wrapper.findAll("button").find((b) => b.text() === label);
    if (!found) throw Error(`${label} missing in ${wrapper.text()}`);
    return found;
}

async function choose(wrapper: VueWrapper, id: string, value: string | string[]) {
    const menu = wrapper
        .findAllComponents<ComponentPublicInstance<{ id: string; items: { value: string }[] }>>(USelectMenu)
        .find((el) => el.props("id") === id);
    if (!menu) throw Error(`${id} missing in ${wrapper.text()}`);
    const available = menu.props("items").map((option) => option.value);
    expect(available).toEqual(expect.arrayContaining([value].flat()));
    if (id === "etx-voice-copies") expect(available).toEqual([other, third]);
    menu.vm.$emit("update:modelValue", value);
    await nextTick();
}
async function record(wrapper: VueWrapper) {
    const release = vi.fn();
    const getUserMedia = vi.fn(async () => ({ getTracks: () => [{ stop: release }] }));
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    vi.stubGlobal(
        "MediaRecorder",
        class {
            state = "recording";
            mimeType = "audio/webm";
            stream: MediaStream;
            constructor(stream: MediaStream) {
                this.stream = stream;
            }
            ondataavailable!: (event: { data: Blob }) => void;
            onstop!: () => void;
            start() {}
            stop() {
                this.state = "inactive";
                this.ondataavailable({ data: new Blob(["recording"]) });
                this.onstop();
            }
        },
    );
    await button(wrapper, "录音").trigger("click");
    await flushPromises();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(wrapper.text()).not.toContain("绑定到开关");
    await button(wrapper, "停止录音").trigger("click");
    await flushPromises();
    expect(release).toHaveBeenCalledOnce();
}

async function ready() {
    const v = useVoiceBindings();
    await vi.waitFor(() => expect(v.loading).toBe(false));
    expect(v.error).toBe("");
    expect(v.ready).toBe(true);
}
beforeEach(() => {
    setActivePinia(createPinia());
    vi.stubGlobal("crypto", webcrypto);
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            unobserve() {}
            disconnect() {}
        },
    );
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("EdgeTX voice binding UI", () => {
    it("filters the actual track dropdown, selects one result and clears it again", async () => {
        if (!Element.prototype.scrollIntoView) {
            Element.prototype.scrollIntoView = vi.fn();
            onTestFinished(() => {
                Reflect.deleteProperty(Element.prototype, "scrollIntoView");
            });
        }
        await card();
        const wrapper = mount(EdgeTxVoiceBindings, { attachTo: document.body });
        onTestFinished(() => wrapper.unmount());
        await ready();
        await wrapper.get("#voice-SA0").trigger("click");
        await flushPromises();
        const input = document.querySelector<HTMLInputElement>('input[placeholder="搜索用途或文件名"]');
        expect(input).not.toBeNull();
        input!.value = "mid.wav";
        input!.dispatchEvent(new Event("input", { bubbles: true }));
        await flushPromises();
        await vi.waitFor(() => expect(document.querySelectorAll('[role="option"]')).toHaveLength(1));
        const options = document.querySelectorAll<HTMLElement>('[role="option"]');
        expect(options).toHaveLength(1);
        expect(options[0].textContent).toContain("mid.wav");
        options[0].click();
        await flushPromises();
        expect(wrapper.get("#voice-SA0").text()).toContain("mid.wav");
        await wrapper.get('button[aria-label="清空SA上绑定"]').trigger("click");
        expect(wrapper.get("#voice-SA0").text()).toContain("不播报");
    });
    it("blocks a conflicting position, then copies only the selected positions and their own startup flags", async () => {
        const r = await card(true);
        const wrapper = mount(EdgeTxVoiceBindings);
        onTestFinished(() => wrapper.unmount());
        await ready();
        await choose(wrapper, "etx-voice-control", "SB");
        await choose(wrapper, "voice-SB0", upper);
        await wrapper.findAll('[role="checkbox"]')[0].trigger("click");
        await choose(wrapper, "voice-SB1", middle);
        await choose(wrapper, "voice-SB2", upper);
        expect(wrapper.get('[role="alert"]').text()).toContain("down.wav");
        expect(button(wrapper, "加入待修改清单").attributes("disabled")).toBeDefined();
        await wrapper
            .findAll("button")
            .filter((b) => b.text() === "清空")[2]
            .trigger("click");
        expect(wrapper.find('[role="alert"]').exists()).toBe(false);
        await choose(wrapper, "etx-voice-copies", [other, third]);
        await button(wrapper, "加入待修改清单").trigger("click");
        await vi.waitFor(() => expect(r.busy).toBe(""));
        expect(r.error).toBe("");
        expect(r.changes.map((c) => c.path).sort()).toEqual([primary, other, third]);
        for (const change of r.changes) {
            const text = await (change.data as Blob).text();
            expect(text).toContain('"up,1,1x"');
            expect(text).toContain('"mid,1,!1x"');
            expect(text).not.toContain("SB2");
        }
        expect(useVoiceBindings().hasDrafts).toBe(false);
    });
    it("clears both duplicate active bindings without removing disabled or unrelated functions", async () => {
        const r = await card(
            false,
            `${global}   1:
      swtch: "SB2"
      func: PLAY_TRACK
      def: "up,1,!1x"
   2:
      swtch: "SB2"
      func: PLAY_TRACK
      def: "mid,0,!1x"
   3:
      swtch: "SB2"
      func: VOLUME
      def: "P1,1"
`,
        );
        const wrapper = mount(EdgeTxVoiceBindings);
        onTestFinished(() => wrapper.unmount());
        await ready();
        await choose(wrapper, "etx-voice-control", "SB");
        const alert = wrapper.get('[role="alert"]').text();
        expect(alert).toContain("down.wav");
        expect(alert).toContain("up.wav");
        expect(alert).not.toContain("mid.wav");
        await wrapper.get('button[aria-label="清空SB下绑定"]').trigger("click");
        await button(wrapper, "加入待修改清单").trigger("click");
        await vi.waitFor(() => expect(r.busy).toBe(""));
        expect(r.error).toBe("");
        expect(r.changes.map((c) => c.path)).toEqual([primary]);
        const text = await (r.changes[0].data as Blob).text();
        expect(text).toContain('def: "mid,0,!1x"');
        expect(text).toContain("func: VOLUME");
        expect(text).not.toMatch(/(up|down),1,!1x/);
    });
    it("keeps an unfinished switch while switching scope, hides copying for global bindings and cancels late previews", async () => {
        await card();
        const wrapper = mount(EdgeTxVoiceBindings);
        onTestFinished(() => wrapper.unmount());
        await ready();
        await choose(wrapper, "etx-voice-control", "SB");
        await choose(wrapper, "voice-SB0", upper);
        let resolve!: (file: Blob) => void;
        const pending = new Promise<Blob>((done) => {
            resolve = done;
        });
        const request = vi.spyOn(useVoiceBindings(), "audio").mockReturnValueOnce(pending);
        const audioConstructor = vi.fn();
        vi.stubGlobal("Audio", audioConstructor);
        await button(wrapper, "试听").trigger("click");
        expect(request).toHaveBeenCalledWith(upper);
        await choose(wrapper, "etx-voice-scope", "global");
        expect(wrapper.find("#etx-voice-copies").exists()).toBe(false);
        resolve(wav);
        await flushPromises();
        expect(audioConstructor).not.toHaveBeenCalled();
        await choose(wrapper, "etx-voice-scope", primary);
        expect(wrapper.get("#voice-SB0").text()).toContain("up.wav");
        await button(wrapper, "撤销本开关修改").trigger("click");
        expect(wrapper.get("#voice-SB0").text()).toContain("不播报");
        expect(useVoiceBindings().hasDrafts).toBe(false);
    });
    it.each(["library", "import", "record"])(
        "binds %s audio from the editor while preserving the original track",
        async (source) => {
            const r = await card(true);
            vi.spyOn(audio, "decode").mockResolvedValue({ duration: 0.5 } as AudioBuffer);
            vi.spyOn(audio, "convert").mockResolvedValue({ blob: wav, clipped: false });
            vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
            vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
            vi.stubGlobal(
                "URL",
                class extends URL {
                    static createObjectURL = vi.fn(() => "blob:sample");
                    static revokeObjectURL = vi.fn();
                },
            );
            let wrapper = mount(EdgeTxAudioEditor);
            onTestFinished(() => wrapper.unmount());
            await flushPromises();
            if (source === "import") {
                const pick = wrapper.findAllComponents(EdgeTxPick).find((el) => el.props("label") === "导入音频");
                pick!.vm.$emit("pick", [new File(["mp3"], "test.mp3")]);
                await flushPromises();
            } else if (source === "record") await record(wrapper);
            if (source !== "library") {
                const original = r.editorDraft?.file;
                expect(original).toBeInstanceOf(Blob);
                const fadeIn = () => wrapper.findAll<HTMLInputElement>('input[type="number"]')[2];
                await fadeIn().setValue("100");
                await button(wrapper, "查看语音绑定").trigger("click");
                wrapper.unmount();
                wrapper = mount(EdgeTxAudioEditor);
                await flushPromises();
                expect(r.editorDraft?.file).toBe(original);
                expect(fadeIn().element.value).toBe("100");
            }
            await button(wrapper, "绑定到开关").trigger("click");
            await vi.waitFor(() => expect(wrapper.findComponent(EdgeTxVoiceBindings).exists()).toBe(true));
            await ready();
            const panel = wrapper.findComponent(EdgeTxVoiceBindings);
            await choose(panel, "etx-voice-control", "SB");
            const state = panel.getComponent<ComponentPublicInstance>(USelect);
            state.vm.$emit("update:modelValue", "SB2");
            await nextTick();
            expect(panel.get('[role="alert"]').text()).toContain("down.wav");
            expect(button(panel, "加入待修改清单").attributes("disabled")).toBeDefined();
            state.vm.$emit("update:modelValue", "SB0");
            await nextTick();
            await button(panel, "加入待修改清单").trigger("click");
            await vi.waitFor(() => expect(r.busy).toBe(""));
            expect(r.error).toBe("");
            const pending = r.changes.filter((c) => c.path.startsWith("SOUNDS/"));
            expect(pending).toHaveLength(source === "library" ? 0 : 1);
            expect(pending.map((c) => c.path)).not.toContain(upper);
            const text = await (r.changes.find((c) => c.path === primary)?.data as Blob).text();
            expect(text).toContain('swtch: "SB0"');
            expect(text).toContain(source === "library" ? "up,1,!1x" : "vo0000,1,!1x");
            expect(wrapper.findComponent(EdgeTxVoiceBindings).exists()).toBe(false);
            expect(r.editorDraft).toBeUndefined();
        },
    );
});
