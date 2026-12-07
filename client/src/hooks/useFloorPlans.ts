import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FloorPlanRegisterInput, UpdateFloorPlanMetaInput } from '@destinofy/shared';
import { type MapLinkStyle, floorPlansApi } from '@/lib/api/floorPlans';

export const floorPlanKeys = {
  all: ['floorPlans'] as const,
  byFloor: (floorId: string) => [...floorPlanKeys.all, 'byFloor', floorId] as const,
  detail: (id: string) => [...floorPlanKeys.all, 'detail', id] as const,
};

export function useFloorPlansForFloor(floorId: string | undefined) {
  return useQuery({
    queryKey: floorId ? floorPlanKeys.byFloor(floorId) : ['floorPlans', 'byFloor', '__missing__'],
    queryFn: () => floorPlansApi.listForFloor(floorId as string),
    enabled: Boolean(floorId),
  });
}

export function useFloorPlan(id: string | undefined) {
  return useQuery({
    queryKey: id ? floorPlanKeys.detail(id) : ['floorPlans', 'detail', '__missing__'],
    queryFn: () => floorPlansApi.get(id as string),
    enabled: Boolean(id),
  });
}

export function useRegisterFloorPlan(floorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FloorPlanRegisterInput) => floorPlansApi.register(floorId, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: floorPlanKeys.byFloor(floorId) });
    },
  });
}

export function useFloorPlanFromMapLink(floorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      link: string;
      style: MapLinkStyle;
      areaMeters?: number;
      autoBuild?: boolean;
    }) => floorPlansApi.fromMapLink({ floorId, ...input }),
    onSuccess: () => {
      // Places, paths and QR codes may have been created too.
      qc.invalidateQueries();
    },
  });
}

export function useUpdateFloorPlanMeta(floorId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateFloorPlanMetaInput }) =>
      floorPlansApi.updateMeta(id, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: floorPlanKeys.byFloor(floorId) });
    },
  });
}
