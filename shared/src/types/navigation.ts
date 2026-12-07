export type EdgeType = 'walk' | 'lift' | 'stairs' | 'ramp';
export type Direction = 'straight' | 'left' | 'right' | 'slight-left' | 'slight-right' | 'u-turn';

export interface NavigationEdge {
  id: string;
  tenantId: string;
  venueId: string;
  fromLocationId: string;
  toLocationId: string;
  type: EdgeType;
  /** Distance along this edge in metres (lift/stairs use vertical metres approximated). */
  distanceM: number;
  /** Direction taken when traversing from "from" to "to". */
  direction?: Direction;
  /** True if traversable by wheelchair / elderly without aid. */
  accessible: boolean;
  /** Notable landmark visible while traversing this edge. */
  landmark?: string;
  /** True if the edge is bidirectional. Most are. One-way for one-way doors / staircases. */
  bidirectional: boolean;
}

export interface RouteStep {
  index: number;
  /** Human-rendered instruction in the requested language. */
  text: string;
  type: EdgeType | 'start' | 'arrive';
  distanceM?: number;
  direction?: Direction;
  landmark?: string;
  fromLocationId?: string;
  toLocationId?: string;
  /** Floor id of the step (for the floor switcher). */
  floorId?: string;
}

export interface RouteWaypoint {
  locationId: string;
  name: string;
  type: string;
  /** Normalised x in [0..1] across the floor plan. */
  x: number;
  /** Normalised y in [0..1] across the floor plan. */
  y: number;
  floorId: string;
}

export interface RouteFloor {
  id: string;
  name: string;
  order: number;
  planUrl?: string;
  widthMeters?: number;
  heightMeters?: number;
  /** Compass heading (° clockwise from north) that "up" on the plan image points to. */
  planUpHeadingDeg?: number;
  /** Plan centre on Google Maps — with widthMeters/heightMeters/planUpHeadingDeg
   *  it places the plan on the satellite map. */
  geoLat?: number;
  geoLng?: number;
  mapStyle?: 'color' | 'dark';
}

export interface Route {
  fromLocationId: string;
  toLocationId: string;
  language: string;
  steps: RouteStep[];
  totalDistanceM: number;
  estimatedMinutes: number;
  /** Per-floor sequence the route traverses, in order. */
  floorSequence: string[];
  /** Ordered waypoints (location ids visited from start to end, inclusive). */
  waypoints: RouteWaypoint[];
  /** Floors the route touches, with their floor plan image URLs. */
  floors: RouteFloor[];
  cached: boolean;
}

export interface NavigateResponse {
  route: Route;
  destination: {
    id: string;
    name: string;
    type: string;
    floorId: string;
    photos: Array<{ publicId: string; fileUrl: string }>;
  };
}
