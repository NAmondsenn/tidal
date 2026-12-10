"""Drawing kit for the Tidal island mockups: squares seen from above with a slight tilt."""
import math, random

T = 9            # half a tile's width
S = 2 * T        # a tile's width
K = 0.62         # how squashed a tile's top is: 1 is straight down
DP = S * K       # a tile's depth on screen
D = 8            # height of one level

out = []
def emit(s): out.append(s)

def hexrgb(c):
    c = c.lstrip('#'); return tuple(int(c[k:k + 2], 16) for k in (0, 2, 4))

def rgbhex(r, g, b): return '#%02x%02x%02x' % tuple(max(0, min(255, round(v))) for v in (r, g, b))

def mix(a, b, f):
    a, b = hexrgb(a), hexrgb(b); return rgbhex(*(a[k] + (b[k] - a[k]) * f for k in range(3)))

def shade(c, f): return mix(c, '#ffffff', f) if f > 0 else mix(c, '#000000', -f)

def grey(c):
    r, g, b = hexrgb(c); lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255
    return mix('#1f3a55', '#7a8ca0', lum)

FILTER = [None]     # set to grey while a locked island is drawn
def col(c):
    return FILTER[0](c) if FILTER[0] and c.startswith('#') else c

def pts(p): return ' '.join(f'{x:.1f},{y:.1f}' for x, y in p)

def poly(p, fill, extra=''):
    emit(f'<polygon points="{pts(p)}" fill="{col(fill)}"{extra}/>')

def rect(x, y, w, h, fill, extra=''):
    emit(f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" fill="{col(fill)}"{extra}/>')

def ell(cx, cy, rx, ry, fill, extra=''):
    emit(f'<ellipse cx="{cx:.1f}" cy="{cy:.1f}" rx="{rx:.1f}" ry="{ry:.1f}" fill="{col(fill)}"{extra}/>')

def circ(cx, cy, r, fill, extra=''): ell(cx, cy, r, r, fill, extra)

def path(d, fill='none', stroke=None, sw=1.0, extra=''):
    s = f' stroke="{col(stroke)}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round"' if stroke else ''
    f = col(fill) if fill != 'none' else 'none'
    emit(f'<path d="{d}" fill="{f}"{s}{extra}/>')

def line(x1, y1, x2, y2, stroke, sw=1.0, extra=''):
    emit(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{col(stroke)}" stroke-width="{sw}" stroke-linecap="round"{extra}/>')

def text(x, y, s, size=12, fill='#ffffff', weight=400, anchor='middle', extra=''):
    s = s.replace('&', '&amp;').replace("'", '&#39;')
    emit(f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}"{extra}>{s}</text>')

def shadow(x, y, rx, ry=None, op=0.22):
    emit(f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{rx:.1f}" ry="{(ry or rx * 0.42):.1f}" fill="#000000" opacity="{op}"/>')

def box(cx, cy, w, h, cols, depth=None):
    """A block whose top is centred on (cx, cy): half-width w, front face h tall."""
    top, front, edge = cols
    dd = depth if depth is not None else w * K
    rect(cx - w, cy + dd, 2 * w, h, front)
    if h > 2: rect(cx - w, cy + dd + h - 1.2, 2 * w, 1.2, edge)
    rect(cx - w, cy - dd, 2 * w, 2 * dd, top)

def roof(cx, cy, w, ht, front, side, depth=None):
    """A pyramid on a block top centred on (cx, cy)."""
    dd = depth if depth is not None else w * K
    poly([(cx - w, cy - dd), (cx - w, cy + dd), (cx, cy - ht)], side)
    poly([(cx + w, cy - dd), (cx + w, cy + dd), (cx, cy - ht)], shade(side, -0.12))
    poly([(cx - w, cy + dd), (cx + w, cy + dd), (cx, cy - ht)], front)

def cylinder(cx, base, r, h, top, side):
    """A round tower standing on (cx, base)."""
    ry = r * K
    ell(cx, base, r, ry, shade(side, -0.15))
    rect(cx - r, base - h, 2 * r, h, side)
    rect(cx + r * 0.35, base - h, r * 0.65, h, shade(side, -0.12))
    rect(cx - r, base - h, r * 0.3, h, shade(side, 0.12))
    ell(cx, base - h, r, ry, top)

def cone(cx, base, r, h, c):
    ry = r * K
    path(f'M{cx - r:.1f} {base:.1f} L{cx:.1f} {base - h:.1f} L{cx + r:.1f} {base:.1f} A{r:.1f} {ry:.1f} 0 0 1 {cx - r:.1f} {base:.1f} Z', c)
    path(f'M{cx:.1f} {base - h:.1f} L{cx + r:.1f} {base:.1f} A{r:.1f} {ry:.1f} 0 0 1 {cx + r * 0.2:.1f} {base + ry * 0.98:.1f} Z', shade(c, -0.15))

def dome(cx, base, r, h, c, shine=True):
    ry = r * K
    path(f'M{cx - r:.1f} {base:.1f} A{r:.1f} {h:.1f} 0 0 1 {cx + r:.1f} {base:.1f} A{r:.1f} {ry:.1f} 0 0 1 {cx - r:.1f} {base:.1f} Z', c)
    path(f'M{cx + r * 0.25:.1f} {base - h * 0.97:.1f} A{r:.1f} {h:.1f} 0 0 1 {cx + r:.1f} {base:.1f} A{r:.1f} {ry:.1f} 0 0 1 {cx + r * 0.3:.1f} {base + ry * 0.95:.1f} Z', shade(c, -0.13))
    if shine: ell(cx - r * 0.38, base - h * 0.6, r * 0.2, h * 0.15, '#ffffff', ' opacity="0.4"')

def glow(x, y, r, c, op=0.28):
    ell(x, y, r, r, c, f' opacity="{op}"')
    ell(x, y, r * 0.45, r * 0.45, c, f' opacity="{min(1, op * 2):.2f}"')
    ell(x, y, r * 0.18, r * 0.18, '#ffffff', ' opacity="0.9"')

def leaf(tx, ty, a, L, w, c, droop=0.3):
    """One leaf from (tx, ty) at angle a (degrees on screen), length L, half-width w."""
    ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
    ex, ey = tx + ca * L, ty + sa * L * 0.65 + L * droop
    mx, my = (tx + ex) / 2, (ty + ey) / 2 - L * 0.15
    nx, ny = -sa * w, ca * w
    path(f'M{tx:.1f} {ty:.1f} Q{mx + nx:.1f} {my + ny:.1f} {ex:.1f} {ey:.1f} Q{mx - nx:.1f} {my - ny:.1f} {tx:.1f} {ty:.1f} Z', c)

OBJ = {}
def sprite(name):
    def reg(fn):
        OBJ[name] = fn; return fn
    return reg

def rng(x, y, salt=0): return random.Random(int(x * 131 + y * 977 + salt))

def svg_open(w, h):
    emit(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" '
         'font-family="Inter, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif">')
