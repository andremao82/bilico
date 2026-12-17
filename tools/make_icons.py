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
    """Stile minimal: fondo chiaro, fulcro scuro, asse e due blocchi in bilico."""
    bg = hexc('#f5f5f3')

    def rrect(x0, y0, x1, y1, r):
        def f(x, y):
            dx = max(x0 + r - x, 0, x - (x1 - r))
            dy = max(y0 + r - y, 0, y - (y1 - r))
            return x0 <= x <= x1 and y0 <= y <= y1 and dx * dx + dy * dy <= r * r
        return f

    def tri(xc, yt, w, yb):
        def f(x, y):
            if not (yt <= y <= yb):
                return False
            k = (y - yt) / (yb - yt)
            return abs(x - xc) <= w / 2 * k
        return f

    shapes = [
        (tri(0.5, 0.50, 0.30, 0.76), hexc('#1d1d1f')),
        (rrect(0.20, 0.79, 0.80, 0.82, 0.015), (226, 226, 223)),
        (rrect(0.16, 0.40, 0.84, 0.50, 0.025), hexc('#ff5a4e')),
        (rrect(0.27, 0.22, 0.53, 0.38, 0.025), hexc('#3b82f6')),
        (rrect(0.56, 0.24, 0.72, 0.38, 0.025), hexc('#ffb020')),
    ]
    S = 4
    px = bytearray(n * n * 3)
    for y in range(n):
        for x in range(n):
            acc = [0, 0, 0]
            for sy in range(S):
                for sx in range(S):
                    u, v = (x + (sx + .5) / S) / n, (y + (sy + .5) / S) / n
                    c = bg
                    for f, col in shapes:
                        if f(u, v):
                            c = col
                    acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]
            i = (y * n + x) * 3
            px[i:i + 3] = bytes(int(a / (S * S)) for a in acc)
    return px


os.makedirs(OUT, exist_ok=True)
for size in (180, 192, 512):
    png(os.path.join(OUT, f'icon-{size}.png'), size, size, icon(size))
print('ok')
