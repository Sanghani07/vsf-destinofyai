export type FloorStatus = 'active' | 'archived';
export type MapStyle = 'color' | 'dark';

export interface Floor {
  id: string;
  tenantId: string;
  venueId: string;
  name: string;
  order: number;
  status: FloorStatus;
  mapStyle: MapStyle;
  createdAt: string;
}
