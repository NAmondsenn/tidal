"""Tidal archipelago mockups. python3 layout.py [map|gallery|progress|one N] > out.svg"""
import sys
from core import *
from terrain import draw_island
from data1 import ISLANDS_A
from data2 import ISLANDS_B

ISLANDS = ISLANDS_A + ISLANDS_B
STATE = ['done', 'done', 'done', 'current'] + ['locked'] * 6
UNLOCK = [None, None, None, None, '51h', '86h', '131h', '186h', '251h', '326h']
FEAT = {
    'Sandbar': ('Lighthouse: rises with', 'your total hours'),
    'Jungle Falls': ('Waterfall: grows with', 'your best streak'),
    "Pharaoh's Sands": ('Pyramid: a new layer every', '5 days you meet your goal'),
    'Frost Isle': ('Aurora: brighter for every', 'week you study'),
    'Candy Isle': ('Lollipops: one per subject,', 'sized by its hours'),
    'Volcano Isle': ('Lava: glows with your', 'longest session'),
    'Mushroom Grove': ('Mushrooms: one more', 'every 10 sessions'),
    'Aether Isle': ('Floating islands: rise with', "this month's hours"),
    'Shadow Isle': ('Lanterns: one for each exam', 'or deadline you get through'),
    'The Grand Isle': ('Never finishes: it keeps adding', 'villas, pools and a marina'),
}
W = 400

def size(isl): return len(isl['kinds'])
def top_h(isl): return max(float(c) for row in isl['heights'] for c in row)
def edge_h(isl, j):
    n = size(isl); return max(float(isl['heights'][j][i]) for i in (n // 2 - 1, n // 2))

def sea(h, seed):
    rect(0, 0, W, h, '#0f4a7e')
    r = random.Random(seed)
    for _ in range(int(h / 5)):
        x, y, w = r.uniform(-10, W), r.uniform(0, h), r.uniform(6, 12)
        emit(f'<path d="M{x:.1f} {y:.1f} q{w / 4:.1f} -2.4 {w / 2:.1f} 0 t{w / 2:.1f} 0" stroke="#3f86c0" '
             f'stroke-opacity="{r.uniform(0.45, 0.85):.2f}" stroke-width="1.6" fill="none" stroke-linecap="round"/>')

def bridge(lo, up, built, x=200):
    """From the back edge of the lower island up to the front edge of the upper one."""
    nl, nu = size(lo), size(up)
    hl, hu = edge_h(lo, 0), edge_h(up, nu - 1)
    yl = lo['cy'] - nl * DP / 2 - hl * D
    yu = up['cy'] + nu * DP / 2 - hu * D
    if not built:
        line(x, yu + 4, x, yl - 2, '#ffffff', 2, ' stroke-dasharray="1 7" opacity="0.25"')
        return
    rect(x - 2, yu + 12, 16, yl - yu, '#021326', ' opacity="0.28"')
    steps = max(2, int((yl - yu) / 15))
    for k in range(steps + 1):
        t = k / steps
        y = yu + (yl - yu) * t; h = hu + (hl - hu) * t
        for dx in (-7, 7): rect(x + dx - 1, y, 2, h * D, '#5e3f22')
    rect(x - 8, yu - 1, 16, yl - yu + 2, '#c99a62')
    for k in range(int((yl - yu) / 3.2)): rect(x - 8, yu + k * 3.2, 16, 0.7, '#8c6538')
    rect(x - 8, yu - 1, 1.6, yl - yu + 2, '#8c6538'); rect(x + 6.4, yu - 1, 1.6, yl - yu + 2, '#8c6538')
    for dx in (-8.6, 8.6):
        line(x + dx, yu - 6, x + dx, yl - 6, '#e8d3a8', 0.9)
        for k in range(steps + 1):
            y = yu + (yl - yu) * k / steps
            line(x + dx, y, x + dx, y - 7, '#5e3f22', 1.3)

def label(isl, k):
    st = STATE[k]; name = isl['name']; locked = st == 'locked'; grand = k == len(ISLANDS) - 1
    n = size(isl); ly = isl['cy'] + n * DP / 2 + 30
    txt = f'{name} · {UNLOCK[k]}' if locked else name
    w = len(txt) * 6.7 + (36 if locked else 24)
    lx = 200 - 14 - w / 2
    stroke = ' stroke="#f2c94c" stroke-opacity="0.8"' if grand else (' stroke="#4fc3ff"' if st == 'current' else '')
    emit(f'<rect x="{lx - w / 2:.1f}" y="{ly - 11:.1f}" width="{w:.1f}" height="22" rx="11" fill="#06121f" fill-opacity="0.82"{stroke}/>')
    colr = '#e8c877' if grand else ('#c7d0da' if locked else '#ffffff')
    if locked:
        kx = lx - w / 2 + 14
        rect(kx - 3.5, ly - 1.5, 7, 6, '#9fb0c2', ' rx="1.2"')
        path(f'M{kx - 2:.1f} {ly - 1.5:.1f} v-2 a2 2 0 0 1 4 0 v2', stroke='#9fb0c2', sw=1.3)
        nm = name.replace("'", '&#39;')
        emit(f'<text x="{kx + 9:.1f}" y="{ly + 4:.1f}" font-size="12" font-weight="700" fill="{colr}">{nm}'
             f'<tspan font-weight="500" fill="#9fb0c2"> · {UNLOCK[k]}</tspan></text>')
    else:
        text(lx, ly + 4, name, 12, colr, 700)
    if st == 'current':
        px = 214
        emit(f'<rect x="{px:.1f}" y="{ly - 11:.1f}" width="86" height="22" rx="11" fill="#0a84ff"/>')
        text(px + 43, ly + 4, 'You are here', 11.5, '#ffffff', 700)
        rect(px, ly + 18, 150, 5, '#ffffff', ' rx="2.5" fill-opacity="0.18"')
        rect(px, ly + 18, 60, 5, '#4fc3ff', ' rx="2.5"')
        text(px, ly + 37, '40% built · next in 24 min', 11.5, '#d6e8f7', 400, 'start')

def map_svg():
    y, gap = 150, 64
    for k in range(len(ISLANDS) - 1, -1, -1):
        isl = ISLANDS[k]; n = size(isl)
        if k != len(ISLANDS) - 1: y += top_h(isl) * D + 46
        isl['cy'] = y + n * DP / 2
        y = isl['cy'] + n * DP / 2 + gap
    H = int(y + 10)
    svg_open(W, H); sea(H, 7)
    for k in range(len(ISLANDS) - 1, -1, -1):
        isl = ISLANDS[k]
        draw_island(isl, 200, isl['cy'], 1.0, STATE[k] == 'locked')
        if k > 0: bridge(ISLANDS[k - 1], isl, STATE[k] != 'locked')
    for k, isl in enumerate(ISLANDS): label(isl, k)
    emit('</svg>')

def gallery_svg():
    spots, y = [], 70
    rows = [(0, 1), (2, 3), (4, 5), (6, 7), (8,), (9,)]
    for row in rows:
        if row == (9,): y += 70
        th = max(top_h(ISLANDS[k]) for k in row)
        y += th * D * 0.82 + 40
        sc = 0.95 if row == (9,) else 0.82
        n = max(size(ISLANDS[k]) for k in row)
        cy = y + n * DP * sc / 2
        xs = [200] if len(row) == 1 else [102, 298]
        for k, x in zip(row, xs): spots.append((k, x, cy, sc))
        y = cy + n * DP * sc / 2 + 62
    H = int(y)
    svg_open(W, H); sea(H, 3)
    for k, x, cy, sc in spots:
        isl = ISLANDS[k]
        draw_island(isl, x, cy, sc)
        ny = cy + size(isl) * DP * sc / 2 + 24
        text(x, ny, isl['name'], 14, '#e8c877' if k == 9 else '#ffffff', 700)
        a, b = FEAT[isl['name']]
        text(x, ny + 17, a, 11.5, '#b9d2e8'); text(x, ny + 31, b, 11.5, '#b9d2e8')
    emit('</svg>')

STEPS = [(0.02, 'Upgrade 1 of 50', ['Just unlocked: a small ice', 'floe rises from the sea']),
         (0.26, 'Upgrade 13 of 50', ['Each upgrade adds blocks', 'until it is a full square']),
         (0.5, 'Upgrade 25 of 50', ['Hills rise a layer at a time', 'and the first pines appear']),
         (0.76, 'Upgrade 38 of 50', ['Pines, igloos and penguins', 'arrive one by one']),
         (1.0, 'Upgrade 50 of 50', ['Finished: the bridge to', 'Candy Isle is built'])]

def progress_svg():
    H = 5 * 170 + 30
    svg_open(W, H); sea(H, 11)
    for k, (pr, title, lines) in enumerate(STEPS):
        cy = 105 + k * 170
        draw_island(ISLANDS[3], 108, cy, 0.62, progress=pr)
        text(215, cy - 14, title, 14, '#ffffff', 700, 'start')
        for m, s in enumerate(lines): text(215, cy + 6 + 16 * m, s, 12, '#c3d6e8', 400, 'start')
        rect(215, cy + 36, 150, 5, '#ffffff', ' rx="2.5" fill-opacity="0.16"')
        rect(215, cy + 36, 150 * pr, 5, '#4fc3ff', ' rx="2.5"')
    emit('</svg>')

def one_svg(k):
    isl = ISLANDS[k]; n = size(isl)
    H = int(n * DP + top_h(isl) * D + 170)
    svg_open(W, H); sea(H, 5)
    isl['cy'] = H - n * DP / 2 - 60
    draw_island(isl, 200, isl['cy'], 1.0)
    emit('</svg>')

def hero_svg(k=3, pr=0.4, w=440, h=300):
    svg_open(w, h); rect(0, 0, w, h, '#0f4a7e')
    r = random.Random(2)
    for _ in range(40):
        x, y, ww = r.uniform(-10, w), r.uniform(0, h), r.uniform(6, 12)
        emit(f'<path d="M{x:.1f} {y:.1f} q{ww / 4:.1f} -2.4 {ww / 2:.1f} 0 t{ww / 2:.1f} 0" stroke="#3f86c0" stroke-opacity="0.7" stroke-width="1.6" fill="none" stroke-linecap="round"/>')
    isl = ISLANDS[k]
    draw_island(isl, w / 2, h / 2 + 40, 1.05, progress=pr)
    emit('</svg>')

def strip_svg(w=1116, h=190):
    svg_open(w, h); rect(0, 0, w, h, '#0f4a7e')
    r = random.Random(4)
    for _ in range(70):
        x, y, ww = r.uniform(-10, w), r.uniform(0, h), r.uniform(6, 12)
        emit(f'<path d="M{x:.1f} {y:.1f} q{ww / 4:.1f} -2.4 {ww / 2:.1f} 0 t{ww / 2:.1f} 0" stroke="#3f86c0" stroke-opacity="0.7" stroke-width="1.6" fill="none" stroke-linecap="round"/>')
    step = w / 10
    for k, isl in enumerate(ISLANDS):
        x = step * k + step / 2; sc = 0.36 if k < 9 else 0.29
        draw_island(isl, x, 112, sc, STATE[k] == 'locked', 0.4 if STATE[k] == 'current' else None)
        if k < 9: line(x + step * 0.36, 118, x + step * 0.64, 118, '#e8d3a8' if STATE[k + 1] != 'locked' else '#ffffff', 2,
                       '' if STATE[k + 1] != 'locked' else ' stroke-dasharray="1 6" opacity="0.35"')
    emit('</svg>')

if __name__ == '__main__':
    if sys.argv[1:2] == ['strip']:
        strip_svg(); sys.stdout.write('\n'.join(out)); sys.exit()
    if sys.argv[1:2] == ['hero']:
        hero_svg(); sys.stdout.write('\n'.join(out)); sys.exit()
    mode = (sys.argv[1:] or ['map'])[0]
    {'map': map_svg, 'gallery': gallery_svg, 'progress': progress_svg}.get(mode, lambda: one_svg(int(sys.argv[2])))()
    sys.stdout.write('\n'.join(out))
