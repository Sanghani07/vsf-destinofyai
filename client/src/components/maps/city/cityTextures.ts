import * as THREE from 'three';

// Procedural, game-style textures drawn on canvases (no image downloads).
// Textures tile in world metres: set `repeat` to 1 / (metres per tile).

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function noise(g: CanvasRenderingContext2D, w: number, h: number, base: string, spread: number, n = 2500) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < n; i++) {
    const v = (Math.random() - 0.5) * spread;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}

/** One 3 m × 3.5 m wall bay: plaster + a window (some lit). */
export function windowTexture(wall: string, glass: string, seed: number) {
  const t = canvas(128, 150, (g) => {
    noise(g, 128, 150, wall, 0.08, 600);
    // floor slab line
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(0, 140, 128, 10);
    // window with frame, sill and glass reflection
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(26, 38, 76, 72);
    const grad = g.createLinearGradient(30, 42, 98, 106);
    grad.addColorStop(0, '#dbeafe');
    grad.addColorStop(0.45, glass);
    grad.addColorStop(1, '#1e3a5f');
    g.fillStyle = (seed % 5 === 0) ? '#fde68a' : grad; // the odd lit window
    g.fillRect(30, 42, 68, 64);
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillRect(63, 42, 3, 64); // mullion
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(24, 108, 80, 5); // sill
  });
  t.repeat.set(1 / 3, 1 / 3.5);
  return t;
}

export function roofTexture() {
  const t = canvas(128, 128, (g) => noise(g, 128, 128, '#b8b4ad', 0.12, 1800));
  t.repeat.set(1 / 8, 1 / 8);
  return t;
}

export function grassTexture(base = '#5e9e3a') {
  const t = canvas(256, 256, (g) => {
    noise(g, 256, 256, base, 0.18, 9000);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(${60 + Math.random() * 40},${110 + Math.random() * 50},40,0.25)`;
      g.beginPath();
      g.arc(Math.random() * 256, Math.random() * 256, 8 + Math.random() * 20, 0, Math.PI * 2);
      g.fill();
    }
  });
  t.repeat.set(1 / 24, 1 / 24);
  return t;
}

/** Road surface; v runs along the road in metres / 8, u across (0..1). */
export function roadTexture(centreLine: boolean) {
  return canvas(64, 128, (g) => {
    noise(g, 64, 128, '#3d4046', 0.1, 900);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(2, 0, 2, 128); // edge lines
    g.fillRect(60, 0, 2, 128);
    if (centreLine) {
      g.fillStyle = '#facc15';
      g.fillRect(30, 0, 4, 64); // dashed centre line
    }
  });
}

export function parkingTexture() {
  const t = canvas(128, 128, (g) => {
    noise(g, 128, 128, '#45484e', 0.1, 900);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let x = 0; x < 128; x += 32) g.fillRect(x, 0, 3, 70); // bay lines (2.5 m bays)
  });
  t.repeat.set(1 / 10, 1 / 10);
  return t;
}

export function pitchTexture() {
  const t = canvas(128, 128, (g) => {
    g.fillStyle = '#3f9a3a';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#4fb446';
    g.fillRect(0, 0, 128, 64); // mown stripes
  });
  t.repeat.set(1 / 12, 1 / 12);
  return t;
}

export function pathTexture() {
  const t = canvas(64, 64, (g) => noise(g, 64, 64, '#cdb892', 0.15, 500));
  t.repeat.set(1 / 4, 1 / 4);
  return t;
}
