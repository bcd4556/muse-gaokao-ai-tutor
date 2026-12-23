#!/usr/bin/env python3
"""Generate app icons (macaron gradient + open-book mark) as PNGs.

Pure standard library so CI runners need no Pillow. Usage:
    python3 make_icons.py <out_dir> <size> [<size> ...]
Writes icon-<size>.png for each requested size.
"""
import struct
import sys
import zlib
from pathlib import Path

# Macaron "香芋奶茶" palette
PINK = (254, 200, 216)    # #FEC8D8 樱花粉
PEACH = (255, 223, 211)   # #FFDFD3 蜜桃奶油
LILAC = (224, 187, 228)   # #E0BBE4 香芋浅紫
ROSE = (210, 145, 188)    # #D291BC 玫瑰粉紫
TARO = (149, 125, 173)    # #957DAD 香芋紫
WHITE = (255, 252, 249)
INK = (70, 49, 94)        # #46315E 深芋紫


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def gradient(t):
    """Diagonal macaron gradient, peach -> pink -> lilac -> taro."""
    stops = [(0.0, PEACH), (0.35, PINK), (0.65, LILAC), (1.0, TARO)]
    for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
        if t <= t1:
            return lerp(c0, c1, (t - t0) / (t1 - t0))
    return TARO


def pixel(x, y, size):
    u, v = x / size, y / size
    color = gradient((u + v) / 2)

    # Open book: two white page quads meeting at a center spine.
    # Page region in normalized coordinates.
    in_book_y = 0.34 < v < 0.68
    left_page = 0.20 < u < 0.495 and in_book_y and v > 0.34 + (0.495 - u) * 0.18
    right_page = 0.505 < u < 0.80 and in_book_y and v > 0.34 + (u - 0.505) * 0.18
    if left_page or right_page:
        color = WHITE
        # Text lines on the pages (rose / lilac bars).
        line = int((v - 0.445) / 0.07)
        if v >= 0.445 and 0 <= line < 3:
            frac = (v - 0.445) / 0.07 - line
            margin = 0.045 if left_page else 0.045
            page_u = (u - 0.20) / 0.295 if left_page else (u - 0.505) / 0.295
            if frac < 0.34 and margin / 0.295 < page_u < 0.88:
                color = ROSE if line % 2 == 0 else LILAC
    # Spine
    if 0.495 <= u <= 0.505 and 0.355 < v < 0.68:
        color = INK
    # Bookmark ribbon hanging from the spine
    if 0.485 < u < 0.515 and 0.68 <= v < 0.78:
        color = ROSE
    # Sparkle dots
    for cx, cy, r in [(0.22, 0.20, 0.028), (0.80, 0.22, 0.022), (0.72, 0.82, 0.026)]:
        if (u - cx) ** 2 + (v - cy) ** 2 < r * r:
            color = WHITE
    return color


def write_png(path, size):
    raw = bytearray()
    for y in range(size):
        raw.append(0)  # filter: none
        for x in range(size):
            raw.extend(pixel(x, y, size))
    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + chunk(b"IEND", b"")
    )
    Path(path).write_bytes(png)


def main():
    out_dir = Path(sys.argv[1])
    out_dir.mkdir(parents=True, exist_ok=True)
    for arg in sys.argv[2:]:
        size = int(arg)
        write_png(out_dir / f"icon-{size}.png", size)
        print(f"wrote {out_dir / f'icon-{size}.png'}")


if __name__ == "__main__":
    main()
