// Renders the PDF at 3x for label legibility + saves left/right halves.
import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PDF_PATH = join(__dirname, 'Parul Sevaashram new & old Building (6) (1).pdf');

const data = new Uint8Array(readFileSync(PDF_PATH));
const pdfDoc = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;

const SCALE = 3;
const page = await pdfDoc.getPage(1);
const vp = page.getViewport({ scale: SCALE });
const W = Math.round(vp.width);
const H = Math.round(vp.height);

const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
await page.render({ canvasContext: ctx, viewport: vp }).promise;

// Full render
writeFileSync(join(__dirname, 'full_render.png'), canvas.toBuffer('image/png'));
console.log(`Full render: ${W} × ${H} px`);

// Split at horizontal midpoint
const MID = Math.round(W / 2);

// Left half
const leftCanvas = createCanvas(MID, H);
const lCtx = leftCanvas.getContext('2d');
lCtx.drawImage(canvas, 0, 0, MID, H, 0, 0, MID, H);
writeFileSync(join(__dirname, 'floor_left.png'), leftCanvas.toBuffer('image/png'));

// Right half
const rightCanvas = createCanvas(W - MID, H);
const rCtx = rightCanvas.getContext('2d');
rCtx.drawImage(canvas, MID, 0, W - MID, H, 0, 0, W - MID, H);
writeFileSync(join(__dirname, 'floor_right.png'), rightCanvas.toBuffer('image/png'));

console.log(`Left half  → floor_left.png  (${MID} × ${H} px)`);
console.log(`Right half → floor_right.png (${W - MID} × ${H} px)`);
