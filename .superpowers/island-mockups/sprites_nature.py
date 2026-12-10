"""Plants, rocks and beach things. (x, y) is the ground point the thing stands on."""
from core import *

@sprite('palm')
def palm(x, y, h=26, lean=1):
    shadow(x + 6 * lean, y + 1, 10, 3.6)
    tx, ty = x + 6 * lean, y - h
    d = f'M{x:.1f} {y:.1f} Q{x + 1 * lean:.1f} {y - h * 0.6:.1f} {tx:.1f} {ty:.1f}'
    path(d, stroke='#8a5e33', sw=3.6)
    path(d, stroke='#b0814c', sw=3.6, extra=' stroke-dasharray="1.4 2.6"')
    for a, c in [(200, '#2f9a4e'), (160, '#3fb35f'), (-20, '#2f9a4e'), (20, '#3fb35f'),
                 (250, '#4cc26b'), (290, '#3fb35f'), (115, '#2f9a4e'), (65, '#4cc26b')]:
        leaf(tx, ty, a, 14, 3.2, c, 0.35)
    for dx, dy in [(-1.6, 1.4), (1.6, 1.6), (0, 2.8)]:
        circ(tx + dx, ty + dy, 1.7, '#7a4e26')

@sprite('palml')
def palm_left(x, y): palm(x, y, 24, -1)

@sprite('tree')
def tree(x, y, r=8, c=('#2f8a47', '#3fa95a', '#69cf7f')):
    shadow(x + 3, y + 1, r * 1.1, r * 0.45)
    rect(x - 1.7, y - 9, 3.4, 9, '#8a5c36')
    cy = y - 8 - r * 0.75
    circ(x + r * 0.45, cy + r * 0.2, r * 0.7, c[0])
    circ(x, cy, r, c[0])
    circ(x - r * 0.2, cy - r * 0.2, r * 0.72, c[1])
    circ(x - r * 0.42, cy - r * 0.45, r * 0.32, c[2])

@sprite('jtree')
def jungle_tree(x, y): tree(x, y, 10, ('#1f6e3a', '#2f8a47', '#4fb767'))

@sprite('jtree2')
def jungle_tree_light(x, y): tree(x, y, 8, ('#2f8a47', '#45a95c', '#7fd88f'))

@sprite('pine')
def pine(x, y, snow=False):
    shadow(x + 3, y + 1, 7, 3)
    rect(x - 1.5, y - 5, 3, 5, '#7a5230')
    for by, w, ht in [(y - 4, 8.5, 9), (y - 10, 6.8, 8.5), (y - 16, 5, 8)]:
        poly([(x - w, by), (x + w, by), (x, by - ht)], '#2e7d4f')
        poly([(x, by), (x + w, by), (x, by - ht)], '#226240')
        if snow:
            poly([(x - w * 0.55, by - ht * 0.45), (x + w * 0.55, by - ht * 0.45), (x, by - ht)], '#ffffff')
            path(f'M{x - w:.1f} {by:.1f} Q{x:.1f} {by - 2.5:.1f} {x + w:.1f} {by:.1f}', stroke='#f2f7fb', sw=1.4)

@sprite('snowpine')
def snow_pine(x, y): pine(x, y, True)

@sprite('bush')
def bush(x, y, c=('#3f9e52', '#58bf6a')):
    shadow(x + 2, y + 1, 6, 2.4)
    circ(x - 3, y - 3, 3.6, c[0]); circ(x + 3, y - 3, 3.4, c[0]); circ(x, y - 5, 4, c[1])

@sprite('flowers')
def flowers(x, y, c='#ff6b8a'):
    r = rng(x, y)
    for k in range(4):
        fx, fy = x + r.uniform(-6, 6), y + r.uniform(-3, 3)
        line(fx, fy, fx, fy - 4, '#3f9e52', 0.9)
        circ(fx, fy - 4.5, 1.6, c if k % 2 else '#ffd84f'); circ(fx, fy - 4.5, 0.6, '#ffffff')

@sprite('fern')
def fern(x, y, c='#2f8a47'):
    for a in (200, 230, 270, 310, 340):
        leaf(x, y - 1, a, 8, 1.6, c, 0.1)

@sprite('reeds')
def reeds(x, y):
    r = rng(x, y)
    for k in range(5):
        fx = x + r.uniform(-6, 6); h = r.uniform(9, 15)
        line(fx, y + 1, fx + r.uniform(-1.5, 1.5), y - h, '#5c8f3a', 1)
        if k % 2 == 0: ell(fx, y - h + 2, 1.2, 2.6, '#7a4e26')

@sprite('rock')
def rock(x, y, s=1.0, c='#9a9aa2'):
    shadow(x + 2, y + 1, 6 * s, 2.4 * s)
    path(f'M{x - 6 * s:.1f} {y:.1f} Q{x - 6 * s:.1f} {y - 6 * s:.1f} {x - 1 * s:.1f} {y - 7 * s:.1f} '
         f'Q{x + 5 * s:.1f} {y - 7 * s:.1f} {x + 6 * s:.1f} {y - 1 * s:.1f} Q{x + 6 * s:.1f} {y + 1.5 * s:.1f} {x:.1f} {y + 1.5 * s:.1f} '
         f'Q{x - 6 * s:.1f} {y + 1.5 * s:.1f} {x - 6 * s:.1f} {y:.1f} Z', c)
    path(f'M{x - 4 * s:.1f} {y - 4 * s:.1f} Q{x - 2 * s:.1f} {y - 6.5 * s:.1f} {x + 2 * s:.1f} {y - 6 * s:.1f}', stroke=shade(c, 0.35), sw=1.2 * s)
    path(f'M{x + 1 * s:.1f} {y + 1.2 * s:.1f} Q{x + 5 * s:.1f} {y + 1 * s:.1f} {x + 5.5 * s:.1f} {y - 2 * s:.1f}', stroke=shade(c, -0.25), sw=1.2 * s)

@sprite('bigrock')
def big_rock(x, y): rock(x, y, 1.6)

@sprite('umbrella')
def umbrella(x, y, c='#e5483e'):
    rect(x - 11, y - 1, 13, 5, '#4fa3e0'); rect(x - 11, y + 0.6, 13, 1, '#ffffff', ' opacity="0.8"')
    shadow(x + 4, y + 2, 11, 4, 0.18)
    line(x + 2, y + 2, x + 2, y - 15, '#f5f5f7', 1.2)
    ax, ay = x + 2, y - 20
    path(f'M{ax - 12:.1f} {ay + 6:.1f} Q{ax:.1f} {ay - 5:.1f} {ax + 12:.1f} {ay + 6:.1f} Q{ax:.1f} {ay + 9:.1f} {ax - 12:.1f} {ay + 6:.1f} Z', c)
    for k in (-1, 1):
        poly([(ax, ay - 0.5), (ax + k * 4, ay + 7.6), (ax + k * 8, ay + 7)], '#ffffff')

@sprite('sandcastle')
def sandcastle(x, y):
    shadow(x + 3, y + 1, 10, 3.5)
    box(x, y - 5, 8, 5, ('#f0cf8a', '#d2a95e', '#b88f4a'), 4)
    cylinder(x, y - 6, 3.2, 10, '#f0cf8a', '#d8b06a')
    for dx in (-6, 6):
        cylinder(x + dx, y + 1, 2.6, 9, '#f0cf8a', '#d8b06a')
    line(x, y - 16, x, y - 22, '#7d5530', 0.8)
    poly([(x, y - 22), (x + 4.5, y - 20.6), (x, y - 19.2)], '#e5483e')

@sprite('crab')
def crab(x, y):
    shadow(x, y + 1, 4, 1.5)
    for k in (-1, 1):
        path(f'M{x + 2.5 * k:.1f} {y:.1f} l{2.6 * k:.1f} 1.6 M{x + 2 * k:.1f} {y + 0.8:.1f} l{2.2 * k:.1f} 2.2', stroke='#c2362c', sw=0.9)
        circ(x + 4.4 * k, y - 2.2, 1.4, '#e5483e')
    ell(x, y - 0.6, 3.4, 2.2, '#e5483e'); ell(x - 0.8, y - 1.4, 1.4, 0.7, '#ff8a7a')
    for k in (-1, 1): circ(x + 1.1 * k, y - 3, 0.6, '#1d1d1f')

@sprite('starfish')
def starfish(x, y, c='#ff8a4c'):
    p = []
    for k in range(10):
        a = -math.pi / 2 + k * math.pi / 5; r = 4 if k % 2 == 0 else 1.7
        p.append((x + math.cos(a) * r, y + math.sin(a) * r * 0.62))
    poly(p, c)

@sprite('shells')
def shells(x, y):
    ell(x - 2, y, 1.8, 1.1, '#fff1e6'); ell(x + 3, y + 1.5, 1.4, 0.9, '#ffc9b0'); ell(x + 1, y - 2, 1.1, 0.7, '#f7e0c8')

@sprite('gulls')
def gulls(x, y):
    for dx, dy, s in [(-8, -34, 1), (4, -40, 0.8), (12, -30, 0.7)]:
        path(f'M{x + dx - 4 * s:.1f} {y + dy:.1f} q{2 * s:.1f} {-2.5 * s:.1f} {4 * s:.1f} 0 q{2 * s:.1f} {-2.5 * s:.1f} {4 * s:.1f} 0',
             stroke='#ffffff', sw=1.2)

@sprite('rowboat')
def rowboat(x, y):
    ell(x, y + 3, 14, 3.5, '#ffffff', ' opacity="0.25"')
    path(f'M{x - 13:.1f} {y - 2:.1f} Q{x:.1f} {y + 7:.1f} {x + 13:.1f} {y - 2:.1f} Z', '#8c5a2e')
    path(f'M{x - 10:.1f} {y - 2:.1f} Q{x:.1f} {y + 4:.1f} {x + 10:.1f} {y - 2:.1f} Z', '#c49a62')
    rect(x - 10, y - 3, 20, 1.6, '#6e4524')
    line(x - 3, y - 1, x - 12, y + 5, '#d9b88a', 1.1); line(x + 3, y - 1, x + 12, y + 5, '#d9b88a', 1.1)

@sprite('sailboat')
def sailboat(x, y, sail='#ffffff', hull='#e5483e'):
    ell(x, y + 3, 15, 3.5, '#ffffff', ' opacity="0.25"')
    path(f'M{x - 13:.1f} {y - 1:.1f} L{x + 13:.1f} {y - 1:.1f} L{x + 9:.1f} {y + 5:.1f} L{x - 9:.1f} {y + 5:.1f} Z', hull)
    line(x, y - 1, x, y - 26, '#e5e5ea', 1.2)
    poly([(x + 1, y - 25), (x + 1, y - 3), (x + 13, y - 3)], sail)
    poly([(x - 1, y - 21), (x - 1, y - 3), (x - 10, y - 3)], shade(sail, -0.08))

@sprite('jetty')
def jetty(x, y, n=3):
    """A wooden pier from this tile forward into the sea, n tiles long."""
    L = n * DP + 6
    for k in range(n + 1):
        for dx in (-6, 6):
            rect(x + dx - 1, y + 4 + k * DP, 2, 2 * D + 2, '#5e3f22')
    rect(x - 7, y - 2, 14, L, '#c99a62')
    for k in range(int(L / 3)):
        rect(x - 7, y - 2 + k * 3, 14, 0.7, '#8c6538')
    rect(x - 7, y - 2 + L, 14, 2.4, '#8c6538')

@sprite('lighthouse')
def lighthouse(x, y):
    shadow(x + 6, y + 1, 10, 3.5)
    cylinder(x, y, 7, 4, '#b9b9c0', '#8e8e96')
    for k, c in enumerate(['#f5f5f7', '#e5483e', '#f5f5f7', '#e5483e']):
        cylinder(x, y - 4 - 8 * k, 5.2 - k * 0.35, 8, c, c)
    top = y - 36
    ell(x, top, 6.4, 6.4 * K, '#3a3a40')
    cylinder(x, top, 3.6, 6, '#fff3b0', '#ffd84f')
    cone(x, top - 6, 4.6, 7, '#e5483e')
    poly([(x + 3, top - 3), (x + 46, top - 14), (x + 46, top + 6)], '#fff3b0', ' opacity="0.18"')
    rect(x - 1.6, y - 6.5, 3.2, 5, '#5c3a19')

@sprite('hut')
def hut(x, y):
    shadow(x + 4, y + 1, 11, 4)
    box(x, y - 8, 8, 8, ('#e3bb7f', '#c4955a', '#a67a45'), 5)
    for k in range(3): rect(x - 8, y - 2 + k * 2.6, 16, 0.6, '#a67a45')
    rect(x - 2, y + 0.5, 4, 5.5, '#6b4423')
    roof(x, y - 8, 10.5, 12, '#d9b25c', '#b8913f', 6.5)
    for k in range(5):
        line(x, y - 20, x - 10.5 + k * 5.25, y - 1.5, '#b8913f', 0.6)
