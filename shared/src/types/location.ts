export type LocationType =
  | 'Room'
  | 'Department'
  | 'Service'
  | 'Doctor'
  | 'Entrance'
  | 'Lift'
  | 'Stairs'
  | 'Ramp'
  | 'Junction'
  | 'Restroom'
  | 'Other'
  | 'Circle'
  | 'Checkpoint'
  | 'Block'
  | 'Ground'
  | 'Gate'
  | 'Office'
  | 'Classroom';

export type LocationStatus = 'pending' | 'approved' | 'archived';

export interface LocationPhoto {
  publicId: string;
  fileUrl: string;
}

export interface Location {
  id: string;
  tenantId: string;
  venueId: string;
  floorId: string;
  floorPlanId?: string;
  name: string;
  type: LocationType;
  aliases: string[];
  status: LocationStatus;
  isAIExtracted: boolean;
  /** Normalised x in [0..1] across the floor plan width */
  x: number;
  /** Normalised y in [0..1] across the floor plan height */
  y: number;
  /** When type=Lift|Stairs, the location id this connects to on another floor */
  connectsToLocationId?: string;
  photos: LocationPhoto[];
  createdAt: string;
}

export interface DestinationMapping {
  id: string;
  tenantId: string;
  venueId: string;
  keyword: string;
  locationId: string;
  type: LocationType;
  createdAt: string;
}
