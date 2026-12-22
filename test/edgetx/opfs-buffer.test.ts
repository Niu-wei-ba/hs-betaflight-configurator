// @vitest-environment node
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
import { describe, expect, it } from "vitest";
import { bufferedHandle } from "../../libraries/edgetx/opfs-backend";

function disk(limit = Infinity) {
    const bytes = new Uint8Array(64);
    let size = 0,
        cursor = 0,
        writes = 0;
    const contents = () => Array.from(bytes.subarray(0, size));
    const checkpoints: number[][] = [];
    const save = () => checkpoints.push(contents());
    const file = bufferedHandle({
        getSize: () => size,
        close: save,
        flush: save,
        truncate(length) {
            bytes.fill(0, length);
            size = length;
            cursor = Math.min(cursor, size);
        },
        read(data, { at }) {
            const part = bytes.subarray(at, Math.min(size, at + data.length));
            data.set(part);
            cursor = at + part.length;
            return part.length;
        },
        write(data, options) {
            const at = options?.at ?? cursor;
            if (++writes > 64) throw Error("write retry limit");
            const written = Math.min(limit, data.length);
            bytes.set(data.subarray(0, written), at);
            cursor = at + written;
            size = Math.max(size, cursor);
            return written;
        },
    });
    return { file, contents, checkpoints, writes: () => writes };
}

describe("GX12 virtual SD card", () => {
    it("merges consecutive writes without retaining a view into the reusable worker buffer", () => {
        const { file, writes, checkpoints } = disk();
        const scratch = Uint8Array.of(9, 1, 2, 9).subarray(1, 3);
        expect(file.write(scratch, { at: 0 })).toBe(2);
        scratch.set([3, 4]);
        expect(file.write(scratch, { at: 2 })).toBe(2);
        scratch.fill(0);
        expect(file.getSize()).toBe(4);
        file.flush();
        expect(checkpoints).toEqual([[1, 2, 3, 4]]);
        expect(writes()).toBe(1);
    });

    it("preserves overlapping patches, holes and read-after-write before truncate and close", () => {
        const { file, checkpoints, contents } = disk();
        file.write(Uint8Array.of(1, 2, 3, 4), { at: 0 });
        file.write(Uint8Array.of(5), { at: 1 });
        expect(file.getSize()).toBe(4);
        file.write(Uint8Array.of(6), { at: 6 });
        const data = new Uint8Array(8);
        expect(file.read(data, { at: 0 })).toBe(7);
        expect([...data]).toEqual([1, 5, 3, 4, 0, 0, 6, 0]);
        file.write(Uint8Array.of(7, 8, 9), { at: 1 });
        file.truncate(3);
        expect(file.getSize()).toBe(3);
        expect(contents()).toEqual([1, 7, 8]);
        file.write(Uint8Array.of(10), { at: 3 });
        file.close();
        expect(checkpoints.at(-1)).toEqual([1, 7, 8, 10]);
    });

    it("drains short writes without duplicating the prefix or losing the tail", () => {
        const { file, contents } = disk(2);
        file.write(Uint8Array.of(3, 4, 5), { at: 1 });
        file.write(Uint8Array.of(6, 7), { at: 4 });
        file.flush();
        expect(contents()).toEqual([0, 3, 4, 5, 6, 7]);
    });

    it("reports a zero-byte write and stops retrying", () => {
        const { file, writes } = disk(0);
        expect(() => {
            file.write(Uint8Array.of(5), { at: 0 });
            file.flush();
        }).toThrow();
        expect(writes()).toBeLessThan(64);
    });
});
