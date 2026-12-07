import * as THREE from 'three';
import type { CampusFeature } from '@destinofy/shared';
import { CAMPUS_KINDS, campusColor } from '@/lib/campus';
import { toLocalMetres } from '@/lib/geo';

// three.js scene for the 3D Google map: campus features (buildings, temple,
// playground…) as 3D blocks, depth-tested against Google's own buildings.
// The floor plan, route and markers are not here — they're an HTML layer
// above the map (planProjection.ts) so Google's roofs can never cover them.
//
// Units are metres around an anchor lat/lng, matching Google's
// WebGLOverlayView transformer: x = east, y = north, z = up.

export class CampusScene {
  readonly scene = new THREE.Scene();
  private dynamic = new THREE.Group();

  constructor(private anchor: { lat: number; lng: number }) {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(0.5, -0.8, 1.2); // from the south-east, high
    this.scene.add(sun);
    this.scene.add(this.dynamic);
  }

  /** Rebuilds the campus blocks. Cheap at campus scale. */
  update(campus: CampusFeature[], selectedId?: string | null) {
    disposeChildren(this.dynamic);
    for (const f of campus) this.dynamic.add(this.feature(f, f.id === selectedId));
  }

  dispose() {
    disposeChildren(this.dynamic);
  }

  private feature(f: CampusFeature, selected: boolean) {
    const k = CAMPUS_KINDS[f.kind] ?? CAMPUS_KINDS.other;
    const g = new THREE.Group();
    const m = toLocalMetres(this.anchor, f.lat, f.lng);
    g.position.set(m.east, m.north, 0);
    // A real outline (OpenStreetMap) is absolute, so no rotation; otherwise
    // the rectangle turns by rotationDeg, clockwise from north.
    const shape = f.outline && f.outline.length >= 3 ? outlineShape(f, this.anchor, m) : null;
    if (!shape) g.rotation.z = -(f.rotationDeg * Math.PI) / 180;
    // Footprint as a slab: the real outline, or the width × depth box.
    const slab = (z0: number, hh: number, material: THREE.Material, scale = 1) =>
      shape ? extrude(shape, z0, hh, material) : box(w * scale, d * scale, hh, z0, material);
    const w = f.widthM;
    const d = f.depthM;
    const h = Math.max(f.heightM, 0.2);
    const mat = (color: string) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.85,
        ...(selected ? { emissive: new THREE.Color('#14b8a6'), emissiveIntensity: 0.45 } : {}),
      });

    if (f.kind === 'temple') {
      // Plinth + sanctum + pointed shikhara + kalash.
      const plinthH = Math.min(1.2, h * 0.1);
      const bodyH = h * 0.4;
      const spireH = h - plinthH - bodyH;
      g.add(slab(0, plinthH, mat('#e7e5e4'), 1.15));
      g.add(slab(plinthH, bodyH, mat(k.color)));
      const spire = new THREE.Mesh(new THREE.ConeGeometry(Math.min(w, d) * 0.55, spireH, 4), mat(k.roof));
      spire.rotation.set(Math.PI / 2, Math.PI / 4, 0);
      spire.position.z = plinthH + bodyH + spireH / 2;
      g.add(spire);
      const r = Math.max(0.5, w * 0.05);
      const kalash = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), mat('#facc15'));
      kalash.position.z = h + r;
      g.add(kalash);
    } else if (k.flat) {
      g.add(slab(0, h, mat(k.color)));
      g.add(shape ? shapeOutline(shape, h + 0.05, k.roof) : outline(w, d, h + 0.05, k.roof));
      if (f.kind === 'playground') g.add(swingSet(Math.min(w, d)));
      if (f.kind === 'garden') {
        for (const [x, y] of [[-0.3, -0.25], [0.28, -0.3], [-0.25, 0.3], [0.3, 0.25], [0, 0]] as const) {
          g.add(tree(x * w, y * d, Math.min(w, d) * 0.12));
        }
      }
    } else {
      g.add(slab(0, h, mat(campusColor(f))));
      g.add(slab(h, 0.6, mat(k.roof), 1.02)); // roof slab
      if (f.kind === 'hospital') {
        // Red cross on the roof.
        const s = Math.min(w, d) * 0.35;
        g.add(box(s, s * 0.3, 0.3, h + 0.6, mat('#ef4444')));
        g.add(box(s * 0.3, s, 0.3, h + 0.6, mat('#ef4444')));
      }
    }
    return g;
  }
}

/** Real outline as a THREE.Shape in metres around the feature centre. */
function outlineShape(f: CampusFeature, anchor: { lat: number; lng: number }, centre: { east: number; north: number }) {
  const pts = f.outline!.map(([lng, lat]) => {
    const p = toLocalMetres(anchor, lat, lng);
    return new THREE.Vector2(p.east - centre.east, p.north - centre.north);
  });
  return new THREE.Shape(pts);
}

function extrude(shape: THREE.Shape, z0: number, h: number, material: THREE.Material) {
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false }), material);
  m.position.z = z0;
  return m;
}

function shapeOutline(shape: THREE.Shape, z: number, color: string) {
  const pts = shape.getPoints().map((p) => new THREE.Vector3(p.x, p.y, z));
  pts.push(pts[0]!.clone());
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
}

function box(w: number, d: number, h: number, z0: number, material: THREE.Material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), material);
  m.position.z = z0 + h / 2;
  return m;
}

function outline(w: number, d: number, z: number, color: string) {
  const pts = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2], [-w / 2, -d / 2]].map(
    ([x, y]) => new THREE.Vector3(x, y, z),
  );
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color }));
}

function swingSet(size: number) {
  const g = new THREE.Group();
  const frame = new THREE.MeshStandardMaterial({ color: '#f59e0b' });
  const span = Math.min(8, size * 0.35);
  const hgt = 3;
  for (const x of [-span / 2, span / 2]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, hgt, 8), frame);
    pole.rotation.x = Math.PI / 2;
    pole.position.set(x, 0, hgt / 2);
    g.add(pole);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, span, 8), frame);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0, hgt);
  g.add(bar);
  const slide = new THREE.Mesh(new THREE.BoxGeometry(1.2, span, 0.2), new THREE.MeshStandardMaterial({ color: '#3b82f6' }));
  slide.position.set(span, 0, 1.2);
  slide.rotation.x = 0.5;
  g.add(slide);
  return g;
}

function tree(x: number, y: number, size: number) {
  const g = new THREE.Group();
  const s = Math.max(1.5, size);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.12, s * 0.12, s * 0.8, 6), new THREE.MeshStandardMaterial({ color: '#92400e' }));
  trunk.rotation.x = Math.PI / 2;
  trunk.position.set(x, y, s * 0.4);
  const crown = new THREE.Mesh(new THREE.ConeGeometry(s * 0.5, s * 1.4, 8), new THREE.MeshStandardMaterial({ color: '#166534' }));
  crown.rotation.x = Math.PI / 2;
  crown.position.set(x, y, s * 0.8 + s * 0.7);
  g.add(trunk, crown);
  return g;
}

function disposeChildren(group: THREE.Object3D) {
  for (const child of [...group.children]) {
    child.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((m) => m.dispose());
    });
    group.remove(child);
  }
}
