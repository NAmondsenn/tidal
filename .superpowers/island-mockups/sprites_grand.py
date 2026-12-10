"""The Grand Isle: white marble, gold and blue water."""
from core import *

MARBLE = ('#fbf9f4', '#e2ddd0', '#c9c3b4')
GOLD, GOLD_D, GOLD_L = '#f2c94c', '#c99a1f', '#ffe9a0'

def sparkle(x, y, r=2.2, c='#ffe9a0'):
    path(f'M{x:.1f} {y - r * 2:.1f} L{x + r * 0.45:.1f} {y - r * 0.45:.1f} L{x + r * 2:.1f} {y:.1f} L{x + r * 0.45:.1f} {y + r * 0.45:.1f} '
         f'L{x:.1f} {y + r * 2:.1f} L{x - r * 0.45:.1f} {y + r * 0.45:.1f} L{x - r * 2:.1f} {y:.1f} L{x - r * 0.45:.1f} {y - r * 0.45:.1f} Z', c)

@sprite('palace')
def palace(x, y):
    shadow(x + 12, y + 4, 34, 8, 0.25)
    box(x, y - 6, 22, 6, MARBLE, 12)
    for k in range(3): rect(x - 8 + k * 0.0, y + 6 + k * 2 - 0.0, 16, 2, shade(MARBLE[1], -0.05 * k))
    box(x, y - 22, 16, 16, MARBLE, 8)
    for k in range(7):
        cx = x - 13 + k * 4.33
        rect(cx - 1, y - 14, 2, 14, '#ffffff'); rect(cx + 0.6, y - 14, 0.8, 14, '#d6d0c2')
    rect(x - 16, y - 15.5, 32, 2, GOLD)
    rect(x - 2.5, y - 8, 5, 8, '#5fb8d6')
    cylinder(x, y - 22, 8, 6, '#fbf9f4', '#e2ddd0')
    dome(x, y - 28, 9.5, 12, GOLD)
    line(x, y - 40, x, y - 48, GOLD_D, 1.4); circ(x, y - 48.5, 1.8, GOLD_L)
    for dx in (-19, 19):
        cylinder(x + dx, y + 8, 4.2, 30, '#fbf9f4', '#e2ddd0')
        for k in range(2): rect(x + dx - 4.2, y - 4 - k * 11, 8.4, 1.4, GOLD)
        cone(x + dx, y - 22, 5, 13, GOLD)
        line(x + dx, y - 35, x + dx, y - 43, '#e2ddd0', 0.8)
        poly([(x + dx, y - 43), (x + dx + 6, y - 41.5), (x + dx, y - 40)], '#3aa0dc')

@sprite('villa')
def villa(x, y):
    shadow(x + 5, y + 2, 13, 4)
    box(x, y - 9, 9, 9, MARBLE, 6)
    rect(x - 6.5, y - 1, 4, 4.5, '#5fb8d6'); rect(x + 2.5, y - 1, 4, 4.5, '#5fb8d6')
    rect(x - 9, y + 3.6, 18, 1, GOLD)
    roof(x, y - 9, 10.5, 9, GOLD, GOLD_D, 7)
    circ(x - 3, y - 13, 1, '#ffffff', ' opacity="0.6"')

@sprite('tower')
def tower(x, y):
    shadow(x + 7, y + 2, 9, 3)
    cylinder(x, y, 6, 44, '#fbf9f4', '#e2ddd0')
    for k in range(4): rect(x - 6, y - 8 - k * 10, 12, 1.4, GOLD)
    for k in range(4): rect(x - 1.2, y - 14 - k * 10, 2.4, 3.6, '#5fb8d6')
    ell(x, y - 44, 7.5, 7.5 * K, GOLD_D)
    cone(x, y - 45, 6.5, 20, GOLD)
    glow(x, y - 66, 6, GOLD_L, 0.4)
    sparkle(x, y - 66, 1.8, '#ffffff')

@sprite('fountain')
def fountain(x, y):
    shadow(x + 3, y + 2, 13, 4.5)
    cylinder(x, y + 1, 11, 3.5, '#f7f4ee', '#e2ddd0')
    ell(x, y - 2.5, 9.5, 9.5 * K - 0.5, '#55dcf2')
    ell(x - 3, y - 3.5, 3, 1, '#ffffff', ' opacity="0.6"')
    cylinder(x, y - 2, 1.6, 9, '#f7f4ee', '#e2ddd0')
    cylinder(x, y - 10, 5, 1.6, '#f7f4ee', '#e2ddd0')
    ell(x, y - 11.6, 4.2, 2.2, '#55dcf2')
    for k in (-1, 1):
        path(f'M{x:.1f} {y - 13:.1f} q{k * 5:.1f} -7 {k * 9:.1f} 8', stroke='#b6f6ff', sw=1.1)
    path(f'M{x:.1f} {y - 12:.1f} v-8', stroke='#d9fbff', sw=1.3)
    circ(x, y - 21, 1.2, '#d9fbff')

@sprite('statue')
def statue(x, y):
    shadow(x + 3, y + 1, 5, 1.8)
    box(x, y - 5, 3.8, 5, MARBLE, 2.6)
    path(f'M{x - 2:.1f} {y - 5:.1f} L{x - 1.4:.1f} {y - 14:.1f} L{x + 1.4:.1f} {y - 14:.1f} L{x + 2:.1f} {y - 5:.1f} Z', GOLD)
    circ(x, y - 15.6, 1.8, GOLD)
    line(x + 1.2, y - 13, x + 4, y - 18, GOLD, 1.1); circ(x + 4.2, y - 18.6, 1.1, GOLD_L)

@sprite('hedge')
def hedge(x, y):
    shadow(x + 3, y + 1, 9, 2.6)
    rect(x - 8, y - 5, 16, 5.5, '#2f8a47', ' rx="2.5"')
    rect(x - 8, y - 6.2, 16, 3, '#45a95c', ' rx="1.5"')
    for dx in (-5, 0, 5): circ(x + dx, y - 5, 1, '#ff8fc0')

@sprite('topiary')
def topiary(x, y):
    shadow(x + 2, y + 1, 4, 1.4)
    box(x, y - 3, 2.8, 3, ('#c99a62', '#a87b48', '#8c6538'), 1.8)
    line(x, y - 4, x, y - 9, '#7a5230', 1)
    circ(x, y - 12.5, 4.5, '#2f8a47'); circ(x - 1.4, y - 14, 2.2, '#58bf6a')

@sprite('loungers')
def loungers(x, y):
    for dx in (-6, 5):
        shadow(x + dx + 2, y + 2, 4, 1.4, 0.15)
        poly([(x + dx - 3, y + 3), (x + dx + 3, y + 3), (x + dx + 3, y - 3), (x + dx - 3, y - 3)], '#ffffff')
        poly([(x + dx - 3, y - 3), (x + dx + 3, y - 3), (x + dx + 2.4, y - 7), (x + dx - 2.4, y - 7)], '#f2f2f2')
        rect(x + dx - 2.4, y - 1.5, 4.8, 3.5, '#3aa0dc')
    line(x, y + 2, x, y - 15, '#f5f5f7', 1)
    path(f'M{x - 9:.1f} {y - 13:.1f} Q{x:.1f} {y - 21:.1f} {x + 9:.1f} {y - 13:.1f} Z', GOLD)
    path(f'M{x - 9:.1f} {y - 13:.1f} Q{x - 4:.1f} {y - 18:.1f} {x:.1f} {y - 17.5:.1f} L{x:.1f} {y - 13:.1f} Z', '#ffffff')

@sprite('yacht')
def yacht(x, y):
    ell(x, y + 4, 26, 4, '#ffffff', ' opacity="0.3"')
    path(f'M{x - 24:.1f} {y - 2:.1f} L{x + 26:.1f} {y - 2:.1f} L{x + 18:.1f} {y + 6:.1f} L{x - 20:.1f} {y + 6:.1f} Z', '#ffffff')
    rect(x - 21, y + 1, 41, 1.6, '#1f4f8a')
    path(f'M{x - 14:.1f} {y - 2:.1f} L{x + 14:.1f} {y - 2:.1f} L{x + 10:.1f} {y - 8:.1f} L{x - 12:.1f} {y - 8:.1f} Z', '#f2f2f2')
    for k in range(5): rect(x - 9 + k * 4.2, y - 6.6, 2.6, 2, '#2b4a6e')
    path(f'M{x - 7:.1f} {y - 8:.1f} L{x + 6:.1f} {y - 8:.1f} L{x + 4:.1f} {y - 12:.1f} L{x - 5:.1f} {y - 12:.1f} Z', '#e8e8ec')
    line(x - 1, y - 12, x - 1, y - 18, '#c9c3b4', 0.8)
    line(x - 22, y - 1, x + 24, y - 1, GOLD, 0.8)

@sprite('fireworks')
def fireworks(x, y):
    for fx, fy, c, r in [(x - 30, y - 60, GOLD_L, 12), (x + 26, y - 72, '#ff8fc0', 10), (x + 4, y - 84, '#9fd8ff', 8)]:
        for k in range(12):
            a = k * math.pi / 6
            line(fx + math.cos(a) * r * 0.35, fy + math.sin(a) * r * 0.35, fx + math.cos(a) * r, fy + math.sin(a) * r, c, 1.1, ' opacity="0.85"')
        circ(fx, fy, 1.4, '#ffffff')

@sprite('goldarch')
def gold_arch(x, y):
    shadow(x + 5, y + 2, 13, 3.5)
    for dx in (-9, 9):
        box(x + dx, y - 18, 2.4, 18, (GOLD_L, GOLD, GOLD_D), 1.8)
    path(f'M{x - 9:.1f} {y - 18:.1f} Q{x:.1f} {y - 30:.1f} {x + 9:.1f} {y - 18:.1f}', stroke=GOLD, sw=4)
    path(f'M{x - 9:.1f} {y - 19:.1f} Q{x:.1f} {y - 31:.1f} {x + 9:.1f} {y - 19:.1f}', stroke=GOLD_L, sw=1.2)
    sparkle(x, y - 29, 1.6, '#ffffff')

@sprite('sparkles')
def sparkles(x, y):
    r = rng(x, y, 8)
    for _ in range(4): sparkle(x + r.uniform(-14, 14), y - r.uniform(10, 40), r.uniform(1.2, 2.2))
