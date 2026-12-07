import axios from 'axios';
import { api } from '@/lib/api';

interface SignatureResponse {
  floorId: string;
  venueId: string;
  upload: {
    cloudName: string;
    apiKey: string;
    folder: string;
    publicId: string;
    timestamp: number;
    signature: string;
    uploadUrl: string;
  };
}

interface CloudinaryResponse {
  public_id: string;
  secure_url: string;
  bytes: number;
  format: string;
  width: number;
  height: number;
}

export interface UploadedAsset {
  publicId: string;
  fileUrl: string;
  fileName: string;
  bytes: number;
}

/**
 * Three-step direct upload:
 *   1. Server signs upload params (folder + publicId baked into signature)
 *   2. Browser POSTs the file straight to Cloudinary (no proxying through us)
 *   3. Caller registers the resulting URL with our backend (separate step
 *      so the caller can decide whether to attach it to a floor plan, an
 *      avatar, etc.)
 *
 * Returns the asset metadata. The caller is responsible for the registration
 * call (e.g. POST /api/floor-plans/by-floor/:floorId).
 */
export async function uploadToCloudinary(
  floorId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadedAsset> {
  const sigRes = await api.post<SignatureResponse>('/api/floor-plans/upload-signature', {
    floorId,
  });
  const { upload } = sigRes.data;

  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', upload.apiKey);
  formData.append('timestamp', String(upload.timestamp));
  formData.append('signature', upload.signature);
  formData.append('folder', upload.folder);
  formData.append('public_id', upload.publicId);

  const cloudinaryRes = await axios.post<CloudinaryResponse>(upload.uploadUrl, formData, {
    // Don't ship our auth cookies to a third party.
    withCredentials: false,
    onUploadProgress: (e) => {
      if (e.total && onProgress) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    },
  });

  return {
    publicId: cloudinaryRes.data.public_id,
    fileUrl: cloudinaryRes.data.secure_url,
    fileName: file.name,
    bytes: cloudinaryRes.data.bytes,
  };
}
