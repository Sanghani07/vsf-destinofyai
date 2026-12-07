import axios from 'axios';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';

// Disable the worker — we run in Node.js where the main thread does the work.
GlobalWorkerOptions.workerSrc = '';

const MERGE_THRESHOLD = 0.018; // 1.8% of page dimension — merges multi-line room labels
const MIN_FONT_SIZE_RATIO = 0.004; // skip hairline annotation text (dimension numbers etc.)

/**
 * Download a PDF from `pdfUrl`, extract every visible text element from page 1
 * (the main floor-plan page), and return them as normalized [0..1] room hints.
 *
 * The hints are passed to tile-based GPT-4 Vision calls so the AI knows the
 * exact names and positions of rooms even when labels are too small to read
 * at tile resolution.
 *
 * @param {string} pdfUrl  Publicly accessible URL of the PDF file.
 * @returns {Promise<Array<{ text: string, x: number, y: number }>>}
 *   x/y are normalized [0..1], origin top-left.
 */
export async function extractTextHintsFromPdf(pdfUrl) {
  const response = await axios.get(pdfUrl, {
    responseType: 'arraybuffer',
    timeout: 30_000,
  });

  const data = new Uint8Array(response.data);
  const doc = await getDocument({
    data,
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true,
  }).promise;

  // Only page 1 — floor plans are always single-page images when exported from CAD.
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 1 });
  const W = viewport.width;
  const H = viewport.height;

  const textContent = await page.getTextContent();

  const rawItems = [];
  for (const item of textContent.items) {
    const str = item.str?.trim();
    if (!str) continue;

    // transform = [scaleX, skewY, skewX, scaleY, translateX, translateY]
    const [, , , , x, y] = item.transform;

    // PDF y-axis goes bottom→up; our coordinate system is top→down.
    const normX = x / W;
    const normY = 1 - y / H;

    // Skip text that falls outside the page (can happen with embedded annotations).
    if (normX < 0 || normX > 1 || normY < 0 || normY > 1) continue;

    // Skip tiny dimension/annotation text (font height < MIN_FONT_SIZE_RATIO of page height).
    const normFontSize = (item.height ?? 0) / H;
    if (normFontSize < MIN_FONT_SIZE_RATIO) continue;

    rawItems.push({ text: str, x: normX, y: normY, fontSize: normFontSize });
  }

  return mergeNearbyText(rawItems);
}

/**
 * Merge text fragments that are close together (multi-line room labels, split words)
 * into single label entries. Each group is represented by its centroid.
 */
function mergeNearbyText(items) {
  const used = new Array(items.length).fill(false);
  const groups = [];

  for (let i = 0; i < items.length; i++) {
    if (used[i]) continue;

    const group = [items[i]];
    used[i] = true;

    for (let j = i + 1; j < items.length; j++) {
      if (used[j]) continue;
      if (
        Math.abs(items[i].x - items[j].x) < MERGE_THRESHOLD &&
        Math.abs(items[i].y - items[j].y) < MERGE_THRESHOLD
      ) {
        group.push(items[j]);
        used[j] = true;
      }
    }

    const x = group.reduce((s, g) => s + g.x, 0) / group.length;
    const y = group.reduce((s, g) => s + g.y, 0) / group.length;
    // Join fragments; collapse redundant whitespace.
    const text = group
      .map((g) => g.text)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    // Skip pure-number strings (dimensions like "3600", "1200") and single chars.
    if (/^\d+(\.\d+)?$/.test(text) || text.length < 2) continue;

    groups.push({ text, x, y });
  }

  return groups;
}
