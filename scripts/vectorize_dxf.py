"""
DXF floor drawing -> clean vector room map for the patient app (Google-style view).

Example (Parul Sevashram, 3rd floor):
    python scripts/vectorize_dxf.py parul.dxf third_floor.vector.json \
        --frame 437041 -56135 442829 -47878 \
        --image 1383 1832 \
        --ref-px 33 42 --ref-dxf 437041 -47793 \
        --units-per-px 4.901 4.902

  --frame         DXF box of the sheet to read: minX minY maxX maxY (drawing units)
  --image         size in pixels of the floor-plan image uploaded in the admin
  --ref-px/--ref-dxf  one point visible in both: its pixel (x, y) in the image and
                  its (X, Y) in the drawing, e.g. a sheet-frame corner
  --units-per-px  drawing units per image pixel, horizontally and vertically

Output coordinates are fractions of the plan image: the same system as QR
codes, locations and routes, so the map lines up with them exactly.

How it works: walls, doors, windows and columns are rasterised; enclosed
spaces are flood-filled; big merged spaces are split where they narrow
(watershed on wall distance) and between differently-named labels; each
space is traced to a polygon, named from its text labels and classified.
Load the result with: node server/scripts/importVectorMap.js <floorId> <json>
Needs: pip install ezdxf opencv-python-headless scipy numpy
"""
import argparse, math, json, re, collections
import numpy as np
import cv2
from scipy import ndimage
from ezdxf import recover

cli = argparse.ArgumentParser(description='DXF floor drawing -> vector room map JSON')
cli.add_argument('dxf')
cli.add_argument('out')
cli.add_argument('--frame', nargs=4, type=float, required=True)
cli.add_argument('--image', nargs=2, type=int, required=True)
cli.add_argument('--ref-px', nargs=2, type=float, required=True)
cli.add_argument('--ref-dxf', nargs=2, type=float, required=True)
cli.add_argument('--units-per-px', nargs=2, type=float, required=True)
A = cli.parse_args()

doc, _ = recover.readfile(A.dxf)
msp = doc.modelspace()

FX0, FY0, FX1, FY1 = A.frame   # sheet box, drawing units (inches here)
RES = 3.0                                               # inches per pixel
W, H = int((FX1 - FX0) / RES) + 1, int((FY1 - FY0) / RES) + 1
BARRIER = {'wall', 'partition', '0', 'COLUMN', 'DOOR WINDOW', '02 DOOR_WINDOW', '02_DOOR_WINDOW', '03Doors', 'window'}
TEXT_LAYERS = {'text', '04TEXT', '0', '05TEXT'}
CLOSE_IN = 22   # seal openings narrower than ~2×this (inches)

def P(x, y): return (int(round((x - FX0) / RES)), int(round((FY1 - y) / RES)))
def inside(x, y): return FX0 <= x <= FX1 and FY0 <= y <= FY1

mask = np.zeros((H, W), np.uint8)
def seg(a, b):
    if inside(*a) or inside(*b):
        cv2.line(mask, P(*a), P(*b), 255, 2)

def draw(e):
    t = e.dxftype()
    if t == 'LINE':
        seg((e.dxf.start.x, e.dxf.start.y), (e.dxf.end.x, e.dxf.end.y))
    elif t == 'LWPOLYLINE':
        pts = [(p[0], p[1]) for p in e.get_points('xy')]
        if e.closed: pts.append(pts[0])
        for a, b in zip(pts, pts[1:]): seg(a, b)
    elif t in ('ARC', 'CIRCLE'):
        c, r = e.dxf.center, e.dxf.radius
        s, en = (math.radians(e.dxf.start_angle), math.radians(e.dxf.end_angle)) if t == 'ARC' else (0, 2 * math.pi)
        if en < s: en += 2 * math.pi
        n = max(4, int((en - s) * r / 4))
        pts = [(c.x + r * math.cos(s + (en - s) * i / n), c.y + r * math.sin(s + (en - s) * i / n)) for i in range(n + 1)]
        for a, b in zip(pts, pts[1:]): seg(a, b)

for e in msp:
    if e.dxf.layer not in BARRIER: continue
    if e.dxftype() == 'INSERT':
        try:
            for v in e.virtual_entities(): draw(v)
        except Exception: pass
    else:
        draw(e)

k = int(CLOSE_IN / RES) * 2 + 1
closed = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
free = closed == 0
lab, n = ndimage.label(free)
sizes = ndimage.sum(np.ones_like(lab), lab, index=np.arange(1, n + 1))

# Exterior = components touching the image border.
border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}

# Split big merged spaces at narrowings: markers = cores wider than SPLIT_IN
# from any wall; watershed on the (inverted) wall distance grows them back.
SPLIT_AREA_SQFT = 1500
SPLIT_IN = 38
dist = ndimage.distance_transform_edt(free) * RES          # inches to nearest wall
next_id = n + 1
for c in range(1, n + 1):
    if c in border or sizes[c - 1] * RES * RES / 144 < SPLIT_AREA_SQFT:
        continue
    region = lab == c  # (only ~5 big regions reach here)
    cores, m = ndimage.label(region & (dist > SPLIT_IN))
    if m < 2:
        continue
    ys, xs = np.nonzero(region)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    sub = region[y0:y1, x0:x1]
    elev = (np.clip(1000 - dist[y0:y1, x0:x1], 0, 1000)).astype(np.uint16)
    markers = np.zeros(sub.shape, np.int32)
    markers[cores[y0:y1, x0:x1] > 0] = cores[y0:y1, x0:x1][cores[y0:y1, x0:x1] > 0] + next_id
    markers[~sub] = -1
    ws = ndimage.watershed_ift(elev, markers)
    part = lab[y0:y1, x0:x1]
    part[sub] = np.where(ws[sub] > 0, ws[sub], c)
    next_id += m + 1
n = int(lab.max())
sizes = ndimage.sum(np.ones_like(lab), lab, index=np.arange(1, n + 1))

# Labels
DIM = re.compile(r"^[\d'\"\-\sXx½¼¾./]+$")
labels = []
for e in msp.query('TEXT MTEXT'):
    if e.dxf.layer not in TEXT_LAYERS: continue
    p = e.dxf.insert
    if not inside(p.x, p.y): continue
    t = (e.plain_text() if e.dxftype() == 'MTEXT' else e.dxf.text).strip().replace('\n', ' ')
    if not t or DIM.match(t): continue
    x, y = P(p.x, p.y)
    labels.append((t, x, y, int(lab[min(y, H - 1), min(x, W - 1)])))


# ── Split regions holding several different room names, seeded at the labels ──
JUNK = re.compile(r"^(DN|UP|Lvl.*|[\d.]+\s*smt|OTS|O T S|\d+|.{0,2})$", re.I)
def good(t): return not JUNK.match(t.strip())
comp_labels = collections.defaultdict(list)
for t, x, y, c in labels:
    if c and c not in border and good(t): comp_labels[c].append((t, x, y))
next_id = int(lab.max()) + 1
lab_slices = ndimage.find_objects(lab)
for c, ls in list(comp_labels.items()):
    names = {t.upper() for t, _, _ in ls if 'PASSAGE' not in t.upper()}
    if len(names) < 2 and not (names and any('PASSAGE' in t.upper() for t, _, _ in ls)):
        continue
    sl = lab_slices[c - 1]
    if sl is None: continue
    y0, y1, x0, x1 = sl[0].start, sl[0].stop, sl[1].start, sl[1].stop
    sub = lab[y0:y1, x0:x1] == c
    elev = np.clip(1000 - dist[y0:y1, x0:x1], 0, 1000).astype(np.uint16)
    markers = np.zeros(sub.shape, np.int32)
    seed_of = {}
    for t, x, y in ls:
        key = 'PASSAGE' if 'PASSAGE' in t.upper() else t.upper()
        if key not in seed_of:
            seed_of[key] = next_id; next_id += 1
        yy, xx = y - y0, x - x0
        if 0 <= yy < sub.shape[0] and 0 <= xx < sub.shape[1]:
            cv2.circle(markers, (xx, yy), 2, seed_of[key], -1)
    markers[~sub] = -1
    ws = ndimage.watershed_ift(elev, markers)
    part = lab[y0:y1, x0:x1]
    part[sub] = np.where(ws[sub] > 0, ws[sub], c)
n = int(lab.max())
sizes = ndimage.sum(np.ones_like(lab), lab, index=np.arange(1, n + 1))
labels = [(t, x, y, int(lab[min(y, H - 1), min(x, W - 1)])) for t, x, y, _ in labels]

by_comp = collections.defaultdict(list)
for t, x, y, c in labels:
    if good(t): by_comp[c].append((t, x, y))

min_px = (15 * 144) / (RES * RES)
rooms = [c for c in range(1, n + 1) if c not in border and sizes[c - 1] >= min_px]

# ── Grid px -> fractions of the plan image ──
IMG_W, IMG_H = A.image
(REF_PX, REF_PY), (REF_X, REF_Y), (UPX, UPY) = A.ref_px, A.ref_dxf, A.units_per_px
def frac(gx, gy):
    X = FX0 + gx * RES
    Y = FY1 - gy * RES
    ix = REF_PX + (X - REF_X) / UPX
    iy = REF_PY + (REF_Y - Y) / UPY
    return [round(ix / IMG_W, 5), round(iy / IMG_H, 5)]

def kind_of(name, area_sqft, elong):
    u = name.upper()
    if re.search(r'TOILET|\bWC\b|BATH|W\.C|URINAL|GENTS|LADIES', u): return 'restroom'
    if re.search(r'\bLIFT|ELEVATOR', u): return 'lift'
    if re.search(r'STAIR', u): return 'stairs'
    if re.search(r'PASSAGE|CORRIDOR|LOBBY|WAITING', u): return 'corridor'
    if re.search(r'SHAFT|DUCT|\bOTS\b|O T S', u): return 'service'
    if not name:
        return 'corridor' if elong > 4 or area_sqft > 1500 else 'space'
    return 'room'

out_rooms = []
slices = ndimage.find_objects(lab)
for c in rooms:
    sl = slices[c - 1]
    if sl is None: continue
    oy, ox = sl[0].start - 1, sl[1].start - 1
    m = np.pad((lab[sl] == c).astype(np.uint8), 1)   # room mask in its own small box
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE, offset=(ox, oy))
    if not cs: continue
    cnt = max(cs, key=cv2.contourArea)
    ap = cv2.approxPolyDP(cnt, 1.5, True)[:, 0, :]
    if len(ap) < 3: continue
    area = sizes[c - 1] * RES * RES / 144
    (_, _), (rw, rh), _ = cv2.minAreaRect(cnt)
    elong = max(rw, rh) / max(1, min(rw, rh))
    ls = sorted(by_comp.get(c, []), key=lambda v: (v[2], v[1]))
    parts, seen = [], set()
    for t, _, _ in ls:
        k = t.upper()
        if k in seen or 'PASSAGE' in k and parts: continue
        seen.add(k); parts.append(t)
    name = ' '.join(parts[:3]).strip()
    name = re.sub(r'\s+', ' ', name)
    kind = kind_of(name, area, elong)
    # Long + large = circulation, whatever label drifted into it.
    solidity = cv2.contourArea(cnt) / max(1.0, cv2.contourArea(cv2.convexHull(cnt)))
    if kind == 'room' and area > 3000 and solidity < 0.5:
        kind, name = 'corridor', ''
    if 'PASSAGE' in name.upper(): name = ''
    # label anchor: deepest point of the room (farthest from walls)
    dm = ndimage.distance_transform_edt(m)
    ly, lx = np.unravel_index(np.argmax(dm), dm.shape)
    ly, lx = ly + oy, lx + ox
    out_rooms.append({
        'name': name, 'kind': kind, 'areaSqft': round(area),
        'poly': [frac(int(x), int(y)) for x, y in ap],
        'labelAt': frac(int(lx), int(ly)),
    })

# Building outline = everything that isn't exterior.
inside_mask = np.isin(lab, list(border), invert=True).astype(np.uint8)
inside_mask[0, :] = inside_mask[-1, :] = inside_mask[:, 0] = inside_mask[:, -1] = 0
ocs, _ = cv2.findContours(inside_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
outlines = [[frac(int(x), int(y)) for x, y in cv2.approxPolyDP(o, 2, True)[:, 0, :]]
            for o in ocs if cv2.contourArea(o) > 5000]

res = {'version': 1, 'source': 'dxf', 'units': 'plan-fraction', 'aspect': round(IMG_H / IMG_W, 5),
       'outline': outlines, 'rooms': out_rooms}
with open(A.out, 'w') as f:
    json.dump(res, f, separators=(',', ':'))
kc = collections.Counter(r['kind'] for r in out_rooms)
print(f"rooms: {len(out_rooms)} | kinds: {dict(kc)} | named: {sum(1 for r in out_rooms if r['name'])} | outlines: {len(outlines)}")
for r in sorted(out_rooms, key=lambda r: -r['areaSqft'])[:10]:
    print(f"  {r['areaSqft']:6d} sqft  {r['kind']:9s} {r['name'][:50]}")
