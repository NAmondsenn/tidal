"""Pharaoh's Sands and Frost Isle."""
from core import *

STONE, STONE_SIDE, STONE_DARK = '#e9c27a', '#c99f58', '#a9854a'
GOLD, GOLD_D = '#f2c94c', '#c99a1f'

@sprite('pyramid')
def pyramid(x, y, w=30, ht=40):
    dd = w * K
    poly([(x + w, y - dd), (x + w + 20, y + dd + 5), (x + w, y + dd)], '#000000', ' opacity="0.16"')
    roof(x, y, w, ht, STONE, STONE_SIDE, dd)
    for k in range(1, 8):
        t = k / 8
        yy = y + dd - (dd + ht) * t
        line(x - w + w * t, yy, x + w - w * t, yy, shade(STONE, -0.16), 0.7)
    f = 0.2
    yf = y - ht + f * (dd + ht); yb = y - ht + f * (ht - dd)
    poly([(x - w * f, yf), (x - w * f, yb), (x, y - ht)], '#d9ad2c')
    poly([(x + w * f, yf), (x + w * f, yb), (x, y - ht)], GOLD_D)
    poly([(x - w * f, yf), (x + w * f, yf), (x, y - ht)], GOLD)
    circ(x - 1, y - ht + 3.5, 1, '#ffffff', ' opacity="0.85"')

@sprite('pyramid_s')
def pyramid_small(x, y): pyramid(x, y, 15, 21)

@sprite('sphinx')
def sphinx(x, y):
    cols = (STONE, STONE_SIDE, STONE_DARK)
    shadow(x + 5, y + 2, 15, 4)
    box(x + 4, y - 5, 9, 5, cols, 5)
    box(x - 3, y + 2, 2.2, 2.5, cols, 3)
    box(x + 2, y + 2, 2.2, 2.5, cols, 3)
    box(x - 3, y - 12, 4.4, 9, cols, 3.2)
    for k in range(4):
        c = '#2f6fd6' if k % 2 else GOLD
        rect(x - 8.6, y - 13 + k * 2.2, 1.8, 1.1, c); rect(x + 1.6, y - 13 + k * 2.2, 1.8, 1.1, c)
    rect(x - 5.4, y - 12.5, 4.8, 5, '#dcb36c')
    circ(x - 4.3, y - 10.6, 0.5, '#3a2a1a'); circ(x - 1.7, y - 10.6, 0.5, '#3a2a1a')
    rect(x - 4, y - 8.6, 2.2, 0.6, '#8a6a3a')

@sprite('obelisk')
def obelisk(x, y, h=30):
    shadow(x + 6, y + 1, 7, 2.2)
    box(x, y - 2, 4.5, 2, ('#d9b06a', '#b88f4a', '#9a743a'), 3)
    rect(x - 2.6, y - h, 5.2, h - 2, STONE); rect(x + 0.9, y - h, 1.7, h - 2, STONE_SIDE)
    roof(x, y - h, 2.6, 5, GOLD, GOLD_D, 1.6)
    for k in range(5):
        rect(x - 1.4, y - h + 5 + k * 4.4, 1.6, 1.2, '#8a6a3a')

@sprite('tent')
def tent(x, y, c='#f5efe0', stripe='#e5483e'):
    shadow(x + 5, y + 1, 11, 3.5)
    poly([(x - 9, y + 3), (x, y - 11), (x, y - 18), (x - 9, y - 4)], shade(c, -0.05))
    poly([(x + 9, y + 3), (x, y - 11), (x, y - 18), (x + 9, y - 4)], shade(c, -0.15))
    poly([(x - 9, y + 3), (x + 9, y + 3), (x, y - 11)], c)
    poly([(x - 6.4, y - 0.6), (x + 6.4, y - 0.6), (x + 5.4, y - 2.2), (x - 5.4, y - 2.2)], stripe)
    poly([(x - 2.6, y + 3), (x + 2.6, y + 3), (x, y - 4)], '#6b4423')

@sprite('camel')
def camel(x, y):
    c = '#c99a5a'
    shadow(x + 2, y + 1, 9, 2.5)
    for dx in (-5, -2, 3, 6): line(x + dx, y, x + dx, y - 7, '#a87a42', 1.4)
    ell(x, y - 9, 7.5, 3.6, c); ell(x - 1, y - 12, 3.4, 3, c)
    path(f'M{x + 6:.1f} {y - 10:.1f} Q{x + 10:.1f} {y - 12:.1f} {x + 10:.1f} {y - 17:.1f}', stroke=c, sw=2.4)
    ell(x + 11.5, y - 17.5, 2.6, 1.6, c)
    circ(x + 12.5, y - 18.2, 0.4, '#3a2a1a')
    rect(x - 4, y - 13.5, 6, 2, '#e5483e')

@sprite('gate')
def gate(x, y):
    shadow(x + 6, y + 1, 18, 4)
    rect(x - 4, y - 15, 8, 3, '#e6c584')
    rect(x - 3, y - 12, 6, 14, '#6b4a2a', ' opacity="0.55"')
    for dx in (-10, 10):
        poly([(x + dx - 7, y + 2), (x + dx + 7, y + 2), (x + dx + 5, y - 22), (x + dx - 5, y - 22)], '#e6c584')
        poly([(x + dx + 2.5, y + 2), (x + dx + 7, y + 2), (x + dx + 5, y - 22), (x + dx + 1.5, y - 22)], '#c9a15a')
        rect(x + dx - 5.5, y - 24.5, 11, 2.6, '#c9a15a')
        for k in range(3): rect(x + dx - 4, y - 18 + k * 5, 8, 1.2, ['#2f6fd6', GOLD, '#c2362c'][k])

@sprite('igloo')
def igloo(x, y, r=11):
    shadow(x + 4, y + 2, r + 3, 4)
    dome(x, y, r, r * 0.95, '#f4f8fc', False)
    for k in (1, 2):
        hy = y - r * 0.95 * k / 3; hw = r * math.sqrt(1 - (k / 3) ** 2)
        path(f'M{x - hw:.1f} {hy:.1f} Q{x:.1f} {hy + 2.2:.1f} {x + hw:.1f} {hy:.1f}', stroke='#c3d2df', sw=0.7)
    for dx in (-5, 0, 5): line(x + dx, y - r * 0.3, x + dx + 1, y - r * 0.6, '#c3d2df', 0.6)
    path(f'M{x - 4.5:.1f} {y + 4:.1f} L{x - 4.5:.1f} {y:.1f} A4.5 4.5 0 0 1 {x + 4.5:.1f} {y:.1f} L{x + 4.5:.1f} {y + 4:.1f} Z', '#e7eef5')
    path(f'M{x - 2.6:.1f} {y + 4:.1f} L{x - 2.6:.1f} {y + 1:.1f} A2.6 2.6 0 0 1 {x + 2.6:.1f} {y + 1:.1f} L{x + 2.6:.1f} {y + 4:.1f} Z', '#4a5d70')

@sprite('snowman')
def snowman(x, y):
    shadow(x + 3, y + 1, 7, 2.6)
    for cy_, r in [(y - 4.5, 5), (y - 12, 3.8), (y - 18, 2.8)]:
        circ(x, cy_, r, '#ffffff'); circ(x + r * 0.35, cy_ + r * 0.25, r * 0.7, '#e3ecf4', ' opacity="0.8"')
    path(f'M{x - 3.5:.1f} {y - 14.6:.1f} Q{x:.1f} {y - 13:.1f} {x + 3.5:.1f} {y - 14.6:.1f}', stroke='#e5483e', sw=1.8)
    line(x + 2.6, y - 14, x + 3.4, y - 10, '#e5483e', 1.6)
    rect(x - 2.6, y - 23.5, 5.2, 3.5, '#26262b'); rect(x - 3.8, y - 20.4, 7.6, 1.1, '#26262b')
    poly([(x + 0.6, y - 18.2), (x + 5, y - 17.4), (x + 0.6, y - 16.8)], '#ff8a2a')
    circ(x - 1, y - 18.8, 0.45, '#26262b'); circ(x + 1, y - 18.8, 0.45, '#26262b')
    for dy in (-11, -13.5): circ(x, y + dy, 0.5, '#26262b')
    line(x - 3.6, y - 12, x - 9, y - 15, '#7a5230', 0.9); line(x + 3.6, y - 12, x + 9, y - 16, '#7a5230', 0.9)

@sprite('penguin')
def penguin(x, y):
    shadow(x + 1, y + 0.5, 3.4, 1.2)
    ell(x, y - 4.5, 3, 4.5, '#1f2430'); ell(x + 0.5, y - 4, 1.9, 3.3, '#ffffff')
    poly([(x + 1.5, y - 7.2), (x + 4, y - 6.6), (x + 1.5, y - 6)], '#ff9a2a')
    circ(x + 1, y - 7.8, 0.5, '#ffffff'); circ(x + 1.1, y - 7.8, 0.25, '#1f2430')
    ell(x - 1, y + 0.2, 1.2, 0.5, '#ff9a2a'); ell(x + 1.6, y + 0.2, 1.2, 0.5, '#ff9a2a')

@sprite('penguins')
def penguins(x, y):
    penguin(x - 5, y - 1); penguin(x + 1, y + 1.5); penguin(x + 6, y - 2)

@sprite('icecrystal')
def ice_crystal(x, y):
    shadow(x + 3, y + 1, 8, 2.5, 0.15)
    for dx, h, w in [(-4, 12, 2.4), (3, 17, 2.8), (0, 22, 3.2), (6, 10, 2)]:
        poly([(x + dx - w, y), (x + dx - w, y - h + w), (x + dx, y - h), (x + dx + w, y - h + w), (x + dx + w, y)], '#c9f1ff', ' opacity="0.95"')
        poly([(x + dx, y), (x + dx, y - h), (x + dx + w, y - h + w), (x + dx + w, y)], '#8fd3ee', ' opacity="0.95"')
        line(x + dx - w * 0.5, y - 2, x + dx - w * 0.5, y - h + w + 1, '#ffffff', 0.7, ' opacity="0.8"')

@sprite('cabin')
def cabin(x, y):
    shadow(x + 6, y + 2, 15, 4.5)
    box(x, y - 10, 11, 10, ('#8a5a33', '#9b6a3f', '#6e4524'), 6)
    for k in range(4): rect(x - 11, y - 3.6 + k * 2.5, 22, 0.8, '#6e4524')
    rect(x - 2.2, y + 0.5, 4.4, 5.5, '#4a2f18')
    rect(x + 4, y - 2, 4, 3.4, '#ffd97a'); rect(x - 8, y - 2, 4, 3.4, '#ffd97a')
    roof(x, y - 10, 13, 12, '#ffffff', '#dfe8f0', 7.5)
    rect(x + 6, y - 27, 3.2, 9, '#7d7d85'); rect(x + 5.6, y - 28, 4, 1.6, '#ffffff')
    for k, (dx, dy, r) in enumerate([(8, -31, 2.4), (10, -36, 3), (13, -42, 3.6)]):
        circ(x + dx, y + dy, r, '#ffffff', f' opacity="{0.6 - k * 0.15:.2f}"')

@sprite('aurora')
def aurora(x, y):
    for dy, c, w, op in [(0, '#5cf2b0', 7, 0.35), (8, '#b48cff', 5, 0.3), (-7, '#7cf0ff', 3, 0.3)]:
        path(f'M{x - 80:.1f} {y + dy:.1f} q20 -14 40 -4 t40 -6 t40 2 t40 -8', stroke=c, sw=w, extra=f' opacity="{op}"')
