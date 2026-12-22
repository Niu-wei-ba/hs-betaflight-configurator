#!/usr/bin/env python3
# This file is part of Betaflight.
#
# Betaflight is free software. You can redistribute this software
# and/or modify this software under the terms of the GNU General
# Public License as published by the Free Software Foundation,
# either version 3 of the License, or (at your option) any later
# version.
#
# Betaflight is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
#
# See the GNU General Public License for more details.
#
# You should have received a copy of the GNU General Public
# License along with this software.
#
# If not, see <http://www.gnu.org/licenses/>.

"""Optional macOS GX12 input for the local simulator. Requires pyserial."""

import fcntl
import os
import re
import select
import socket
import termios
import threading
import tty
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from serial.tools import list_ports

ADDRESS = ("127.0.0.1", 5196)
ORIGIN = "http://127.0.0.1:5192"
clients = set()
changed = threading.Condition()


def publish(line):
    if len(line) > 256 or not re.fullmatch(rb"GX,[ -~]*\r?", line):
        return
    event = b"data: " + line.removesuffix(b"\r") + b"\n\n"
    with changed:
        targets = tuple(clients)
    for client in targets:
        # A stalled client reconnects instead of queuing stale control events.
        try:
            if client.send(event, socket.MSG_DONTWAIT) == len(event):
                continue
        except OSError:
            pass
        try:
            client.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def stream_device(path):
    # pyserial opens read/write by default. Keep the descriptor read-only.
    fd = os.open(path, os.O_RDONLY | os.O_NOCTTY | os.O_NONBLOCK)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        fcntl.ioctl(fd, termios.TIOCEXCL)
        tty.setraw(fd)
        attrs = termios.tcgetattr(fd)
        attrs[2] &= ~(termios.CSTOPB | termios.CRTSCTS)
        attrs[4] = attrs[5] = termios.B115200
        termios.tcsetattr(fd, termios.TCSAFLUSH, attrs)
        tail = b""
        while clients:
            if not select.select([fd], [], [], 0.2)[0]:
                continue
            chunk = os.read(fd, 4096)
            if not chunk:
                break
            lines = (tail + chunk).split(b"\n")
            tail = lines.pop()[:257]
            for line in lines:
                publish(line)
    finally:
        os.close(fd)


def relay():
    while True:
        with changed:
            changed.wait_for(lambda: bool(clients))
        try:
            for port in list_ports.comports():
                if (port.vid, port.pid) == (0x0483, 0x5740) and "GX12" in (port.product or "").upper():
                    if clients:
                        stream_device(port.device)
                    break
        except (OSError, termios.error):
            pass
        with changed:
            changed.wait_for(lambda: not clients, timeout=1)


class Events(BaseHTTPRequestHandler):
    def do_GET(self):
        if (
            self.requestline.split()[1] != "/events"
            or self.headers.get_all("Host") != ["127.0.0.1:5196"]
            or self.headers.get_all("Origin") != [ORIGIN]
        ):
            self.send_error(403)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(b": connected\n\n")
        with changed:
            clients.add(self.connection)
            changed.notify()
        try:
            self.connection.recv(1)
        except OSError:
            pass
        finally:
            with changed:
                clients.discard(self.connection)
                changed.notify()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    with ThreadingHTTPServer(ADDRESS, Events) as server:
        threading.Thread(target=relay, daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
