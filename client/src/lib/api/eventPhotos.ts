import { api } from '@/lib/api';
import type { DetectedFace } from '@/lib/faceEngine';

export interface EventPhoto {
  id: string;
  url: string;
  thumbUrl: string;
  originalName?: string;
  bytes: number;
  width?: number;
  height?: number;
  createdAt: string;
}

export interface AdminEventPhoto extends EventPhoto {
  faceCount: number;
}

export interface PublicEvent {
  name: string;
  slug: string;
  photoCount: number;
}

export const eventPhotosApi = {
  list: async (): Promise<AdminEventPhoto[]> => {
    const { data } = await api.get<{ photos: AdminEventPhoto[] }>('/api/event-photos');
    return data.photos;
  },

  upload: async (input: {
    file: File;
    thumb: Blob;
    width: number;
    height: number;
    faces: DetectedFace[];
  }): Promise<AdminEventPhoto> => {
    const form = new FormData();
    form.append('meta', JSON.stringify({ width: input.width, height: input.height, faces: input.faces }));
    form.append('file', input.file);
    form.append('thumb', input.thumb, 'thumb.jpg');
    const { data } = await api.post<{ photo: AdminEventPhoto }>('/api/event-photos', form, {
      // Let the browser set the multipart boundary.
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return data.photo;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/event-photos/${id}`);
  },

  publicEvent: async (slug: string): Promise<PublicEvent> => {
    const { data } = await api.get<{ event: PublicEvent }>(`/api/public/events/${slug}`);
    return data.event;
  },

  /** `descriptors`: face signatures of several frames of the same selfie. */
  match: async (slug: string, descriptors: number[][]): Promise<EventPhoto[]> => {
    const { data } = await api.post<{ photos: EventPhoto[] }>(
      `/api/public/events/${slug}/photo-match`,
      { descriptors },
    );
    return data.photos;
  },
};
