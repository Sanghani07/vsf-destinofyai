import type {
  FloorPlan,
  FloorPlanRegisterInput,
  UpdateFloorPlanMetaInput,
} from '@destinofy/shared';
import { api } from '@/lib/api';

export interface FloorPlanGraphResponse {
  aiStatus: FloorPlan['aiStatus'];
  aiError?: string;
  navigationGraph: unknown;
}

export type MapLinkStyle = 'drawn' | 'street' | 'satellite';

export interface MapLinkAutoResult {
  places?: number;
  junctions?: number;
  paths?: number;
  qrCodes?: number;
  notConnected?: string[];
  skipped?: string;
}

export const floorPlansApi = {
  listForFloor: async (floorId: string): Promise<FloorPlan[]> => {
    const { data } = await api.get<{ floorPlans: FloorPlan[] }>(
      `/api/floor-plans/by-floor/${floorId}`,
    );
    return data.floorPlans;
  },

  register: async (floorId: string, input: FloorPlanRegisterInput): Promise<FloorPlan> => {
    const { data } = await api.post<{ floorPlan: FloorPlan }>(
      `/api/floor-plans/by-floor/${floorId}`,
      input,
    );
    return data.floorPlan;
  },

  /** Builds a map image of the place in a Google Maps link and saves it as the plan. */
  fromMapLink: async (input: {
    floorId: string;
    link: string;
    style: MapLinkStyle;
    areaMeters?: number;
    autoBuild?: boolean;
  }): Promise<{ floorPlan: FloorPlan; auto: MapLinkAutoResult | null }> => {
    const { data } = await api.post<{ floorPlan: FloorPlan; auto: MapLinkAutoResult | null }>(
      '/api/floor-plans/from-map-link',
      input,
      // Map data + drawing + places can take up to a couple of minutes.
      { timeout: 240_000 },
    );
    return data;
  },

  get: async (id: string): Promise<FloorPlan> => {
    const { data } = await api.get<{ floorPlan: FloorPlan }>(`/api/floor-plans/${id}`);
    return data.floorPlan;
  },

  updateMeta: async (id: string, input: UpdateFloorPlanMetaInput): Promise<FloorPlan> => {
    const { data } = await api.patch<{ floorPlan: FloorPlan }>(`/api/floor-plans/${id}`, input);
    return data.floorPlan;
  },

  getGraph: async (id: string): Promise<FloorPlanGraphResponse> => {
    const { data } = await api.get<FloorPlanGraphResponse>(`/api/floor-plans/${id}/graph`);
    return data;
  },

  saveGraph: async (
    id: string,
    payload: { navigationGraph: unknown; approve?: boolean },
  ): Promise<FloorPlan> => {
    const { data } = await api.patch<{ floorPlan: FloorPlan }>(
      `/api/floor-plans/${id}/graph`,
      payload,
    );
    return data.floorPlan;
  },

  importGraph: async (
    id: string,
  ): Promise<{ importedLocations: number; importedEdges: number; alreadyImported: boolean }> => {
    const { data } = await api.post<{
      importedLocations: number;
      importedEdges: number;
      alreadyImported: boolean;
    }>(`/api/floor-plans/${id}/import-graph`);
    return data;
  },
};
