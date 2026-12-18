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

import { ref, onUnmounted } from "vue";
export function useRecording(complete: (data: Blob) => void) {
    const state = ref<RecordingState>("inactive");
    let recorder: MediaRecorder | undefined,
        disposed = false;
    async function start() {
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
            throw Error("无法录音，请检查浏览器和麦克风权限");
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const release = () => stream.getTracks().forEach((t) => t.stop());
        if (disposed) {
            release();
            return;
        }
        try {
            const chunks: Blob[] = [];
            const instance = new MediaRecorder(stream);
            recorder = instance;
            instance.ondataavailable = (e) => chunks.push(e.data);
            instance.onstop = () => {
                release();
                state.value = "inactive";
                if (!disposed) complete(new Blob(chunks, { type: instance.mimeType }));
            };
            instance.onerror = release;
            instance.start();
            state.value = instance.state;
        } catch (e) {
            release();
            throw e;
        }
    }
    function pause() {
        if (!recorder) return;
        if (state.value === "paused") recorder.resume();
        else recorder.pause();
        state.value = recorder.state;
    }
    function stop() {
        if (recorder && recorder.state !== "inactive") recorder.stop();
    }
    onUnmounted(() => {
        disposed = true;
        stop();
        recorder?.stream.getTracks().forEach((t) => t.stop());
    });
    return { state, start, pause, stop };
}
