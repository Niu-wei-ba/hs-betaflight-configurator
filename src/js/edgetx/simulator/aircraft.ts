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

export type AircraftFix = {
    latitude: number;
    longitude: number;
    altitude: number | null;
    speed: number | null;
    heading: number | null;
};

export const aircraft = { satellites: 15, quality: 100, voltage: 24.6, rssi: -54 } as const;

const GPS = 0x02;
const BATTERY = 0x08;
const LINK = 0x14;
const MODE = 0x21;
const MSP_RESPONSE = 0x7b;

// EdgeTX stores the CRSF sub-ID as instance. Unit IDs follow TelemetryUnit in dataconstants.h.
const sensors = [
    ["RxBt", BATTERY, 0, 1, 1],
    ["Curr", BATTERY, 1, 2, 1],
    ["Capa", BATTERY, 2, 14, 0],
    ["1RSS", LINK, 0, 29, 0],
    ["RQly", LINK, 2, 13, 0],
    ["RFMD", LINK, 5, 0, 0],
    ["GPS", GPS, 0, 40, 0],
    ["GSpd", GPS, 2, 7, 1],
    ["Hdg", GPS, 3, 20, 2],
    ["Sats", GPS, 5, 0, 0],
    ["GAlt", GPS, 4, 9, 0],
    ["FM", MODE, 0, 42, 0],
    ["2RSS", LINK, 1, 29, 0],
    ["RSNR", LINK, 3, 17, 0],
    ["ANT", LINK, 4, 0, 0],
    ["TPWR", LINK, 6, 16, 0],
    ["TRSS", LINK, 7, 29, 0],
    ["TQly", LINK, 8, 13, 0],
    ["TSNR", LINK, 9, 17, 0],
    ["Bat%", BATTERY, 3, 13, 0],
] as const;

export function sensorDefinitions(): string {
    const entries = sensors.map(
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
    return `telemetrySensors:\n${entries.join("")}`;
}

function frame(type: number, payload: Uint8Array) {
    const bytes = new Uint8Array(4 + payload.length);
    bytes.set([0xea, payload.length + 2, type]);
    bytes.set(payload, 3);
    // CRSF CRC-8/DVB-S2 includes the frame type but excludes address and length.
    let crc = 0;
    for (const byte of bytes.subarray(2, -1)) {
        crc ^= byte;
        for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x80 ? 0xd5 : 0)) & 0xff;
    }
    bytes[bytes.length - 1] = crc;
    return bytes;
}

function unsigned(value: number) {
    return Math.max(0, Math.min(65535, Math.round(value)));
}

export function disconnectFrame(): Uint8Array {
    // RQly = 0 tells EdgeTX to clear telemetryStreaming immediately.
    return frame(LINK, new Uint8Array(10));
}

function validPosition(fix?: AircraftFix): fix is AircraftFix {
    return !!fix && Math.abs(fix.latitude) <= 90 && Math.abs(fix.longitude) <= 180;
}

export function aircraftFrames(fix?: AircraftFix): Uint8Array[] {
    // Link quality starts the firmware's telemetry stream. RFMD 27 = ELRS 250 Hz, power 2 = 25 mW.
    const frames = [
        frame(LINK, Uint8Array.of(aircraft.rssi, -57, aircraft.quality, 10, 0, 27, 2, -56, 100, 9)),
        frame(BATTERY, Uint8Array.of(0, Math.round(aircraft.voltage * 10), 0, 5, 0, 0, 0, 100)),
        // Betaflight's disarmed marker and NUL terminator must both reach EdgeTX.
        frame(MODE, new TextEncoder().encode("ACRO*\0")),
    ];
    if (!validPosition(fix)) return frames;
    const gps = new Uint8Array(15);
    const view = new DataView(gps.buffer);
    view.setInt32(0, Math.round(fix.latitude * 1e7));
    view.setInt32(4, Math.round(fix.longitude * 1e7));
    view.setUint16(8, unsigned((fix.speed ?? 0) * 36));
    view.setUint16(10, Math.round((fix.heading ?? 0) * 100) % 36000);
    view.setUint16(12, unsigned((fix.altitude ?? 0) + 1000));
    view.setUint8(14, aircraft.satellites);
    frames.push(frame(GPS, gps));
    return frames;
}

// The web firmware exposes no outbound MSP request callback. Cycle read-only
// replies in Wingman's isolated trial so its Lua client can match the pending command.
const controllerInfo = [
    [2, ...new TextEncoder().encode("BTFL")], // MSP_FC_VARIANT
    [3, 0, 0, 0, 3, ...new TextEncoder().encode("SIM")], // MSP_FC_VERSION
    [4, ...new TextEncoder().encode("HSIM")], // MSP_BOARD_INFO
    [75, 10, 10, 0, 0, 0, 0, 0, 2], // MSP_FAILSAFE_CONFIG: simulated GPS Rescue
    [135, ...new Uint8Array(15), 8], // MSP_GPS_RESCUE: eight satellites required
];

export function wingmanResponses(fix?: AircraftFix) {
    const replies = [...controllerInfo];
    // Wingman waits for a GPS status reply before querying the rest of the FC.
    // With no browser fix the status is NO FIX and the unused fields stay empty.
    const gps = new Uint8Array(18);
    if (validPosition(fix)) {
        // MSP_RAW_GPS uses little-endian values, unlike the normal CRSF GPS frame.
        const view = new DataView(gps.buffer);
        view.setUint8(0, 1);
        view.setUint8(1, aircraft.satellites);
        view.setInt32(2, Math.round(fix.latitude * 1e7), true);
        view.setInt32(6, Math.round(fix.longitude * 1e7), true);
        view.setUint16(10, unsigned(fix.altitude ?? 0), true);
        view.setUint16(12, unsigned((fix.speed ?? 0) * 100), true);
        view.setUint16(14, Math.round((fix.heading ?? 0) * 10) % 3600, true);
        view.setUint16(16, 110, true); // Simulated PDOP 1.1
    }
    replies.push([106, ...gps]);
    return replies.map(([command, ...payload], index) =>
        frame(MSP_RESPONSE, Uint8Array.of(0xea, 0xc8, 0x30 + index, payload.length, command, ...payload)),
    );
}
