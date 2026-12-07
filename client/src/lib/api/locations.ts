import axios from 'axios';
import type { Location, LocationCreateInput, LocationUpdateInput } from '@destinofy/shared';
import { api } from '@/lib/api';

interface PhotoSignatureResponse {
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

export async function uploadLocationPhoto(
  locationId: string,
  file: File,
  onProgress?: (pct: number) => void,
): Promise<{ publicId: string; fileUrl: string }> {
  const { data } = await api.post<PhotoSignatureResponse>(
    `/api/locations/${locationId}/photos/signature`,
  );
  const { upload } = data;

  const form = new FormData();
  form.append('file', file);
  form.append('api_key', upload.apiKey);
  form.append('timestamp', String(upload.timestamp));
  form.append('signature', upload.signature);
  form.append('folder', upload.folder);
  form.append('public_id', upload.publicId);

  const res = await axios.post<{ public_id: string; secure_url: string }>(
    upload.uploadUrl,
    form,
    {
      withCredentials: false,
      onUploadProgress: (e) => {
        if (e.total && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    },
  );
  return { publicId: res.data.public_id, fileUrl: res.data.secure_url };
}

export const locationsApi = {
  listByFloor: async (floorId: string): Promise<Location[]> => {
    const { data } = await api.get<{ locations: Location[] }>(
      `/api/locations/by-floor/${floorId}`,
    );
    return data.locations;
  },

  listByVenue: async (venueId: string): Promise<Location[]> => {
    const { data } = await api.get<{ locations: Location[] }>(
      `/api/locations/by-venue/${venueId}`,
    );
    return data.locations;
  },

  create: async (input: LocationCreateInput): Promise<Location> => {
    const { data } = await api.post<{ location: Location }>('/api/locations', input);
    return data.location;
  },

  update: async (id: string, input: LocationUpdateInput): Promise<Location> => {
    const { data } = await api.patch<{ location: Location }>(`/api/locations/${id}`, input);
    return data.location;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/locations/${id}`);
  },
};
