#!/usr/bin/env python3
"""Generate original minimalist geometric icons for BNotch (no third-party assets)."""

import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS_DIR = os.path.join(ROOT, "src-tauri", "icons")


def encode_png(width: int, height: int, rgba: bytes) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw_rows = bytearray()
    stride = width * 4
    for y in range(height):
        raw_rows.append(0)
        raw_rows.extend(rgba[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), 9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def render_icon(size: int) -> bytes:
    buf = bytearray(size * size * 4)
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    outer_r = size * 0.44
    pill_hw = size * 0.28
    pill_hh = size * 0.11

    for y in range(size):
        for x in range(size):
            dx = x - cx
            dy = y - cy
            dist = (dx * dx + dy * dy) ** 0.5
            idx = (y * size + x) * 4

            if dist <= outer_r:
                # Subtle dark charcoal disc with crisp light pill emblem in center.
                # Signed distance to rounded pill centered at (cx, cy).
                qx = max(abs(dx) - (pill_hw - pill_hh), 0.0)
                qy = dy
                pdist = (qx * qx + qy * qy) ** 0.5 - pill_hh

                aa = max(0.0, min(1.0, outer_r - dist + 0.5))
                if pdist <= 0.0:
                    # Bright neutral glass highlight inside pill
                    r, g, b, a = 242, 245, 250, int(255 * aa)
                else:
                    # Dark obsidian backing
                    r, g, b, a = 18, 20, 26, int(255 * aa)
            else:
                r, g, b, a = 0, 0, 0, 0

            buf[idx : idx + 4] = bytes((r, g, b, a))

    return encode_png(size, size, bytes(buf))


def write_ico(path: str, png_32: bytes) -> None:
    # Minimal PNG-compressed 32x32 ICO
    header = struct.pack("<HHH", 0, 1, 1)
    entry = struct.pack("<BBBBHHII", 32, 32, 0, 0, 1, 32, len(png_32), 6 + 16)
    with open(path, "wb") as f:
        f.write(header + entry + png_32)


def write_icns(path: str, png_128: bytes, png_256: bytes, png_512: bytes) -> None:
    chunks = bytearray()
    for tag, data in [(b"ic07", png_128), (b"ic08", png_256), (b"ic09", png_512)]:
        chunks.extend(tag)
        chunks.extend(struct.pack(">I", 8 + len(data)))
        chunks.extend(data)
    with open(path, "wb") as f:
        f.write(b"icns")
        f.write(struct.pack(">I", 8 + len(chunks)))
        f.write(chunks)


def main() -> None:
    os.makedirs(ICONS_DIR, exist_ok=True)
    png_32 = render_icon(32)
    png_128 = render_icon(128)
    png_256 = render_icon(256)
    png_512 = render_icon(512)

    with open(os.path.join(ICONS_DIR, "32x32.png"), "wb") as f:
        f.write(png_32)
    with open(os.path.join(ICONS_DIR, "128x128.png"), "wb") as f:
        f.write(png_128)
    with open(os.path.join(ICONS_DIR, "128x128@2x.png"), "wb") as f:
        f.write(png_256)

    write_ico(os.path.join(ICONS_DIR, "icon.ico"), png_32)
    write_icns(os.path.join(ICONS_DIR, "icon.icns"), png_128, png_256, png_512)


if __name__ == "__main__":
    main()
