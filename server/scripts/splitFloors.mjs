/**
 * splitFloors.mjs
 * Renders the Parul Seva Ashram floor plan PDF, auto-detects the vertical
 * gap between the two side-by-side plans, and saves each as a separate PNG.
 *
 * Usage:  node server/scripts/splitFloors.mjs
 * Output: server/scripts/second_floor.png
 *         server/scripts/third_floor.png
 */

import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PDF_PATH  = join(__dirname, 'Parul Sevaashram new & old Building (6) (1).pdf');
const SCALE     = 2; // 2× = good quality without huge file size

// ── 1. Render the full page ──────────────────────────────────────────────────
const data    = new Uint8Array(readFileSync(PDF_PATH));
const pdfDoc  = await pdfjsLib.getDocument({ data, useSystemFonts: true }).promise;
const page    = await pdfDoc.getPage(1);
const vp      = page.getViewport({ scale: SCALE });
const W       = Math.round(vp.width);
const H       = Math.round(vp.height);

const canvas = createCanvas(W, H);
const ctx    = canvas.getContext('2d');

// White background so transparency reads as white
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, W, H);

await page.render({ canvasContext: ctx, viewport: vp }).promise;
console.log(`Rendered full page: ${W} × ${H} px`);

// ── 2. Auto-detect the white column gap between the two plans ────────────────
// Read pixel data and scan vertical columns in the middle 30% of the image
// to find the widest run of near-white columns.

const imgData = ctx.getImageData(0, 0, W, H);
const pixels  = imgData.data; // RGBA

const LEFT_BOUND  = Math.floor(W * 0.25);
const RIGHT_BOUND = Math.ceil(W  * 0.45);
const WHITE_THRESH = 240; // pixel value ≥ this counts as white

/** Returns true if every non-alpha pixel in column x is near-white */
function isWhiteColumn(x) {
  for (let y = 0; y < H; y++) {
    const i = (y * W + x) * 4;
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
    if (r < WHITE_THRESH || g < WHITE_THRESH || b < WHITE_THRESH) return false;
  }
  return true;
}

// Collect white-column runs in the search band
let bestRunStart = -1, bestRunLen = 0;
let runStart = -1, runLen = 0;

for (let x = LEFT_BOUND; x <= RIGHT_BOUND; x++) {
  if (isWhiteColumn(x)) {
    if (runStart === -1) runStart = x;
    runLen++;
  } else {
    if (runLen > bestRunLen) { bestRunLen = runLen; bestRunStart = runStart; }
    runStart = -1; runLen = 0;
  }
}
if (runLen > bestRunLen) { bestRunLen = runLen; bestRunStart = runStart; }

let splitX;
if (bestRunStart !== -1 && bestRunLen > 5) {
  splitX = bestRunStart + Math.floor(bestRunLen / 2);
  console.log(`Auto-detected gap: columns ${bestRunStart}–${bestRunStart + bestRunLen - 1} (${bestRunLen}px wide), splitting at x=${splitX}`);
} else {
  splitX = Math.floor(W / 2);
  console.log(`No clear gap found — using midpoint x=${splitX}`);
}

// ── 3. Trim whitespace helper ────────────────────────────────────────────────
function trimWhitespace(srcCanvas, sx, sy, sw, sh) {
  const tmp = createCanvas(sw, sh);
  const tCtx = tmp.getContext('2d');
  tCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  const d = tCtx.getImageData(0, 0, sw, sh).data;

  function rowWhite(y) {
    for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * 4;
      if (d[i] < WHITE_THRESH || d[i+1] < WHITE_THRESH || d[i+2] < WHITE_THRESH) return false;
    }
    return true;
  }
  function colWhite(x, h) {
    for (let y = 0; y < h; y++) {
      const i = (y * sw + x) * 4;
      if (d[i] < WHITE_THRESH || d[i+1] < WHITE_THRESH || d[i+2] < WHITE_THRESH) return false;
    }
    return true;
  }

  const MARGIN = 20; // px padding to keep around the plan
  let top = 0, bottom = sh - 1, left = 0, right = sw - 1;
  while (top    < sh && rowWhite(top))    top++;
  while (bottom > top && rowWhite(bottom)) bottom--;
  while (left   < sw && colWhite(left, sh))  left++;
  while (right  > left && colWhite(right, sh)) right--;

  top    = Math.max(0,    top    - MARGIN);
  bottom = Math.min(sh-1, bottom + MARGIN);
  left   = Math.max(0,    left   - MARGIN);
  right  = Math.min(sw-1, right  + MARGIN);

  const cw = right - left + 1;
  const ch = bottom - top + 1;
  const out = createCanvas(cw, ch);
  const oCtx = out.getContext('2d');
  oCtx.fillStyle = '#ffffff';
  oCtx.fillRect(0, 0, cw, ch);
  oCtx.drawImage(tmp, left, top, cw, ch, 0, 0, cw, ch);
  return out;
}

// ── 4. Save raw halves for debugging, then trim ──────────────────────────────
// Save raw right half to verify the split point is correct before trimming.
const rawRight = createCanvas(W - splitX, H);
rawRight.getContext('2d').drawImage(canvas, splitX, 0, W - splitX, H, 0, 0, W - splitX, H);
writeFileSync(join(__dirname, 'debug_right.png'), rawRight.toBuffer('image/png'));

const secondCanvas = trimWhitespace(canvas, 0,      0, splitX,     H);
const thirdCanvas  = trimWhitespace(canvas, splitX, 0, W - splitX, H);

const secondOut = join(__dirname, 'second_floor.png');
const thirdOut  = join(__dirname, 'third_floor.png');

writeFileSync(secondOut, secondCanvas.toBuffer('image/png'));
writeFileSync(thirdOut,  thirdCanvas.toBuffer('image/png'));

console.log(`\n✓ second_floor.png  — ${secondCanvas.width} × ${secondCanvas.height} px`);
console.log(`✓ third_floor.png   — ${thirdCanvas.width}  × ${thirdCanvas.height}  px`);
console.log('\nUpload each PNG via Admin → Venue → Floor Plans tab.');
