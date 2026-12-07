/**
 * Public response from `GET /api/public/qr/:code`. Contains everything
 * the patient frontend needs to render the "You are here" map without an
 * extra round-trip.
 */
export interface QrResolvedResponse {
  code: string;
  locationId: string;
  locationName: string;
  /** Normalised x in [0..1] across the floor plan. */
  locationX: number;
  /** Normalised y in [0..1] across the floor plan. */
  locationY: number;
  floorId: string;
  floorName: string;
  floorOrder: number;
  floorPlanUrl?: string;
  /** Real-world width of the whole plan image in metres (when the admin set a scale). */
  floorWidthMeters?: number;
  /** Real-world height of the whole plan image in metres (when the admin set a scale). */
  floorHeightMeters?: number;
  /** Compass heading (° clockwise from north) that "up" on the plan image points to. */
  floorPlanUpHeadingDeg?: number;
  /** Plan centre on Google Maps (when the admin placed the plan). */
  floorGeoLat?: number;
  floorGeoLng?: number;
  venueId: string;
  venueName: string;
  /** Set for festival organisations: the scan opens the event home. */
  eventSlug?: string;
}
