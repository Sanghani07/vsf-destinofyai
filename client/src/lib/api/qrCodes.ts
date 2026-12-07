import type { QrCreateInput } from '@destinofy/shared';
import { api } from '@/lib/api';

export interface QrCodeRecord {
  id: string;
  tenantId: string;
  venueId: string;
  floorId: string;
  locationId: string;
  code: string;
  label?: string;
  scanCount: number;
  lastScannedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export const qrCodesApi = {
  listByVenue: async (venueId: string): Promise<QrCodeRecord[]> => {
    const { data } = await api.get<{ qrCodes: QrCodeRecord[] }>(
      `/api/qr-codes/by-venue/${venueId}`,
    );
    return data.qrCodes;
  },

  create: async (input: QrCreateInput): Promise<QrCodeRecord> => {
    const { data } = await api.post<{ qrCode: QrCodeRecord }>('/api/qr-codes', input);
    return data.qrCode;
  },

  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/qr-codes/${id}`);
  },
};
