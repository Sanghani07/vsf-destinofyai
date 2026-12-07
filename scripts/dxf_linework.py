"""
DXF floor drawing -> detailed vector floor map (walls, windows, doors, stairs,
columns, furniture and the drawing's own text) for the patient app.

    python scripts/dxf_linework.py drawing.dxf out.json \
        --frame 437041 -56135 442829 -47878 --image 1383 1832 \
        --ref-px 33 42 --ref-dxf 437041 -47793 --units-per-px 4.901 4.902 \
        [--outline-from rooms.json]

Arguments are the same as scripts/vectorize_dxf.py (see there). Nothing is
guessed: every line is taken from the drawing as drawn, grouped by layer.

Output (version 2): coordinates are integers 0..10000 = fractions of the plan
image width (x) and height (y), i.e. the same system as QR codes and routes.
  { version: 2, aspect, outline, layers: { walls, windows, doors, stairs,
    columns, furniture: "M x y L x y …" }, texts: [{ t, x, y, h, r, dim }] }
Load it with: node server/scripts/importVectorMap.js <floorId> <json>
"""
import argparse, json, math, re
from ezdxf import recover, bbox

cli = argparse.ArgumentParser(description='DXF -> detailed vector floor map JSON')
cli.add_argument('dxf'); cli.add_argument('out')
cli.add_argument('--frame', nargs=4, type=float, required=True)
cli.add_argument('--image', nargs=2, type=int, required=True)
cli.add_argument('--ref-px', nargs=2, type=float, required=True)
cli.add_argument('--ref-dxf', nargs=2, type=float, required=True)
cli.add_argument('--units-per-px', nargs=2, type=float, required=True)
cli.add_argument('--outline-from', help='JSON from vectorize_dxf.py whose building outline to reuse')
A = cli.parse_args()

FX0, FY0, FX1, FY1 = A.frame
IMG_W, IMG_H = A.image
(RPX, RPY), (RX, RY), (UPX, UPY) = A.ref_px, A.ref_dxf, A.units_per_px
Q = 10000  # output grid

def u(X, Y):
    """Drawing units -> integer plan units (0..Q of image width / height)."""
    fx = (RPX + (X - RX) / UPX) / IMG_W
    fy = (RPY + (RY - Y) / UPY) / IMG_H
    return int(round(fx * Q)), int(round(fy * Q))

def inside(X, Y): return FX0 <= X <= FX1 and FY0 <= Y <= FY1

# Drawing layer -> map layer.
LAYERS = {
    'wall': 'walls', 'partition': 'walls', '0': 'walls',
    'DOOR WINDOW': 'windows', '02 DOOR_WINDOW': 'windows', '02_DOOR_WINDOW': 'windows', 'window': 'windows',
    '03Doors': 'doors',
    'STAIR': 'stairs',
    'COLUMN': 'columns',
    'FURNITURE': 'furniture', 'ch': 'furniture',
}
TEXT_LAYERS = {'text', '04TEXT', '05TEXT', '0', 'fur.text', 'STAIR'}

segs = {k: set() for k in set(LAYERS.values())}

def add(layer, a, b):
    if not (inside(*a) or inside(*b)): return
    p, q = u(*a), u(*b)
    if p == q: return
    segs[layer].add((p, q) if p <= q else (q, p))

def arc_points(cx, cy, r, s, e):
    if e < s: e += 2 * math.pi
    n = max(3, min(48, int((e - s) * r / 3)))
    return [(cx + r * math.cos(s + (e - s) * i / n), cy + r * math.sin(s + (e - s) * i / n)) for i in range(n + 1)]

def draw(e, layer):
    t = e.dxftype()
    if t == 'LINE':
        add(layer, (e.dxf.start.x, e.dxf.start.y), (e.dxf.end.x, e.dxf.end.y))
    elif t in ('LWPOLYLINE', 'POLYLINE'):
        try:
            pts = [(p[0], p[1]) for p in (e.get_points('xy') if t == 'LWPOLYLINE' else e.points())]
        except Exception:
            return
        if e.closed and pts: pts.append(pts[0])
        for a, b in zip(pts, pts[1:]): add(layer, a, b)
    elif t == 'ARC':
        c = e.dxf.center
        pts = arc_points(c.x, c.y, e.dxf.radius, math.radians(e.dxf.start_angle), math.radians(e.dxf.end_angle))
        # A door leaf's swing arc is a door even when drawn on a window layer.
        lay = 'doors' if layer == 'windows' else layer
        for a, b in zip(pts, pts[1:]): add(lay, a, b)
    elif t == 'CIRCLE':
        c = e.dxf.center
        pts = arc_points(c.x, c.y, e.dxf.radius, 0, 2 * math.pi)
        for a, b in zip(pts, pts[1:]): add(layer, a, b)

doc, _ = recover.readfile(A.dxf)
msp = doc.modelspace()
for e in msp:
    layer = LAYERS.get(e.dxf.layer)
    if not layer: continue
    if e.dxftype() == 'INSERT':
        try:
            for v in e.virtual_entities(): draw(v, layer)
        except Exception:
            pass
    else:
        draw(e, layer)

def to_path(ss):
    """Chain segments that share endpoints into polylines -> compact SVG path."""
    ss = sorted(ss)
    out, last = [], None
    for p, q in ss:
        if last == p:
            out.append(f'L{q[0]} {q[1]}')
        else:
            out.append(f'M{p[0]} {p[1]}L{q[0]} {q[1]}')
        last = q
    return ''.join(out)

layers = {k: to_path(v) for k, v in segs.items()}

# Text exactly as in the drawing. Sizes like 8'-3"X20'-1" are marked dim.
DIM = re.compile(r"^[\d'\"\-\sXx½¼¾./]+$")
AREA = re.compile(r"^([\d.]+\s*(smt|sqm|sq\.?\s*m|sft|sq\.?\s*ft)|lvl\.?.*)$", re.I)
texts = []
for e in msp.query('TEXT MTEXT'):
    if e.dxf.layer not in TEXT_LAYERS: continue
    t = (e.plain_text() if e.dxftype() == 'MTEXT' else e.dxf.text).strip()
    t = re.sub(r'\s+', ' ', t)
    # "NON TECH. STAFF 8'6"X13'3"" -> "NON TECH. STAFF": names without sizes.
    name_only = re.sub(r"""\s+\d+\s*['’]\s*-?\s*\d*.*$""", '', t).strip()
    if name_only and not DIM.match(name_only) and len(name_only) >= 2:
        t = name_only
    if not t or re.fullmatch(r'(DN|UP|\d{1,2})', t, re.I): continue
    try:
        bb = bbox.extents([e])
    except Exception:
        continue
    if not bb.has_data: continue
    cx, cy = (bb.extmin.x + bb.extmax.x) / 2, (bb.extmin.y + bb.extmax.y) / 2
    if not inside(cx, cy): continue
    h = e.dxf.char_height if e.dxftype() == 'MTEXT' else e.dxf.height
    x, y = u(cx, cy)
    texts.append({
        't': t[:60], 'x': x, 'y': y,
        'h': round(h / UPX / IMG_W * Q, 1),       # text height, in x plan units
        'r': round(e.dxf.get('rotation', 0) or 0, 1),
        # Sizes, areas ("4.67 smt") and levels: detail shown when zoomed in.
        'dim': bool(DIM.match(t) or AREA.match(t)),
        # Short codes (OTS, SHE, HE, WC): also only when zoomed in.
        'minor': bool(re.fullmatch(r'[A-Z .]{1,5}', t.upper())) and len(t.replace(' ', '')) <= 4,
    })

outline = []
if A.outline_from:
    src = json.load(open(A.outline_from))
    outline = [[[int(round(x * Q)), int(round(y * Q))] for x, y in poly] for poly in src.get('outline', [])]

# Keep only what's on the building: drops the sheet title block and title
# text, which sit on the same layers as walls and room names.
if outline:
    xs = [p[0] for poly in outline for p in poly]; ys = [p[1] for poly in outline for p in poly]
    M = 60  # small margin, plan units
    bx0, bx1, by0, by1 = min(xs) - M, max(xs) + M, min(ys) - M, max(ys) + M
    on = lambda p: bx0 <= p[0] <= bx1 and by0 <= p[1] <= by1
    for k in segs:
        segs[k] = {s for s in segs[k] if on(s[0]) and on(s[1])}
    layers = {k: to_path(v) for k, v in segs.items()}
    texts = [t for t in texts if on((t['x'], t['y']))]

# Names written over several lines ("NURSES" / "DUTY ROOM") become one label.
def group_lines(items):
    groups = []
    for t in sorted(items, key=lambda t: (t['y'], t['x'])):
        g = next((g for g in groups
                  if g['r'] == t['r'] and abs(g['x'] - t['x']) < max(40, 4 * t['h'])
                  and 0 < t['y'] - g['yLast'] < 2.6 * max(t['h'], 1)), None)
        if g:
            g['t'] += '\n' + t['t']; g['yLast'] = t['y']; g['n'] += 1
            g['y'] = (g['y'] * (g['n'] - 1) + t['y']) / g['n']
        else:
            groups.append({**t, 'yLast': t['y'], 'n': 1})
    for g in groups:
        g['y'] = int(round(g['y'])); g.pop('yLast'); g.pop('n')
    return groups

texts = group_lines([t for t in texts if not t['dim'] and not t['minor']]) + [t for t in texts if t['dim'] or t['minor']]

res = {'version': 2, 'source': 'dxf-lines', 'units': 'plan-1e4', 'aspect': round(IMG_H / IMG_W, 5),
       'outline': outline, 'layers': layers, 'texts': texts}
with open(A.out, 'w') as f:
    json.dump(res, f, separators=(',', ':'))
import os
print('segments:', {k: len(v) for k, v in segs.items()})
print('texts:', len(texts), '(names:', sum(1 for t in texts if not t['dim']), ', sizes:', sum(1 for t in texts if t['dim']), ')')
print('KB:', os.path.getsize(A.out) // 1024)
