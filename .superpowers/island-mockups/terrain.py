"""Island ground: seamless square tiles, cliff faces, water, and small scattered details."""
from core import *
import sprites_nature, sprites_desert_frost, sprites_candy_volcano, sprites_magic, sprites_grand  # noqa: register sprites

KINDS = {   # top, cliff face, lip along the top of a cliff (or None)
    's': ('#f4dca0', '#d9b46f', None),        # sand
    'd': ('#f2c46e', '#cf9b4b', None),        # desert sand
    't': ('#e9cd92', '#c49c58', None),        # sandstone paving
    'g': ('#6cc96f', '#9b6a3f', '#58b85e'),   # grass
    'j': ('#3e9f57', '#8a5c36', '#33904c'),   # jungle floor
    'r': ('#a7a7ad', '#86868d', None),        # rock
    'b': ('#4a4246', '#2f2a2d', None),        # basalt
    'n': ('#f4f8fc', '#c3d2df', '#ffffff'),   # snow
    'i': ('#c6ecfc', '#93cbe6', None),        # ice
    'k': ('#ffc6dc', '#f09bbf', '#ffffff'),   # candy floor with icing drips
    'f': ('#fff4f8', '#f5c9da', '#ffffff'),   # frosting
    'm': ('#2fae9f', '#5a3f2e', '#259486'),   # glow moss
    'e': ('#bba3ff', '#7d5fd1', '#d8caff'),   # aether ground
    'h': ('#3d3557', '#221d33', None),        # shadow stone
    'M': ('#f7f4ee', '#d6d0c2', None),        # marble
    'u': ('#7ad46f', '#9b6a3f', '#66c45e'),   # lawn
    'y': ('#c99a62', '#8c6538', None),        # wooden decking
    'p': ('#d9c7a2', '#b39d74', None),        # dirt path
}
WATER = {
    'w': ('#4fc3ec', '#3aa6d4'), 'o': ('#5fe0f5', '#36bdd6'), 'c': ('#7a4528', '#5e331d'),
    'l': ('#ff7a1f', '#e05310'), 'q': ('#5ef2b3', '#2fc08a'),
}
SPR = ['#ff5fa2', '#7ad7ff', '#ffe066', '#8ef0a0', '#ffffff', '#b07cf5']

def decor(k, x, y, r):
    cx, cy = x + S / 2, y + DP / 2
    p = r.random()
    ux, uy = cx + r.uniform(-5, 5), cy + r.uniform(-2.5, 2.5)
    if k == 's':
        if p < 0.3: circ(ux, uy, 0.9, '#fff3dc'); circ(ux + 2.4, uy + 1, 0.7, '#e8c98a')
    elif k == 'd':
        if p < 0.4: path(f'M{ux - 5:.1f} {uy:.1f} q2.5 -1.6 5 0 t5 0', stroke='#d9a95a', sw=0.7)
    elif k in 'gu':
        if p < 0.4:
            for dx in (-1.6, 0, 1.6): line(ux + dx, uy, ux + dx * 1.6, uy - 3, '#3f9e52', 0.8)
        elif p < 0.55: circ(ux, uy, 1.1, r.choice(['#ff6b8a', '#ffd84f', '#ffffff', '#b07cf5'])); circ(ux, uy, 0.4, '#fff3b0')
    elif k == 'j':
        if p < 0.45:
            for a in (220, 270, 320): leaf(ux, uy, a, 5, 1.1, '#2a7a42', 0.1)
        elif p < 0.55: circ(ux, uy, 1.2, r.choice(['#ff4f4f', '#ffb000', '#ff6bd5']))
    elif k == 'r':
        if p < 0.25: path(f'M{ux - 3:.1f} {uy:.1f} l2 1 l2 -1.5 l2 1', stroke='#86868d', sw=0.7)
    elif k == 'b':
        if p < 0.3: path(f'M{ux - 4:.1f} {uy:.1f} l2.5 1 l2 -1.5 l3 1', stroke='#ff7a1f', sw=1, extra=' opacity="0.9"')
        elif p < 0.45: circ(ux, uy, 0.9, '#6a6064')
    elif k == 'n':
        if p < 0.3: path(f'M{ux:.1f} {uy - 2:.1f} v4 M{ux - 2:.1f} {uy:.1f} h4', stroke='#ffffff', sw=0.8)
        elif p < 0.45: ell(ux, uy, 3, 1.3, '#dbe6f0')
    elif k == 'i':
        if p < 0.4: path(f'M{ux - 4:.1f} {uy - 1:.1f} l3 1.5 l2 -1 l3 2', stroke='#ffffff', sw=0.7, extra=' opacity="0.9"')
        elif p < 0.55: ell(ux, uy, 2.4, 0.8, '#ffffff', ' opacity="0.7"')
    elif k == 'k':
        for _ in range(3 if p < 0.7 else 0):
            sx, sy = cx + r.uniform(-7, 7), cy + r.uniform(-4, 4)
            line(sx, sy, sx + r.choice([-1.2, 1.2]), sy + 0.6, r.choice(SPR), 1)
    elif k == 'f':
        if p < 0.5:
            for _ in range(3): circ(cx + r.uniform(-7, 7), cy + r.uniform(-4, 4), 0.9, r.choice(['#ff9cc6', '#9fd8ff', '#ffe066']))
    elif k == 'm':
        if p < 0.3: circ(ux, uy, 2, '#7ff7ef', ' opacity="0.25"'); circ(ux, uy, 0.7, '#b6fff8')
        elif p < 0.45: line(ux, uy, ux, uy - 2.4, '#f2e8d5', 0.8); circ(ux, uy - 2.6, 1.2, '#e8434b')
    elif k == 'e':
        if p < 0.35: path(f'M{ux:.1f} {uy - 1.8:.1f} v3.6 M{ux - 1.8:.1f} {uy:.1f} h3.6', stroke='#f3edff', sw=0.7)
        elif p < 0.45: circ(ux, uy, 1.6, '#e6dcff', ' opacity="0.5"')
    elif k == 'h':
        if p < 0.25: path(f'M{ux - 3:.1f} {uy:.1f} l2 1 l2 -1.5 l2 1', stroke='#1c182b', sw=0.8)
        elif p < 0.33: circ(ux, uy, 2, '#8dffb8', ' opacity="0.2"'); circ(ux, uy, 0.6, '#8dffb8')
        elif p < 0.4: line(ux - 1.5, uy, ux + 1.5, uy + 0.4, '#d9d4e8', 0.9)
    elif k in 'Mt':
        rect(x + S - 0.5, y, 0.5, DP, '#d6d0c2' if k == 'M' else '#c9a868', ' opacity="0.6"')
        rect(x, y + DP - 0.5, S, 0.5, '#d6d0c2' if k == 'M' else '#c9a868', ' opacity="0.6"')
    elif k == 'y':
        for kk in range(1, 4): rect(x, y + kk * DP / 4, S, 0.5, '#8c6538')
    elif k in 'wo':
        if p < 0.35: path(f'M{ux - 3:.1f} {uy:.1f} q1.5 -1.2 3 0 t3 0', stroke='#ffffff', sw=0.7, extra=' opacity="0.6"')
    elif k == 'c':
        if p < 0.4: path(f'M{ux - 3:.1f} {uy:.1f} q1.5 -1.2 3 0 t3 0', stroke='#a0623a', sw=0.9)
    elif k == 'l':
        if p < 0.5: ell(ux, uy, 2.4, 1.1, '#ffd25c', ' opacity="0.9"')
    elif k == 'q':
        if p < 0.4: circ(ux, uy, 1, '#c9ffe9', ' opacity="0.8"')

def draw_tile(ox, oy, i, j, k, h, land):
    x, y = ox + i * S, oy + j * DP - h * D
    water = k in WATER
    top, face = WATER[k] if water else KINDS[k][:2]
    lip = None if water else KINDS[k][2]
    fr = land.get((i, j + 1)); hf = fr[1] if fr else 0.0
    if h > hf + 0.01:
        fh = (h - hf) * D
        rect(x, y + DP - 0.3, S, fh + 0.6, face)
        if water:
            streak = {'c': '#a8693f', 'l': '#ffe08a', 'q': '#d9fff0'}.get(k, '#ffffff')
            for fx in (0.25, 0.55, 0.8):
                line(x + S * fx, y + DP, x + S * fx, y + DP + fh, streak, 0.9, ' opacity="0.6"')
            if hf == 0: ell(x + S / 2, y + DP + fh, S * 0.6, 2.2, '#ffffff' if k in 'wo' else streak, ' opacity="0.7"')
        else:
            for kk in range(1, int(fh // D) + 1):
                if kk * D < fh - 1.5: rect(x, y + DP + kk * D - 0.5, S, 1, shade(face, -0.14))
            rect(x, y + DP + fh - 1.2, S, 1.2, shade(face, -0.25))
            if lip:
                rect(x, y + DP - 0.3, S, min(2.6, fh), lip)
                if k in 'kf':
                    r = random.Random(i * 31 + j * 17)
                    for _ in range(2):
                        dl = r.uniform(2, min(7, fh))
                        rect(x + r.uniform(1, S - 3), y + DP, 2.2, dl, '#ffffff', ' rx="1.1"')
    rect(x - 0.25, y - 0.25, S + 0.5, DP + 0.5, top)
    bk = land.get((i, j - 1))
    if bk is not None and bk[1] > h + 0.01:
        rect(x, y, S, 3.2, '#000000', ' opacity="0.13"'); rect(x, y, S, 1.4, '#000000', ' opacity="0.1"')
    for di, xx in ((-1, x), (1, x + S - 2.6)):
        sd = land.get((i + di, j))
        if sd is not None and sd[1] > h + 0.01: rect(xx, y, 2.6, DP, '#000000', ' opacity="0.1"')
    if not water:
        bk = land.get((i, j - 1))
        if bk is None or bk[1] < h - 0.01: rect(x, y, S, 1.1, shade(top, 0.22))
        for di, xx in ((-1, x), (1, x + S - 1)):
            sd = land.get((i + di, j))
            if sd is None or sd[1] < h - 0.01: rect(xx, y, 1, DP, shade(top, -0.12))

def draw_island(isl, cx, cy, scale=1.0, locked=False, progress=None):
    kinds, heights = isl['kinds'], isl['heights']
    n = len(kinds)
    FILTER[0] = grey if locked else None
    emit(f'<g transform="translate({cx:.1f} {cy:.1f}) scale({scale}) translate({-cx:.1f} {-cy:.1f})"' + (' opacity="0.92"' if locked else '') + '>')
    start, size, rise = 0, n, 1.0
    if progress is not None:
        size = max(3, min(n, round(3 + (n - 3) * min(1.0, progress / 0.3))))
        start = (n - size) // 2
        rise = max(0.0, min(1.0, (progress - 0.15) / 0.35))
    ox, oy = cx - n * S / 2, cy - n * DP / 2
    land = {}
    for j in range(start, start + size):
        for i in range(start, start + size):
            k = kinds[j][i]
            if k == '.': continue
            h = float(heights[j][i]) - (0.35 if k in WATER else 0)
            if progress is not None and h > 2: h = 2 + (h - 2) * rise
            land[(i, j)] = (k, h)
    x0, y0, w, hh = ox + start * S, oy + start * DP, size * S, size * DP
    rect(x0 + 6, y0 + 6, w, hh + D, '#021326', ' opacity="0.3" rx="6"')
    if locked:
        rect(x0 - 0.8 * S, y0 - 0.8 * DP - 3 * D, w + 1.6 * S, hh + 1.6 * DP + 4 * D, '#7d93a8', ' opacity="0.12" rx="8"')
    else:
        for m, c, o in [(1.2, '#3aa0dc', 0.28), (0.6, '#62c4f0', 0.42)]:
            rect(x0 - m * S, y0 - m * DP - 3 * D, w + 2 * m * S, hh + 2 * m * DP + 4 * D, c, f' opacity="{o}" rx="8"')
        emit(f'<rect x="{x0 - 3:.1f}" y="{y0 - 3:.1f}" width="{w + 6:.1f}" height="{hh + 6:.1f}" rx="3" fill="none" stroke="#ffffff" stroke-opacity="0.7" stroke-width="1.6"/>')
        emit(f'<rect x="{x0 - 10:.1f}" y="{y0 - 3 * D:.1f}" width="{w + 20:.1f}" height="{hh + 3 * D + 12:.1f}" rx="8" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="1" stroke-dasharray="6 7"/>')
    at = lambda i, j, h=None, o=None: (ox + i * S + S / 2 + (o or {}).get('dx', 0),
                                       oy + j * DP + DP / 2 - (land.get((i, j), ('', 2))[1] if h is None else h) * D + (o or {}).get('dy', 0))
    objs = [o for o in isl.get('objects', []) if (o[1], o[2]) in land]
    if progress is not None: objs = objs[:int(len(objs) * max(0.0, min(1.0, (progress - 0.25) / 0.75)) + 1e-9)]
    show_extras = progress is None or progress >= 0.6
    for o in isl.get('sea_back', []) if show_extras else []:
        OBJ[o[0]](*at(o[1], o[2], 0))
    rows = {}
    for o in objs:
        opt = o[3] if len(o) > 3 else {}
        rows.setdefault(o[2] + opt.get('z', 0), []).append((o, opt))
    taken = {(o[1], o[2]) for o in objs}
    r = random.Random(isl.get('seed', 1))
    for j in range(start, start + size + 3):
        for i in range(start, start + size):
            if (i, j) in land: draw_tile(ox, oy, i, j, *land[(i, j)], land)
        for i in range(start, start + size):
            if (i, j) in land and (i, j) not in taken:
                k, h = land[(i, j)]
                decor(k, ox + i * S, oy + j * DP - h * D, r)
        for o, opt in sorted(rows.get(j, []), key=lambda t: t[0][1]):
            args = {kk: v for kk, v in opt.items() if kk not in ('z', 'dx', 'dy')}
            OBJ[o[0]](*at(o[1], o[2], None, opt), **args)
    for o in isl.get('sea_front', []) if show_extras else []:
        OBJ[o[0]](*at(o[1], o[2], 0))
    for o in isl.get('sky', []) if show_extras else []:
        OBJ[o[0]](*at(o[1], o[2], 0))
    emit('</g>')
    FILTER[0] = None
    return dict(ox=ox, oy=oy, n=n, scale=scale, cx=cx, cy=cy)
