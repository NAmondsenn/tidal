"""Candy Isle and Volcano Isle."""
from core import *
from sprites_nature import rock

SPRINKLES = ['#ff5fa2', '#7ad7ff', '#ffe066', '#8ef0a0', '#ffffff', '#b07cf5']

@sprite('lollipop')
def lollipop(x, y, c1='#ff5fa2', c2='#ffffff', h=18, r=6.5):
    shadow(x + 3, y + 1, 4, 1.6)
    line(x, y, x, y - h, '#f5f5f7', 1.6)
    cx, cy = x, y - h - r + 1
    circ(cx, cy, r, c1)
    path(f'M{cx - r * 0.15:.1f} {cy:.1f} a{r * 0.25:.1f} {r * 0.25:.1f} 0 1 1 {r * 0.5:.1f} 0 '
         f'a{r * 0.5:.1f} {r * 0.5:.1f} 0 1 1 {-r:.1f} 0 a{r * 0.75:.1f} {r * 0.75:.1f} 0 1 1 {r * 1.5:.1f} 0', stroke=c2, sw=1.3)
    circ(cx - r * 0.45, cy - r * 0.45, r * 0.22, '#ffffff', ' opacity="0.7"')

@sprite('lollipop_b')
def lollipop_blue(x, y): lollipop(x, y, '#5fb8ff', '#ffffff', 14, 5.5)

@sprite('lollipop_y')
def lollipop_yellow(x, y): lollipop(x, y, '#ffd84f', '#ff5fa2', 22, 7.5)

@sprite('cane')
def candy_cane(x, y, h=22):
    shadow(x + 4, y + 1, 4, 1.5)
    d = f'M{x:.1f} {y:.1f} V{y - h:.1f} a4.5 4.5 0 0 1 9 0 v3'
    path(d, stroke='#ffffff', sw=3.2)
    path(d, stroke='#e5243b', sw=3.2, extra=' stroke-dasharray="2.4 2.4"')

@sprite('gumdrop')
def gumdrop(x, y, c='#7ad7ff'):
    shadow(x + 2, y + 1, 5, 1.8)
    path(f'M{x - 5:.1f} {y + 1:.1f} Q{x - 5:.1f} {y - 9:.1f} {x:.1f} {y - 9:.1f} Q{x + 5:.1f} {y - 9:.1f} {x + 5:.1f} {y + 1:.1f} Z', c)
    path(f'M{x + 1:.1f} {y - 9:.1f} Q{x + 5:.1f} {y - 9:.1f} {x + 5:.1f} {y + 1:.1f} L{x + 2:.1f} {y + 1:.1f} Z', shade(c, -0.15))
    circ(x - 2, y - 5.5, 1.2, '#ffffff', ' opacity="0.6"')
    r = rng(x, y)
    for _ in range(5): circ(x + r.uniform(-3.5, 3.5), y + r.uniform(-7, 0), 0.4, '#ffffff', ' opacity="0.8"')

@sprite('gumdrops')
def gumdrops(x, y):
    gumdrop(x - 5, y - 1, '#ff5fa2'); gumdrop(x + 4, y - 2, '#8ef0a0'); gumdrop(x, y + 2, '#ffe066')

@sprite('cupcake')
def cupcake(x, y, s=1.0, frost='#ffb3d1'):
    shadow(x + 3 * s, y + 1, 8 * s, 2.6 * s)
    w = 6.5 * s
    poly([(x - w, y - 9 * s), (x + w, y - 9 * s), (x + w * 0.75, y), (x - w * 0.75, y)], '#8fd4ff')
    for k in range(5):
        xx = x - w * 0.8 + k * w * 0.4
        line(xx, y - 9 * s, x + (xx - x) * 0.75, y, '#5fb4e6', 0.8)
    for k, (yy, rr) in enumerate([(10, 7.6), (14, 5.8), (17.5, 3.8)]):
        ell(x, y - yy * s, rr * s, rr * 0.55 * s + 1.5, shade(frost, -0.1 * (k % 2)))
    circ(x + 0.5, y - 22 * s, 2 * s, '#e5243b'); circ(x - 0.1, y - 22.6 * s, 0.6 * s, '#ffffff', ' opacity="0.7"')
    line(x + 0.5, y - 24 * s, x + 2.5, y - 27 * s, '#5c8f3a', 0.8)
    r = rng(x, y, 3)
    for _ in range(7):
        sx, sy = x + r.uniform(-5, 5) * s, y - r.uniform(10, 18) * s
        line(sx, sy, sx + 1.2, sy + 0.5, r.choice(SPRINKLES), 0.9)

@sprite('cupcake_big')
def cupcake_big(x, y): cupcake(x, y, 1.7, '#c9a6ff')

@sprite('icecream')
def icecream(x, y):
    shadow(x + 3, y + 1, 5, 1.8)
    poly([(x - 5, y - 15), (x + 5, y - 15), (x, y)], '#e0a85a')
    for k in range(3):
        line(x - 4 + k * 3, y - 15, x - 1 + k * 1.2, y - 5, '#b9823e', 0.6)
        line(x + 4 - k * 3, y - 15, x + 1 - k * 1.2, y - 5, '#b9823e', 0.6)
    circ(x, y - 18, 5.4, '#ffb3d1'); circ(x + 0.6, y - 24.5, 4.4, '#9ff0c8'); circ(x - 0.3, y - 30, 3.4, '#fff0d4')
    path(f'M{x - 3:.1f} {y - 15.5:.1f} q0 3 1.2 3 q1.2 0 1.2 -3', '#ffb3d1')
    circ(x - 1.8, y - 20, 1.2, '#ffffff', ' opacity="0.6"')
    circ(x + 0.8, y - 33.6, 1.4, '#e5243b')

@sprite('cotton')
def cotton_candy(x, y, c=('#ffb3d9', '#ffd6ec')):
    shadow(x + 3, y + 1, 9, 3)
    line(x, y, x, y - 14, '#ffffff', 2)
    cy = y - 20
    for dx, dy, r in [(-6, 2, 5.5), (6, 2, 5.5), (0, -3, 7), (-3, 4, 5), (4, 4, 5)]:
        circ(x + dx, cy + dy, r, c[0])
    for dx, dy, r in [(-3, -4, 3.5), (3, -2, 3)]:
        circ(x + dx, cy + dy, r, c[1])

@sprite('cotton_b')
def cotton_blue(x, y): cotton_candy(x, y, ('#9fd8ff', '#cdeeff'))

@sprite('donut')
def donut(x, y):
    shadow(x + 2, y + 2, 9, 3.2)
    ell(x, y - 1, 9, 5.4, '#d9954f')
    ell(x, y - 2.2, 8.2, 4.6, '#ff8fc0')
    ell(x, y - 2.2, 3, 1.8, '#c97d3d'); ell(x, y - 1.9, 2.4, 1.3, '#f0a9c6')
    r = rng(x, y, 5)
    for _ in range(10):
        a = r.uniform(0, 6.28); rr = r.uniform(4.2, 7.2)
        sx, sy = x + math.cos(a) * rr, y - 2.2 + math.sin(a) * rr * 0.55
        line(sx, sy, sx + 1.2, sy + 0.4, r.choice(SPRINKLES), 0.9)

@sprite('gingerbread')
def gingerbread(x, y):
    shadow(x + 7, y + 2, 17, 5)
    box(x, y - 12, 12, 12, ('#c98a52', '#b5743c', '#8f5a2c'), 7)
    path(f'M{x - 12:.1f} {y - 4.6:.1f}' + ' q2 2 4 0' * 6, stroke='#ffffff', sw=1.3)
    rect(x - 3, y - 0.5, 6, 7.5, '#e5243b'); circ(x, y - 0.5, 3, '#e5243b'); circ(x + 1.8, y + 3, 0.6, '#ffe066')
    for dx in (-8.5, 4.5):
        rect(x + dx, y - 1.5, 4, 4, '#fff3b0')
        line(x + dx + 2, y - 1.5, x + dx + 2, y + 2.5, '#ffffff', 0.7); line(x + dx, y + 0.5, x + dx + 4, y + 0.5, '#ffffff', 0.7)
    rect(x + 6, y - 31, 3.6, 10, '#e5243b'); rect(x + 6, y - 31, 3.6, 1.6, '#ffffff')
    roof(x, y - 12, 14.5, 14, '#ff8fc0', '#e76fa5', 9)
    path(f'M{x - 14.5:.1f} {y - 3:.1f}' + ' q1.8 2.2 3.6 0' * 8, stroke='#ffffff', sw=1.6)
    for dx, c in [(-6, '#8ef0a0'), (0, '#ffe066'), (6, '#7ad7ff')]:
        circ(x + dx, y - 9 - (6 - abs(dx)) * 0.9, 1.6, c)

@sprite('candycastle')
def candy_castle(x, y):
    shadow(x + 9, y + 3, 24, 6)
    box(x, y - 14, 11, 14, ('#fff4f8', '#ffb3d1', '#f08fb8'), 6)
    cylinder(x, y - 12, 6.5, 26, '#fff4f8', '#ffd1ea')
    for k in range(5): path(f'M{x - 5.5 + k * 2.75:.1f} {y - 38:.1f} v{2 + (k % 3) * 1.6:.1f}', stroke='#ffffff', sw=1.8)
    cone(x, y - 38, 8, 18, '#b07cf5')
    circ(x, y - 57, 2, '#ffe066')
    for dx in (-14, 14):
        cylinder(x + dx, y + 3, 5, 22, '#fff4f8', '#ffc6dc')
        for k in range(3): path(f'M{x + dx - 3.5 + k * 3.5:.1f} {y - 19:.1f} v{1.8 + k % 2 * 1.4:.1f}', stroke='#ffffff', sw=1.6)
        cone(x + dx, y - 19, 6.5, 13, '#ff5fa2')
        circ(x + dx, y - 33, 1.6, '#e5243b')
    rect(x - 3, y - 1, 6, 7, '#a0522d'); circ(x, y - 1, 3, '#a0522d')

@sprite('lavaglow')
def lava_glow(x, y, r=22):
    ell(x, y, r, r * 0.6, '#ff6a1a', ' opacity="0.25"')
    ell(x, y, r * 0.5, r * 0.3, '#ffb347', ' opacity="0.5"')
    ell(x, y, r * 0.25, r * 0.15, '#fff1a8', ' opacity="0.9"')

@sprite('smoke')
def smoke(x, y):
    r = rng(x, y, 9)
    for k in range(7):
        cx, cy = x + k * 3.2 + r.uniform(-2, 2), y - 10 - k * 9
        rr = 5 + k * 1.6
        circ(cx, cy, rr, '#5a5357' if k < 3 else '#8a8489', f' opacity="{0.7 - k * 0.07:.2f}"')
        circ(cx - rr * 0.3, cy - rr * 0.3, rr * 0.55, '#9a949a', f' opacity="{0.5 - k * 0.05:.2f}"')
    for _ in range(7):
        circ(x + r.uniform(-12, 16), y - r.uniform(8, 44), 0.9, '#ffb347')

@sprite('obsidian')
def obsidian(x, y, s=1.0):
    shadow(x + 3, y + 1, 7 * s, 2.4 * s)
    for dx, h, w in [(-4, 12, 3), (2, 18, 3.6), (7, 10, 2.6)]:
        bx = x + dx * s
        poly([(bx - w * s, y), (bx - w * 0.3 * s, y - h * s), (bx + w * s, y)], '#2a2233')
        poly([(bx - w * 0.3 * s, y - h * s), (bx + w * s, y), (bx + w * 0.2 * s, y)], '#4a3a5c')
        line(bx - w * 0.5 * s, y - 1, bx - w * 0.35 * s, y - h * s * 0.8, '#b48cff', 0.6, ' opacity="0.7"')

@sprite('charred')
def charred_tree(x, y):
    shadow(x + 3, y + 1, 6, 2)
    c = '#1f1a1d'
    path(f'M{x:.1f} {y:.1f} Q{x - 1:.1f} {y - 9:.1f} {x + 1:.1f} {y - 16:.1f}', stroke=c, sw=2.6)
    path(f'M{x:.1f} {y - 8:.1f} q-4 -2 -7 -7 M{x + 0.6:.1f} {y - 12:.1f} q4 -2 6 -8 M{x - 3.5:.1f} {y - 11.5:.1f} q-1 -3 0 -5', stroke=c, sw=1.4)
    for dx, dy in [(-7, -15), (6, -20), (1, -16.5)]:
        circ(x + dx, y + dy, 2.4, '#ff8a2a', ' opacity="0.3"'); circ(x + dx, y + dy, 1, '#ffb347')

@sprite('steam')
def steam(x, y):
    for k, (dx, dy, r) in enumerate([(0, -4, 4), (3, -10, 5.5), (-2, -17, 6.5), (4, -25, 7)]):
        circ(x + dx, y + dy, r, '#ffffff', f' opacity="{0.55 - k * 0.11:.2f}"')

@sprite('lavarock')
def lava_rock(x, y):
    rock(x, y, 1.2, '#3d3539')
    path(f'M{x - 4:.1f} {y - 3:.1f} l3 -2 l2 1.5 l3 -2', stroke='#ff7a1f', sw=0.9)
