"""生成应用图标：圆角渐变底 + 一张被细缝切开的白色卡片。纯标准库实现。"""
import struct, zlib, os, math

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
os.makedirs(OUT, exist_ok=True)


def rrect(x, y, x0, y0, x1, y1, r):
    """点到圆角矩形的有符号距离（负数在内部）"""
    cx = min(max(x, x0 + r), x1 - r)
    cy = min(max(y, y0 + r), y1 - r)
    dx, dy = x - cx, y - cy
    inside_core = x0 + r <= x <= x1 - r or y0 + r <= y <= y1 - r
    d = math.hypot(dx, dy) - r
    if x0 <= x <= x1 and y0 <= y <= y1 and inside_core:
        return -min(x - x0, x1 - x, y - y0, y1 - y)
    return d


def shade(u, v):
    """u, v ∈ [0,1]，返回 RGBA"""
    # 背景：圆角方块，靛蓝 → 青色渐变
    d_bg = rrect(u, v, 0.03, 0.03, 0.97, 0.97, 0.22)
    if d_bg > 0:
        return (0, 0, 0, 0)
    t = (u + v) / 2
    c0, c1 = (79, 70, 229), (14, 165, 233)
    bg = tuple(int(c0[i] + (c1[i] - c0[i]) * t) for i in range(3))
    # 卡片：略微倾斜的白色圆角矩形，被一道斜缝切开
    ang = math.radians(-8)
    cu, cv = u - 0.5, v - 0.52
    ru = cu * math.cos(ang) - cv * math.sin(ang)
    rv = cu * math.sin(ang) + cv * math.cos(ang)
    d_card = rrect(ru, rv, -0.27, -0.2, 0.27, 0.2, 0.06)
    if d_card <= 0:
        # 缝隙：一道斜线
        gap = abs(ru * 0.94 + rv * 0.34 - 0.03)
        if gap < 0.022:
            return bg + (255,)
        # 卡片上的两条“文字”横线
        col = (255, 255, 255)
        if -0.19 < ru < -0.02 and abs(rv + 0.07) < 0.018:
            col = (199, 210, 254)
        if 0.07 < ru < 0.19 and abs(rv - 0.07) < 0.018:
            col = (186, 230, 253)
        return col + (255,)
    # 卡片下方的柔和阴影
    if d_card < 0.035:
        k = 1 - d_card / 0.035
        bg = tuple(int(c * (1 - 0.18 * k)) for c in bg)
    return bg + (255,)


def render(size, ss=4):
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(ss):
                for sx in range(ss):
                    r, g, b, a = shade((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size)
                    acc[0] += r * a; acc[1] += g * a; acc[2] += b * a; acc[3] += a
            n = ss * ss
            a = acc[3] / n
            if a > 0:
                row += bytes([int(acc[0] / acc[3]), int(acc[1] / acc[3]), int(acc[2] / acc[3]), int(a)])
            else:
                row += bytes(4)
        rows.append(bytes(row))
    raw = b''.join(rows)

    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def ico(pngs):
    head = struct.pack('<HHH', 0, 1, len(pngs))
    offset = 6 + 16 * len(pngs)
    entries, blobs = b'', b''
    for size, data in pngs:
        s = 0 if size >= 256 else size
        entries += struct.pack('<BBBBHHII', s, s, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
        blobs += data
    return head + entries + blobs


sizes = {}
for s in (256, 64, 48, 32, 16):
    sizes[s] = render(s, 3 if s >= 128 else 6)
open(os.path.join(OUT, 'icon.png'), 'wb').write(sizes[256])
open(os.path.join(OUT, 'tray.png'), 'wb').write(sizes[32])
open(os.path.join(OUT, 'icon.ico'), 'wb').write(ico([(s, sizes[s]) for s in (256, 64, 48, 32, 16)]))
print('ok')
