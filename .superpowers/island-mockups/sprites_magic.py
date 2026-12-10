"""Mushroom Grove, Aether Isle and Shadow Isle."""
from core import *

def ring(cx, cy, rx, ry, c, sw=1.2, op=1.0):
    emit(f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="{rx:.1f}" ry="{ry:.1f}" fill="none" stroke="{col(c)}" stroke-width="{sw}" opacity="{op}"/>')

@sprite('mushroom')
def mushroom(x, y, h=16, r=9, cap='#e8434b', spots=True, glowc=None):
    shadow(x + 4, y + 1, r, r * 0.4)
    if glowc: glow(x, y - h - r * 0.2, r * 1.7, glowc, 0.16)
    cylinder(x, y, r * 0.3, h, '#f2e8d5', '#e6dac2')
    ell(x, y - h + 0.5, r * 0.95, r * 0.35, shade(cap, -0.35))
    dome(x, y - h, r, r * 0.75, cap)
    if spots:
        rr = rng(x, y, 2)
        for _ in range(5):
            a = rr.uniform(-2.6, -0.5); d = rr.uniform(0.3, 0.8)
            circ(x + math.cos(a) * r * d, y - h + math.sin(a) * r * 0.6 * d - 1, r * rr.uniform(0.1, 0.16), '#fff4e8')

@sprite('mush_big')
def mush_big(x, y): mushroom(x, y, 22, 13)

@sprite('mush_small')
def mush_small(x, y): mushroom(x, y, 9, 6)

@sprite('mush_glow')
def mush_glow(x, y): mushroom(x, y, 14, 8, '#3ff0e0', True, '#7ff7ef')

@sprite('mush_purple')
def mush_purple(x, y): mushroom(x, y, 12, 7.5, '#a56cf0', True, '#c9a6ff')

@sprite('toadstools')
def toadstools(x, y):
    mushroom(x - 5, y - 1, 6, 4); mushroom(x + 4, y - 2, 8, 5, '#3ff0e0', False, '#7ff7ef'); mushroom(x, y + 2, 5, 3.5)

@sprite('mushhouse')
def mush_house(x, y):
    shadow(x + 6, y + 2, 16, 5)
    cylinder(x, y, 7.5, 17, '#f2e8d5', '#e3d6bd')
    path(f'M{x - 2.8:.1f} {y + 3:.1f} V{y - 3:.1f} A2.8 2.8 0 0 1 {x + 2.8:.1f} {y - 3:.1f} V{y + 3:.1f} Z', '#7d5530')
    circ(x + 1.6, y, 0.5, '#ffe066')
    circ(x - 4.2, y - 9, 1.8, '#ffd97a'); circ(x + 4.2, y - 11, 1.8, '#ffd97a')
    rect(x + 6, y - 32, 3, 8, '#9b6a3f')
    ell(x, y - 16.5, 15, 5, '#b8323a')
    dome(x, y - 17, 16, 13, '#e8434b')
    for dx, dy, r in [(-9, -22, 2.4), (-2, -27, 2), (6, -24, 2.6), (10, -19, 1.6), (-12, -18, 1.5), (2, -20, 1.5)]:
        circ(x + dx, y + dy, r, '#fff4e8')
    circ(x + 8, y - 35, 2, '#ffffff', ' opacity="0.45"'); circ(x + 10, y - 39, 2.6, '#ffffff', ' opacity="0.3"')

@sprite('fairyring')
def fairy_ring(x, y):
    glow(x, y - 2, 12, '#7ff7ef', 0.12)
    for k in range(8):
        a = k * math.pi / 4
        mushroom(x + math.cos(a) * 10, y + math.sin(a) * 5.5, 4, 2.6, '#e8434b' if k % 2 else '#3ff0e0', False)

@sprite('spores')
def spores(x, y, c='#9ffaf2'):
    r = rng(x, y, 4)
    for _ in range(6):
        sx, sy = x + r.uniform(-14, 14), y - r.uniform(10, 40)
        circ(sx, sy, 2.2, c, ' opacity="0.25"'); circ(sx, sy, 0.8, c)

@sprite('fireflies')
def fireflies(x, y): spores(x, y, '#fff3a0')

@sprite('crystals')
def crystals(x, y, c=('#d6b3ff', '#a37cf2', '#7f56d9')):
    glow(x, y - 10, 16, c[0], 0.14)
    shadow(x + 3, y + 1, 8, 2.6, 0.18)
    for dx, h, w, tilt in [(-6, 12, 2.6, -2), (5, 15, 2.8, 2), (0, 22, 3.4, 0), (-2, 8, 2, -1)]:
        bx = x + dx; tx = bx + tilt
        poly([(bx - w, y), (tx - w, y - h + w), (tx, y - h - w * 0.8), (tx + w, y - h + w), (bx + w, y)], c[0])
        poly([(bx, y + 0.5), (tx, y - h - w * 0.8), (tx + w, y - h + w), (bx + w, y)], c[1])
        line(bx - w * 0.45, y - 1.5, tx - w * 0.45, y - h + w + 1, '#ffffff', 0.7, ' opacity="0.75"')

@sprite('crystals_c')
def crystals_cyan(x, y): crystals(x, y, ('#b6f6ff', '#5ccbe0', '#3aa6bd'))

@sprite('portal')
def portal(x, y):
    shadow(x + 6, y + 2, 17, 4.5)
    glow(x, y - 17, 24, '#b48cff', 0.16)
    ell(x, y - 17, 8.5, 13, '#7cf0ff', ' opacity="0.35"')
    for rx, ry, c in [(7, 11, '#b48cff'), (5, 8, '#d6c6ff'), (3, 5, '#ffffff')]:
        ring(x, y - 17, rx, ry, c, 1.6, 0.85)
    path(f'M{x - 11:.1f} {y - 26:.1f} Q{x:.1f} {y - 44:.1f} {x + 11:.1f} {y - 26:.1f}', stroke='#7d5fd1', sw=5)
    path(f'M{x - 11:.1f} {y - 27:.1f} Q{x:.1f} {y - 45:.1f} {x + 11:.1f} {y - 27:.1f}', stroke='#b9a0ff', sw=1.6)
    for dx in (-11, 11):
        box(x + dx, y - 26, 3.4, 26, ('#b9a0ff', '#8f72e0', '#6447b3'), 2.4)
        for k in range(3): rect(x + dx - 1, y - 20 + k * 7, 2, 2.6, '#7cf0ff')

@sprite('floatisle')
def float_isle(x, y, h=42, w=11):
    shadow(x + 2, y + 1, w * 0.9, w * 0.3, 0.14)
    by = y - h; bottom = by + w * K + 3
    poly([(x - w, bottom), (x + w, bottom), (x + w * 0.2, bottom + w * 1.5)], '#6447b3')
    poly([(x + w * 0.2, bottom), (x + w, bottom), (x + w * 0.2, bottom + w * 1.5)], '#4f378f')
    glow(x + w * 0.2, bottom + w * 1.5, 4, '#c9b3ff', 0.45)
    box(x, by, w, 3, ('#b9a0ff', '#8f72e0', '#7457c4'))
    crystals(x - 2, by + 2, ('#b6f6ff', '#5ccbe0', '#3aa6bd'))

@sprite('floatisle_s')
def float_isle_small(x, y): float_isle(x, y, 30, 7)

@sprite('runes')
def runes(x, y):
    ring(x, y, 12, 7.4, '#c9b3ff', 3.4, 0.3)
    ring(x, y, 10, 6.2, '#e6dcff', 1.1, 0.95)
    ring(x, y, 6, 3.7, '#e6dcff', 0.8, 0.7)
    for k in range(6):
        a = k * math.pi / 3
        cx, cy = x + math.cos(a) * 8, y + math.sin(a) * 4.9
        line(cx - 1, cy - 0.6, cx + 1, cy + 0.6, '#ffffff', 0.9)

@sprite('orb')
def orb(x, y):
    shadow(x + 3, y + 1, 6, 2)
    cylinder(x, y, 4, 7, '#d6c6ff', '#8f72e0')
    glow(x, y - 17, 10, '#b6f6ff', 0.3)
    circ(x, y - 17, 4.5, '#d9fbff'); circ(x - 1.5, y - 18.5, 1.4, '#ffffff')

@sprite('castle')
def dark_castle(x, y):
    shadow(x + 9, y + 3, 26, 6, 0.3)
    glow(x, y - 30, 34, '#8dffb8', 0.07)
    box(x, y - 14, 12, 14, ('#3b3352', '#2a2440', '#1c182b'), 7)
    for dx in (-8, -2, 4): rect(x + dx, y - 1, 3, 4, '#8dffb8')
    cylinder(x, y - 12, 6, 30, '#3b3352', '#2f2847')
    rect(x - 1.2, y - 34, 2.4, 4, '#8dffb8'); glow(x, y - 32, 5, '#8dffb8', 0.3)
    cone(x, y - 42, 8, 24, '#241e33')
    line(x, y - 66, x, y - 74, '#1c182b', 1)
    poly([(x, y - 74), (x + 7, y - 72.5), (x + 4, y - 71), (x + 7, y - 69.5), (x, y - 69)], '#4fd18b')
    for dx in (-14, 14):
        cylinder(x + dx, y + 3, 4.6, 22, '#3b3352', '#2f2847')
        rect(x + dx - 1, y - 12, 2, 3.4, '#8dffb8')
        cone(x + dx, y - 19, 6, 16, '#2a2238')

@sprite('deadtree')
def dead_tree(x, y, c='#2a2433'):
    shadow(x + 3, y + 1, 6, 2)
    path(f'M{x:.1f} {y:.1f} Q{x + 2:.1f} {y - 8:.1f} {x - 1:.1f} {y - 18:.1f}', stroke=c, sw=2.6)
    path(f'M{x + 0.5:.1f} {y - 7:.1f} q4 -2 7 -8 q1 -2 3 -2 M{x - 0.5:.1f} {y - 12:.1f} q-4 -1 -7 -7 '
         f'M{x - 1:.1f} {y - 16:.1f} q2 -4 5 -5 M{x - 5:.1f} {y - 15:.1f} q-2 -2 -2 -5', stroke=c, sw=1.3)

@sprite('grave')
def grave(x, y, cross=False):
    shadow(x + 3, y + 1, 5, 1.8)
    ell(x, y + 1, 5, 2, '#2a2433')
    if cross:
        rect(x - 1, y - 12, 2.2, 12, '#8f8a9c'); rect(x - 4, y - 9, 8.2, 2.2, '#8f8a9c'); rect(x + 0.6, y - 12, 0.6, 12, '#6e6a7c')
    else:
        path(f'M{x - 4:.1f} {y:.1f} V{y - 7:.1f} A4 4 0 0 1 {x + 4:.1f} {y - 7:.1f} V{y:.1f} Z', '#8f8a9c')
        path(f'M{x + 1.5:.1f} {y:.1f} V{y - 10.4:.1f} A4 4 0 0 1 {x + 4:.1f} {y - 7:.1f} V{y:.1f} Z', '#6e6a7c')
        line(x - 2, y - 6, x + 1, y - 6, '#5a566a', 0.7); line(x - 2, y - 4, x + 1, y - 4, '#5a566a', 0.7)

@sprite('cross')
def grave_cross(x, y): grave(x, y, True)

@sprite('lantern')
def lantern(x, y):
    shadow(x + 3, y + 1, 4, 1.4)
    line(x, y, x, y - 18, '#1c182b', 1.4); line(x, y - 18, x + 5, y - 18, '#1c182b', 1.2)
    glow(x + 5, y - 13, 9, '#8dffb8', 0.25)
    rect(x + 3, y - 16, 4, 5, '#8dffb8'); rect(x + 2.5, y - 16.6, 5, 1, '#1c182b'); rect(x + 2.5, y - 11, 5, 1, '#1c182b')

@sprite('ghost')
def ghost(x, y):
    gy = y - 24
    glow(x, gy, 12, '#e6fff4', 0.12)
    path(f'M{x - 6:.1f} {gy + 8:.1f} V{gy:.1f} A6 6 0 0 1 {x + 6:.1f} {gy:.1f} V{gy + 8:.1f} q-2 -2 -3 0 q-1.5 2 -3 0 q-1.5 -2 -3 0 q-1 2 -3 0 Z', '#f2fff8', extra=' opacity="0.85"')
    ell(x - 2.2, gy - 0.5, 1.1, 1.6, '#1c182b'); ell(x + 2.2, gy - 0.5, 1.1, 1.6, '#1c182b')
    shadow(x, y, 5, 1.6, 0.12)

@sprite('bats')
def bats(x, y):
    for dx, dy, s in [(-10, -46, 1), (8, -52, 0.8), (16, -40, 0.7)]:
        bx, by = x + dx, y + dy
        path(f'M{bx:.1f} {by:.1f} q{-3 * s:.1f} {-3 * s:.1f} {-7 * s:.1f} {-1 * s:.1f} q{2 * s:.1f} {1 * s:.1f} {2 * s:.1f} {3 * s:.1f} '
             f'q{2 * s:.1f} {-1 * s:.1f} {5 * s:.1f} {-2 * s:.1f} q{3 * s:.1f} {1 * s:.1f} {5 * s:.1f} {2 * s:.1f} q0 {-2 * s:.1f} {2 * s:.1f} {-3 * s:.1f} '
             f'q{-4 * s:.1f} {-2 * s:.1f} {-7 * s:.1f} {1 * s:.1f} Z', '#1c182b')

@sprite('cauldron')
def cauldron(x, y):
    shadow(x + 3, y + 1, 7, 2.4)
    glow(x, y - 9, 10, '#8dffb8', 0.25)
    path(f'M{x - 7:.1f} {y - 8:.1f} Q{x - 7:.1f} {y + 1:.1f} {x:.1f} {y + 1:.1f} Q{x + 7:.1f} {y + 1:.1f} {x + 7:.1f} {y - 8:.1f} Z', '#1f1a28')
    ell(x, y - 8, 7, 2.6, '#5ef2b3'); ell(x, y - 8, 7.6, 2.9, 'none')
    for dx, dy, r in [(-2, -11, 1.4), (2, -13, 1), (0, -16, 1.6)]:
        circ(x + dx, y + dy, r, '#8dffb8', ' opacity="0.7"')

@sprite('eyes')
def eyes(x, y):
    circ(x - 3, y - 4, 5, '#1c182b'); circ(x + 3, y - 4, 4.6, '#1c182b'); circ(x, y - 7, 4.8, '#241e33')
    for dx in (-2, 2): ell(x + dx, y - 6, 1, 0.6, '#8dffb8')
