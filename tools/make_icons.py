"""Genera le icone PNG di Bilico senza librerie esterne."""
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(__file__), '..', 'icons')


def png(path, w, h, px):
    raw = b''.join(b'\x00' + bytes(px[y * w * 3:(y + 1) * w * 3]) for y in range(h))

    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)

    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
    data += chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(data)


def hexc(s):
    return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))


def icon(n):
    px = bytearray(n * n * 3)
    top, bot = hexc('#bfe6ff'), hexc('#effae6')
    for y in range(n):
        k = y / n
        col = tuple(int(top[i] + (bot[i] - top[i]) * k) for i in range(3))
        for x in range(n):
            px[(y * n + x) * 3:(y * n + x) * 3 + 3] = bytes(col)

    def rect(x0, y0, x1, y1, c, tilt=0.0):
        c = hexc(c)
        dark = tuple(int(v * 0.72) for v in c)
        cx = (x0 + x1) / 2
        for y in range(int(y0 * n), int(y1 * n)):
            for x in range(int((x0 - .05) * n), int((x1 + .05) * n)):
                fx = x / n - tilt * (y / n - y1)
                if x0 <= fx < x1 and 0 <= x < n:
                    edge = (y1 - y / n) < 0.018
                    px[(y * n + x) * 3:(y * n + x) * 3 + 3] = bytes(dark if edge else c)
        return cx

    def tri(xc, yb, w, h, c):
        c = hexc(c)
        for y in range(int((yb - h) * n), int(yb * n)):
            k = (y / n - (yb - h)) / h
            half = w / 2 * k
            for x in range(int((xc - half) * n), int((xc + half) * n)):
                px[(y * n + x) * 3:(y * n + x) * 3 + 3] = bytes(c)

    rect(0.30, 0.80, 0.70, 1.00, '#8a7158')
    rect(0.18, 0.68, 0.82, 0.80, '#e8684a')
    rect(0.26, 0.56, 0.54, 0.68, '#f2b134')
    rect(0.56, 0.56, 0.76, 0.68, '#4fb3a9')
    rect(0.32, 0.44, 0.70, 0.56, '#7f6bd6')
    tri(0.51, 0.44, 0.26, 0.20, '#f28fb3')
    return px


os.makedirs(OUT, exist_ok=True)
for size in (180, 192, 512):
    png(os.path.join(OUT, f'icon-{size}.png'), size, size, icon(size))
print('ok')
