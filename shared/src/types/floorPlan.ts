export type AIStatus = 'ready' | 'pending' | 'processing' | 'ready_for_review' | 'approved' | 'failed';

export interface FloorPlan {
  id: string;
  tenantId: string;
  venueId: string;
  floorId: string;
  fileName: string;
  fileUrl: string;
  publicId: string;
  version: number;
  isCurrent: boolean;
  widthMeters?: number;
  heightMeters?: number;
  scale?: number;
  /** Compass heading (° clockwise from north) that "up" on the plan image points to. */
  planUpHeadingDeg?: number | null;
  /** Plan centre on Google Maps (set in "Place on Google Map"). */
  geoLat?: number | null;
  geoLng?: number | null;
  aiStatus: AIStatus;
  aiError?: string;
  /** Raw extracted graph payload — typed defensively at the consumer site. */
  navigationGraph?: unknown;
  uploadedAt: string;
}
