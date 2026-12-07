// "Fix gaps": repairs a floor's walking network so every place can reach
// every other place. Two things break routes ("There's no path to that
// destination") even though the map looks connected:
//
//   1. Doubled points — a place or path point dropped exactly on top of
//      another one without being joined to it. They are merged: path
//      points fold into the place, two named places get linked.
//   2. Pieces that nearly touch — a corridor that ends next to another
//      corridor instead of on it. Each separate piece is joined to the
//      main network at its closest point, if that gap is small.
//
// Nothing is moved; gaps wider than `maxGapM` are only reported.

import { Types } from 'mongoose';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { NavigationEdge } from '../../models/NavigationEdge.js';
import { QrCode } from '../../models/QrCode.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { HttpError } from '../../utils/httpError.js';
import { invalidateInstructionCache } from '../navigation/cacheInvalidation.js';

const MERGE_M = 1.5; // points closer than this are "the same spot"

export async function repairFloorGraph(tenantId, floorId, { maxGapM = 25, actorId } = {}) {
  if (!Types.ObjectId.isValid(floorId)) throw HttpError.badRequest('Invalid floor');
  const floor = await Floor.findOne({ _id: floorId, tenantId }).lean();
  if (!floor) throw HttpError.notFound('Floor not found');
  const plan = await FloorPlan.findOne({ tenantId, floorId: floor._id, isCurrent: true }).lean();
  const W = plan?.widthMeters > 0 ? plan.widthMeters : 100;
  const H = plan?.heightMeters > 0 ? plan.heightMeters : 100;

  const locs = await Location.find({ tenantId, floorId: floor._id }).lean();
  const byId = new Map(locs.map((l) => [String(l._id), { ...l, id: String(l._id) }]));
  let edges = (await NavigationEdge.find({ tenantId, venueId: floor.venueId }).lean())
    .map((e) => ({ ...e, id: String(e._id), a: String(e.fromLocationId), b: String(e.toLocationId) }))
    .filter((e) => byId.has(e.a) && byId.has(e.b));

  const m = (l) => ({ x: l.x * W, y: l.y * H });
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const metres = (a, b) => Math.round(dist(m(a), m(b)) * 10) / 10;
  const named = (l) => l.type !== 'Junction';
  const report = { mergedPoints: 0, linkedPlaces: 0, joins: [], stillSeparate: [] };
  const edgeBase = { tenantId, venueId: floor.venueId, type: 'walk', accessible: true, bidirectional: true };

  const addEdge = async (a, b) => {
    const doc = await NavigationEdge.create({ ...edgeBase, fromLocationId: a, toLocationId: b, distanceM: metres(byId.get(a), byId.get(b)) });
    edges.push({ id: String(doc._id), a, b });
  };
  const dropEdge = async (e) => {
    await NavigationEdge.softDeleteById(e.id, actorId);
    edges = edges.filter((x) => x.id !== e.id);
  };
  const connected = (a, b) => edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));

  // ---- 1. Merge doubled points -------------------------------------------
  const list = [...byId.values()];
  const parent = new Map(list.map((l) => [l.id, l.id]));
  const find = (x) => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)));
  for (let i = 0; i < list.length; i += 1) {
    for (let j = i + 1; j < list.length; j += 1) {
      if (dist(m(list[i]), m(list[j])) < MERGE_M) parent.set(find(list[i].id), find(list[j].id));
    }
  }
  const clusters = new Map();
  for (const l of list) {
    const r = find(l.id);
    if (!clusters.has(r)) clusters.set(r, []);
    clusters.get(r).push(l);
  }
  for (const group of clusters.values()) {
    if (group.length < 2) continue;
    const keep = group.find(named) ?? group[0];
    for (const other of group) {
      if (other.id === keep.id) continue;
      if (named(other)) {
        // Two different places on one spot: keep both, link them.
        if (!connected(keep.id, other.id)) {
          await addEdge(keep.id, other.id);
          report.linkedPlaces += 1;
        }
        continue;
      }
      // A path point under the place: fold it in (its paths now start at the place).
      for (const e of edges.filter((x) => x.a === other.id || x.b === other.id)) {
        const a = e.a === other.id ? keep.id : e.a;
        const b = e.b === other.id ? keep.id : e.b;
        await dropEdge(e);
        if (a !== b && !connected(a, b)) await addEdge(a, b);
      }
      await QrCode.updateMany({ tenantId, locationId: other._id }, { $set: { locationId: keep._id } });
      await DestinationMapping.updateMany({ tenantId, locationId: other._id }, { $set: { locationId: keep._id } });
      await Location.softDeleteById(other._id, actorId);
      byId.delete(other.id);
      report.mergedPoints += 1;
    }
  }

  // ---- 2. Join pieces that nearly touch ----------------------------------
  const components = () => {
    const adj = new Map([...byId.keys()].map((k) => [k, []]));
    for (const e of edges) {
      adj.get(e.a)?.push(e.b);
      adj.get(e.b)?.push(e.a);
    }
    const comp = new Map();
    const out = [];
    for (const k of byId.keys()) {
      if (comp.has(k)) continue;
      const ids = [];
      const stack = [k];
      while (stack.length) {
        const x = stack.pop();
        if (comp.has(x)) continue;
        comp.set(x, out.length);
        ids.push(x);
        for (const y of adj.get(x) ?? []) if (!comp.has(y)) stack.push(y);
      }
      out.push(ids);
    }
    return out;
  };
  const score = (ids) => ids.filter((id) => named(byId.get(id))).length * 1000 + ids.length;

  // Closest way to attach piece `from` to piece `to`: to one of its points,
  // or onto one of its path segments (split there).
  const closestLink = (from, to) => {
    const toSet = new Set(to);
    let best = null;
    for (const fid of from) {
      const p = m(byId.get(fid));
      for (const tid of to) {
        const d = dist(p, m(byId.get(tid)));
        if (!best || d < best.d) best = { d, fid, tid };
      }
      for (const e of edges) {
        if (!toSet.has(e.a) || !toSet.has(e.b)) continue;
        const A = m(byId.get(e.a)), B = m(byId.get(e.b));
        const dx = B.x - A.x, dy = B.y - A.y;
        const len2 = dx * dx + dy * dy;
        if (len2 === 0) continue;
        const t = ((p.x - A.x) * dx + (p.y - A.y) * dy) / len2;
        if (t <= 0 || t >= 1) continue;
        const q = { x: A.x + t * dx, y: A.y + t * dy };
        const d = dist(p, q);
        if (!best || d < best.d - 0.01) best = { d, fid, edge: e, q };
      }
    }
    return best;
  };

  for (let guard = 0; guard < 200; guard += 1) {
    const comps = components().sort((a, b) => score(b) - score(a));
    if (comps.length < 2) break;
    const main = comps[0];
    let pick = null;
    for (const c of comps.slice(1)) {
      // try attaching c → main and main → c, keep the shorter
      const l1 = closestLink(c, main);
      const l2 = closestLink(main, c);
      const l = !l2 || (l1 && l1.d <= l2.d) ? l1 : l2;
      if (l && l.d <= maxGapM && (!pick || l.d < pick.link.d)) pick = { comp: c, link: l };
    }
    if (!pick) {
      for (const c of comps.slice(1)) {
        const places = c.map((id) => byId.get(id)).filter(named).map((l) => l.name);
        if (!places.length) continue;
        const l = closestLink(c, main);
        report.stillSeparate.push({ places, gapM: l ? Math.round(l.d) : null });
      }
      break;
    }
    const { link } = pick;
    let targetId = link.tid;
    if (link.edge) {
      // Split the corridor where the gap meets it.
      const { edge, q } = link;
      const A = byId.get(edge.a), B = byId.get(edge.b);
      if (dist(q, m(A)) < MERGE_M) targetId = A.id;
      else if (dist(q, m(B)) < MERGE_M) targetId = B.id;
      else {
        const j = await Location.create({
          tenantId, venueId: floor.venueId, floorId: floor._id, floorPlanId: plan?._id ?? null,
          name: 'Junction', type: 'Junction', x: q.x / W, y: q.y / H, status: 'approved',
        });
        targetId = String(j._id);
        byId.set(targetId, { ...j.toObject(), id: targetId });
        await dropEdge(edge);
        await addEdge(edge.a, targetId);
        await addEdge(targetId, edge.b);
      }
    }
    await addEdge(link.fid, targetId);
    const f = byId.get(link.fid), t = byId.get(targetId);
    report.joins.push({ from: named(f) ? f.name : 'a path point', to: named(t) ? t.name : 'a path', gapM: Math.round(link.d * 10) / 10 });
  }

  // ---- 3. Close dead ends that stop just short of another path ----------
  // (a corridor drawn up to a road but not onto it — routes then detour).
  const DEAD_END_M = 10;
  for (const end of [...byId.values()]) {
    if (named(end)) continue;
    const touching = edges.filter((e) => e.a === end.id || e.b === end.id);
    if (touching.length !== 1) continue;
    const neighbour = touching[0].a === end.id ? touching[0].b : touching[0].a;
    const others = [...byId.keys()].filter((k) => k !== end.id && k !== neighbour);
    const link = closestLink([end.id], others);
    if (!link || link.d > DEAD_END_M) continue;
    if (link.edge && (link.edge.a === neighbour || link.edge.b === neighbour)) continue; // its own corridor
    let targetId = link.tid;
    if (link.edge) {
      const { edge, q } = link;
      const A = byId.get(edge.a), B = byId.get(edge.b);
      if (dist(q, m(A)) < MERGE_M) targetId = A.id;
      else if (dist(q, m(B)) < MERGE_M) targetId = B.id;
      else {
        const j = await Location.create({
          tenantId, venueId: floor.venueId, floorId: floor._id, floorPlanId: plan?._id ?? null,
          name: 'Junction', type: 'Junction', x: q.x / W, y: q.y / H, status: 'approved',
        });
        targetId = String(j._id);
        byId.set(targetId, { ...j.toObject(), id: targetId });
        await dropEdge(edge);
        await addEdge(edge.a, targetId);
        await addEdge(targetId, edge.b);
      }
    }
    if (connected(end.id, targetId)) continue;
    await addEdge(end.id, targetId);
    report.joins.push({ from: 'a path end', to: named(byId.get(targetId)) ? byId.get(targetId).name : 'a path', gapM: Math.round(link.d * 10) / 10 });
  }

  if (report.mergedPoints || report.linkedPlaces || report.joins.length) {
    invalidateInstructionCache(String(tenantId), String(floor.venueId));
  }
  report.pieces = components().filter((c) => c.some((id) => named(byId.get(id)))).length;
  return report;
}
