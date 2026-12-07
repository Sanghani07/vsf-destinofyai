import type {
  CampusFeature,
  NavigateRequestInput,
  NavigateResponse,
  QrResolvedResponse,
} from '@destinofy/shared';
import axios from 'axios';
import { api } from '@/lib/api';
import { assetUrl } from '@/lib/assetUrl';
import type { CityWorld } from '@/components/maps/city/cityScene';

const fixPhotos = (photos: Array<{ publicId: string; fileUrl: string }> = []) =>
  photos.map((p) => ({ ...p, fileUrl: assetUrl(p.fileUrl) }));

export interface PublicDestination {
  id: string;
  name: string;
  type: string;
  floorId: string;
  /** Normalised x in [0..1] across the floor plan. */
  x: number;
  /** Normalised y in [0..1] down the floor plan. */
  y: number;
  aliases: string[];
}

export interface GraphLocation {
  id: string;
  name: string;
  type: string;
  x: number;
  y: number;
  photos: Array<{ publicId: string; fileUrl: string }>;
}
export interface GraphEdge {
  id: string;
  fromLocationId: string;
  toLocationId: string;
  type: 'walk' | 'lift' | 'stairs' | 'ramp';
  bidirectional: boolean;
}
export interface FloorGraph {
  locations: GraphLocation[];
  edges: GraphEdge[];
}

/** Drawing layers of a v2 vector map, bottom → top. */
export type VectorLayerName = 'furniture' | 'stairs' | 'columns' | 'windows' | 'doors' | 'walls';

/** A room of a v1 vector map. Coordinates are fractions of the plan image. */
export interface VectorRoom {
  name: string;
  kind: 'room' | 'corridor' | 'restroom' | 'lift' | 'stairs' | 'service' | 'space' | string;
  areaSqft: number;
  poly: Array<[number, number]>;
  labelAt: [number, number];
}

/** A text of a v2 vector map (coordinates 0..10000 of the plan image). */
export interface VectorText {
  t: string;
  x: number;
  y: number;
  h?: number;
  r?: number;
  dim: boolean;
  minor?: boolean;
}

/**
 * Clean map of a floor from the CAD drawing (scripts/vectorize_dxf.py → v1,
 * scripts/dxf_linework.py → v2), imported with server/scripts/importVectorMap.js.
 * v1: fractions of the plan image; v2: integers 0..10000.
 */
export interface VectorMap {
  version?: 1 | 2;
  source?: string;
  units?: string;
  /** Plan image height / width. */
  aspect?: number;
  outline: Array<Array<[number, number]>>;
  rooms?: VectorRoom[];
  layers?: Partial<Record<VectorLayerName, string>>;
  texts?: VectorText[];
}

export interface PublicVenue {
  id: string;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  /** Buildings / temple / playground… around the hospital (Campus 3D). */
  campusFeatures: CampusFeature[];
}

export const publicNavApi = {
  // Real campus layout for the game-style 3D City (first build can be slow).
  floorWorld: async (venueId: string, floorId: string): Promise<CityWorld> => {
    const { data } = await api.get<{ world: CityWorld }>(`/api/public/venues/${venueId}/floors/${floorId}/world`, { timeout: 180_000 });
    return data.world;
  },
  world: async (venueId: string): Promise<CityWorld> => {
    const { data } = await api.get<{ world: CityWorld }>(`/api/public/venues/${venueId}/world`, { timeout: 180_000 });
    return data.world;
  },
  venue: async (venueId: string): Promise<PublicVenue> => {
    const { data } = await api.get<{ venue: PublicVenue }>(`/api/public/venues/${venueId}`);
    return data.venue;
  },

  resolveQr: async (code: string): Promise<QrResolvedResponse> => {
    const { data } = await api.get<QrResolvedResponse>(`/api/public/qr/${code}`);
    return { ...data, floorPlanUrl: assetUrl(data.floorPlanUrl) };
  },

  destinations: async (venueId: string): Promise<PublicDestination[]> => {
    const { data } = await api.get<{ destinations: PublicDestination[] }>(
      `/api/public/venues/${venueId}/destinations`,
    );
    return data.destinations;
  },

  navigate: async (input: NavigateRequestInput): Promise<NavigateResponse> => {
    const { data } = await api.post<NavigateResponse>('/api/public/navigate', input);
    return {
      ...data,
      route: {
        ...data.route,
        floors: data.route.floors.map((f) => ({ ...f, planUrl: assetUrl(f.planUrl) })),
      },
      destination: { ...data.destination, photos: fixPhotos(data.destination.photos) },
    };
  },

  floorGraph: async (venueId: string, floorId: string): Promise<FloorGraph> => {
    const { data } = await api.get<FloorGraph>(`/api/public/venues/${venueId}/floors/${floorId}/graph`);
    return {
      ...data,
      locations: data.locations.map((l) => ({ ...l, photos: fixPhotos(l.photos) })),
    };
  },

  vectorMap: async (venueId: string, floorId: string): Promise<VectorMap | null> => {
    try {
      const { data } = await api.get<{ vectorMap: VectorMap | null }>(
        `/api/public/venues/${venueId}/floors/${floorId}/vector-map`,
      );
      return data.vectorMap ?? null;
    } catch (err) {
      // 404 = this floor has no imported drawing; the plan image is used instead.
      if (axios.isAxiosError(err) && err.response?.status === 404) return null;
      throw err;
    }
  },
};
