// Face detection + face signatures ("descriptors"), run entirely in the
// browser with face-api. Photos and selfies are analysed on the device; only
// the 128-number descriptors are sent to the server for matching.
//
// The library and its model files (~12 MB, in /public/face-models) are loaded
// on first use so they never weigh on pages that don't need them.

type FaceApi = typeof import('@vladmandic/face-api');

export interface DetectedFace {
  descriptor: number[];
  /** Detector confidence that this is a face, 0–1. */
  score: number;
  /** Position as fractions (0–1) of the analysed image. */
  box: { x: number; y: number; width: number; height: number };
}

const MODEL_URL = `${import.meta.env.BASE_URL}face-models`;
// Photos are shrunk to this longest side before detection (speed / memory).
const DETECT_MAX_SIDE = 1600;
// Faces smaller than this (px, in the analysed image) give unreliable
// signatures and would cause wrong matches.
const MIN_FACE_PX = 36;

let enginePromise: Promise<FaceApi> | null = null;

export function loadFaceEngine(): Promise<FaceApi> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const faceapi = await import('@vladmandic/face-api');
      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]);
      return faceapi;
    })().catch((err) => {
      enginePromise = null; // allow a retry after a network failure
      throw err;
    });
  }
  return enginePromise;
}

function drawScaled(
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  maxSide: number,
): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser');
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export interface PreparedImage {
  /** Full pixel size of the original photo. */
  width: number;
  height: number;
  /** Shrunk copy used for face detection. */
  canvas: HTMLCanvasElement;
  /** Small JPEG for gallery grids. */
  makeThumb: (maxSide?: number) => Promise<Blob>;
}

/** Decodes a photo file (honouring its EXIF rotation) for detection. */
export async function prepareImage(file: Blob): Promise<PreparedImage> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const { width, height } = bitmap;
  const canvas = drawScaled(bitmap, width, height, DETECT_MAX_SIDE);
  bitmap.close();
  return {
    width,
    height,
    canvas,
    makeThumb: (maxSide = 480) =>
      new Promise<Blob>((resolve, reject) => {
        drawScaled(canvas, canvas.width, canvas.height, maxSide).toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Could not create thumbnail'))),
          'image/jpeg',
          0.8,
        );
      }),
  };
}

/** Every usable face in the image, largest first. */
export async function detectFaces(canvas: HTMLCanvasElement): Promise<DetectedFace[]> {
  const faceapi = await loadFaceEngine();
  const results = await faceapi
    .detectAllFaces(canvas, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 100 }))
    .withFaceLandmarks()
    .withFaceDescriptors();

  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return results
    .filter((r) => Math.min(r.detection.box.width, r.detection.box.height) >= MIN_FACE_PX)
    .sort((a, b) => b.detection.box.area - a.detection.box.area)
    .map((r) => {
      const b = r.detection.box;
      return {
        descriptor: Array.from(r.descriptor),
        score: r.detection.score,
        box: {
          x: clamp(b.x / canvas.width),
          y: clamp(b.y / canvas.height),
          width: clamp(b.width / canvas.width),
          height: clamp(b.height / canvas.height),
        },
      };
    });
}
