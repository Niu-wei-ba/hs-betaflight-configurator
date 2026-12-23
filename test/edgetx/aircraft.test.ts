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

// @vitest-environment node
import { expect, it } from "vitest";
import { parse } from "yaml";
import {
    aircraftFrames,
    disconnectFrame,
    sensorDefinitions,
    wingmanResponses,
    type AircraftFix,
} from "@/js/edgetx/simulator/aircraft";

const fix: AircraftFix = { latitude: -34.000001, longitude: -121.234567, speed: 2.5, heading: 314.56, altitude: 123 };

it("starts a CRSF stream while disarmed and clears it with zero link quality", () => {
    const [link, battery, mode] = aircraftFrames();
    expect(link[2]).toBe(0x14);
    expect(link[5]).toBe(100);
    expect(new DataView(link.buffer).getInt8(3)).toBe(-54);
    expect(battery[2]).toBe(0x08);
    expect(new DataView(battery.buffer).getUint16(3)).toBe(246);
    expect(mode[2]).toBe(0x21);
    // The firmware writes the terminating zero at frame[length], preserving the disarm marker.
    expect(new TextDecoder().decode(mode.subarray(3, mode[1]))).toBe("ACRO*");
    expect(mode[mode[1]]).toBe(0);
    expect(Buffer.from(disconnectFrame()).toString("hex")).toBe("ea0c14000000000000000000003a");
});

it("encodes southern and western GPS, tenths of km/h, hundredths of degrees and altitude plus 1000 m", () => {
    // Reference bytes from a big-endian >iiHHHB payload with CRC-8/DVB-S2.
    const gps = aircraftFrames(fix).find((frame) => frame[2] === 0x02)!;
    expect(Buffer.from(gps).toString("hex")).toBe("ea1102ebbc02f6b7bd12ba005a7ae004630f08");
});

it("accepts the equator, the date line and missing optional data, without retaining a last fix", () => {
    const frames = aircraftFrames({ latitude: 0, longitude: 180, speed: null, altitude: null, heading: null });
    const gps = new DataView(frames.at(-1)!.buffer);
    expect(gps.getInt32(3)).toBe(0);
    expect(gps.getInt32(7)).toBe(1800000000);
    expect(gps.getUint16(11)).toBe(0);
    expect(gps.getUint16(13)).toBe(0);
    expect(gps.getUint16(15)).toBe(1000);
    expect(gps.getUint8(17)).toBe(15);
    for (const invalid of [
        undefined,
        { ...fix, latitude: 91 },
        { ...fix, longitude: -181 },
        { ...fix, longitude: NaN },
    ])
        expect(aircraftFrames(invalid).map((frame) => frame[2])).toEqual([0x14, 0x08, 0x21]);
});

it("binds the GPS, radio and battery fields to unique EdgeTX frame and instance pairs", () => {
    const { telemetrySensors } = parse(sensorDefinitions());
    const sources = Object.values<{ id1: { id: number }; id2: { instance: number }; label: string; unit: number }>(
        telemetrySensors,
    );
    const bindings = Object.fromEntries(
        sources.map((sensor) => [sensor.label, [sensor.id1.id, sensor.id2.instance, sensor.unit]]),
    );
    expect(new Set(sources.map((s) => `${s.id1.id}/${s.id2.instance}`)).size).toBe(sources.length);
    expect(bindings).toMatchObject({
        GPS: [2, 0, 40],
        Sats: [2, 5, 0],
        FM: [33, 0, 42],
        RxBt: [8, 0, 1],
        Capa: [8, 2, 14],
        "1RSS": [20, 0, 29],
        RQly: [20, 2, 13],
        RFMD: [20, 5, 0],
    });
});

it("limits the simulated flight controller to read-only replies and uses the same live fix in MSP and CRSF", () => {
    const replies = wingmanResponses(fix);
    const metadata = wingmanResponses();
    expect(metadata.map((packet) => packet[7])).toEqual([2, 3, 4, 75, 135, 106]);
    expect(metadata.at(-1)!.slice(8, -1)).toEqual(new Uint8Array(18));
    expect(wingmanResponses({ ...fix, latitude: NaN })).toEqual(metadata);
    for (const frame of replies) {
        expect(frame.byteLength).toBeLessThanOrEqual(64);
        expect(Array.from(frame.slice(2, 5))).toEqual([0x7b, 0xea, 0xc8]);
        expect(frame[6]).toBe(frame.length - 9);
    }
    const raw = replies.find((packet) => packet[7] === 106)!;
    const payload = new DataView(raw.buffer, raw.byteOffset + 8);
    const crsf = new DataView(aircraftFrames(fix)[3].buffer);
    expect(payload.getUint8(0)).toBe(1);
    expect(payload.getUint8(1)).toBe(crsf.getUint8(17));
    expect(payload.getInt32(2, true)).toBe(crsf.getInt32(3));
    expect(payload.getInt32(6, true)).toBe(crsf.getInt32(7));
    expect(payload.getUint16(16, true)).toBe(110);
});
