import { useEffect, useMemo, useRef, useState } from 'react';
import { pickerTypes, placeTypeInfo, useIsEventWorkspace } from '@/lib/placeTypes';
import { createPortal } from 'react-dom';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  GitMerge,
  ListTree,
  Loader2,
  Map,
  MapPin,
  Maximize2,
  Minimize2,
  MonitorSmartphone,
  MousePointer2,
  PenLine,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import type { Location } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/admin/EmptyState';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { GraphCanvas } from '@/components/admin/graph/GraphCanvas';
import type { EditorMode } from '@/components/admin/graph/GraphCanvas';
import { GraphSidebar } from '@/components/admin/graph/GraphSidebar';
import { NodePlacementDialog } from '@/components/admin/graph/NodePlacementDialog';
import { api } from '@/lib/api';
import type { GraphSelection } from '@/components/admin/graph/graphTypes';
import { useVenue } from '@/hooks/useVenues';
import { useFloors } from '@/hooks/useFloors';
import { useFloorPlansForFloor } from '@/hooks/useFloorPlans';
import {
  useLocationsByVenue,
  locationKeys,
  useUpdateLocation,
  useCreateLocation,
  useDeleteLocation,
} from '@/hooks/useLocations';
import {
  edgeKeys,
  useEdgesByVenue,
  useCreateEdge,
  useDeleteEdge,
  useUpdateEdge,
} from '@/hooks/useEdges';
import { locationsApi } from '@/lib/api/locations';
import { extractApiError } from '@/lib/api';

export function GraphEditorPage() {
  const { id: venueId } = useParams<{ id: string }>();
  const qc = useQueryClient();

  const { data: venue } = useVenue(venueId);
  const { data: floors, isLoading: floorsLoading } = useFloors(venueId);
  const { data: allLocations } = useLocationsByVenue(venueId);
  const { data: allEdges } = useEdgesByVenue(venueId);

  const sortedFloors = useMemo(
    () => [...(floors ?? [])].sort((a, b) => a.order - b.order),
    [floors],
  );

  const [selectedFloorId, setSelectedFloorId] = useState<string | null>(null);
  const [selection, setSelection] = useState<GraphSelection>(null);

  // Default to the lowest-order floor when floors load.
  useEffect(() => {
    if (!selectedFloorId && sortedFloors[0]) {
      setSelectedFloorId(sortedFloors[0].id);
    }
  }, [sortedFloors, selectedFloorId]);

  // Reset selection when the floor changes.
  useEffect(() => {
    setSelection(null);
  }, [selectedFloorId]);

  const updateLocation = useUpdateLocation(venueId ?? '');

  const onMoveLocation = (id: string, x: number, y: number) => {
    if (!venueId) return;
    // Optimistic — update the cache before the server round-trip so the node
    // doesn't flicker back to its old position during refetch.
    qc.setQueryData<Location[]>(
      locationKeys.byVenue(venueId),
      (old) => old?.map((l) => (l.id === id ? { ...l, x, y } : l)) ?? old,
    );
    updateLocation.mutate(
      { id, input: { x, y } },
      {
        onError: (err) => toast.error(extractApiError(err).message),
      },
    );
  };

  if (!venueId) return null;

  /* ── Mobile guard — canvas editor requires mouse precision ─────────────── */
  if (window.innerWidth < 1024) {
    return (
      <>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4 text-muted-foreground">
          <Link to={`/admin/venues/${venueId}`}>
            <ArrowLeft className="h-4 w-4" />
            Back to venue
          </Link>
        </Button>
        <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-border py-20 text-center px-6">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary">
            <MonitorSmartphone className="h-7 w-7 text-muted-foreground" />
          </span>
          <div>
            <p className="text-base font-semibold">Desktop required</p>
            <p className="mt-1 text-sm text-muted-foreground max-w-xs">
              The Graph Editor uses a precision canvas for placing rooms and drawing corridors.
              Please open this page on a laptop or desktop to continue.
            </p>
          </div>
        </div>
      </>
    );
  }

  /* ----------------------------- header / shell ---------------------------- */

  return (
    <>
      <Button asChild variant="ghost" size="sm" className="-ml-2 mb-4 text-muted-foreground">
        <Link to={`/admin/venues/${venueId}`}>
          <ArrowLeft className="h-4 w-4" />
          Back to venue
        </Link>
      </Button>

      <header className="flex flex-col gap-3 pb-6 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {venue?.name ?? 'Venue'} · Graph editor
          </span>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Floor map</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
            Drag nodes to reposition. Click a node to edit; click an edge to tweak distance,
            accessibility, or path type.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button asChild variant="outline">
            <Link to={`/admin/venues/${venueId}/mappings`}>
              <ListTree className="h-4 w-4" />
              Mappings
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link to={`/admin/venues/${venueId}/photos`}>
              <Camera className="h-4 w-4" />
              Room photos
            </Link>
          </Button>
        </div>
      </header>

      {floorsLoading && <CanvasSkeleton />}

      {!floorsLoading && sortedFloors.length === 0 && (
        <EmptyState
          icon={Map}
          title="Add a floor first"
          description="The graph editor needs a floor + a floor plan to draw on."
          action={
            <Button asChild variant="outline">
              <Link to={`/admin/venues/${venueId}`}>Open venue</Link>
            </Button>
          }
        />
      )}

      {sortedFloors.length > 0 && selectedFloorId && (
        <>
          <Tabs
            value={selectedFloorId}
            onValueChange={(v) => setSelectedFloorId(v)}
            className="mb-4"
          >
            <div className="overflow-x-auto pb-0.5 [scrollbar-width:thin] [scrollbar-color:#334155_transparent]">
              <TabsList className="w-max">
                {sortedFloors.map((f) => (
                  <TabsTrigger key={f.id} value={f.id}>
                    {f.name}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>

          <FloorEditor
            venueId={venueId}
            floorId={selectedFloorId}
            allLocations={allLocations ?? []}
            allEdges={allEdges ?? []}
            floors={sortedFloors}
            selection={selection}
            setSelection={setSelection}
            onMoveLocation={onMoveLocation}
          />
        </>
      )}
    </>
  );
}

/* ------------------------------ floor editor ------------------------------ */

interface FloorEditorProps {
  venueId: string;
  floorId: string;
  allLocations: Location[];
  allEdges: import('@destinofy/shared').NavigationEdge[];
  floors: import('@destinofy/shared').Floor[];
  selection: GraphSelection;
  setSelection: (s: GraphSelection) => void;
  onMoveLocation: (id: string, x: number, y: number) => void;
}

function FloorEditor({
  venueId,
  floorId,
  allLocations,
  allEdges,
  floors,
  selection,
  setSelection,
  onMoveLocation,
}: FloorEditorProps) {
  const qc = useQueryClient();
  const { data: plans, isLoading: plansLoading } = useFloorPlansForFloor(floorId);
  const currentPlan = useMemo(() => plans?.find((p) => p.isCurrent) ?? null, [plans]);

  const [mode, setMode] = useState<EditorMode>('select');
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [clearDialog, setClearDialog] = useState(false);
  // draw mode — visual path shown on canvas (positions only)
  const [drawPath, setDrawPath] = useState<Array<{ x: number; y: number }>>([]);
  // ID of the last node placed in draw mode (drives the rubber-band ghost edge)
  const [lastDrawId, setLastDrawId] = useState<string | null>(null);
  // parallel array of location IDs for each drawPath point
  const drawIds = useRef<string[]>([]);
  // sequential queue — each draw click is processed in order, never dropped
  type DrawItem = { x: number; y: number; snappedId?: string };
  const drawQueue = useRef<DrawItem[]>([]);
  const isProcessing = useRef(false);

  // Pending place: stores click coords until NodePlacementDialog confirms name+type
  const [pendingPlace, setPendingPlace] = useState<{
    x: number;
    y: number;
    snappedId?: string;
  } | null>(null);

  // AI cleanup state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<{
    locations: Array<{ id: string; name: string; type: import('@destinofy/shared').LocationType }>;
    changes: string[];
  } | null>(null);

  // Full-screen drawing mode
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Natural pixel dimensions of the floor plan image — used only to derive
  // the real-world height scale when only widthMeters is set on the floor plan.
  // Never affects map rendering.
  const [imgNaturalSize, setImgNaturalSize] = useState<{ w: number; h: number } | null>(null);

  // Recalibrate loading state
  const [recalibrating, setRecalibrating] = useState(false);

  const createLocation = useCreateLocation(venueId);
  const deleteLocation = useDeleteLocation(venueId);
  const updateLocationMutation = useUpdateLocation(venueId);
  const createEdge = useCreateEdge(venueId);
  const deleteEdge = useDeleteEdge(venueId);
  const updateEdge = useUpdateEdge(venueId);

  // Reset sub-states when mode changes.
  useEffect(() => {
    if (mode !== 'connect') setConnectFrom(null);
    if (mode !== 'draw') {
      setDrawPath([]);
      setLastDrawId(null);
      drawIds.current = [];
    }
  }, [mode]);

  // Escape: cancel in-progress draw or connect.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (mode === 'draw') {
        setDrawPath([]);
        setLastDrawId(null);
        drawIds.current = [];
      }
      if (mode === 'connect') setConnectFrom(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);

  // F key — toggle full-screen (skip when focus is inside an input / textarea).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'f' && e.key !== 'F') || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      setIsFullscreen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Preload the floor plan image to get its natural pixel dimensions.
  // Used only for the real-world distance calculation — never affects map rendering.
  useEffect(() => {
    const raw = currentPlan?.fileUrl;
    if (!raw) return;
    const url =
      raw.toLowerCase().endsWith('.pdf') && raw.includes('/upload/')
        ? raw.replace('/upload/', '/upload/f_png,pg_1/')
        : raw;
    const img = new window.Image();
    img.onload = () => setImgNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = url;
  }, [currentPlan?.fileUrl]);

  // The fixed inset-0 overlay already prevents interaction with the page behind it —
  // no need to lock body overflow, and doing so can block wheel events on the canvas.

  const floorLocations = useMemo(
    () => allLocations.filter((l) => l.floorId === floorId),
    [allLocations, floorId],
  );

  const floorEdges = useMemo(() => {
    const ids = new Set(floorLocations.map((l) => l.id));
    return allEdges.filter((e) => ids.has(e.fromLocationId) && ids.has(e.toLocationId));
  }, [allEdges, floorLocations]);

  // Places that can't reach each other: the paths are in separate pieces
  // (or a place has no path at all) — visitors then get "There's no path".
  const disconnected = useMemo(() => {
    const adj = new globalThis.Map(floorLocations.map((l) => [l.id, [] as string[]]));
    for (const e of floorEdges) {
      adj.get(e.fromLocationId)?.push(e.toLocationId);
      adj.get(e.toLocationId)?.push(e.fromLocationId);
    }
    const seen = new Set<string>();
    const pieces: string[][] = [];
    for (const l of floorLocations) {
      if (seen.has(l.id)) continue;
      const names: string[] = [];
      const stack = [l.id];
      while (stack.length) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        const loc = floorLocations.find((x) => x.id === id);
        if (loc && loc.type !== 'Junction') names.push(loc.name);
        for (const n of adj.get(id) ?? []) if (!seen.has(n)) stack.push(n);
      }
      if (names.length) pieces.push(names);
    }
    return pieces.length > 1 ? pieces.sort((a, b) => b.length - a.length) : null;
  }, [floorLocations, floorEdges]);

  const [repairing, setRepairing] = useState(false);
  const handleRepair = async () => {
    setRepairing(true);
    try {
      const { data } = await api.post<{
        mergedPoints: number;
        linkedPlaces: number;
        joins: { from: string; to: string; gapM: number }[];
        stillSeparate: { places: string[]; gapM: number | null }[];
        pieces: number;
      }>('/api/graph/repair', { floorId });
      await Promise.all([
        qc.invalidateQueries({ queryKey: locationKeys.byVenue(venueId) }),
        qc.invalidateQueries({ queryKey: edgeKeys.byVenue(venueId) }),
      ]);
      const fixes = data.mergedPoints + data.linkedPlaces + data.joins.length;
      if (data.stillSeparate.length) {
        toast.warning(
          `Fixed ${fixes} gap${fixes === 1 ? '' : 's'}, but some places are still cut off.`,
          {
            description:
              data.stillSeparate
                .map(
                  (g) =>
                    `${g.places.join(', ')}${g.gapM != null ? ` (${g.gapM} m from the rest)` : ''}`,
                )
                .join(' · ') + ' — draw a corridor to join them.',
            duration: 12_000,
          },
        );
      } else if (fixes) {
        toast.success(
          `Fixed ${fixes} gap${fixes === 1 ? '' : 's'} — every place on this floor can now be reached.`,
        );
      } else {
        toast.success('No gaps found — every place on this floor can already be reached.');
      }
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setRepairing(false);
    }
  };

  const gapBanner = disconnected && (
    <div className="flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-amber-600 dark:text-amber-400">
          The paths on this floor are in {disconnected.length} separate pieces
        </p>
        <p className="mt-0.5 text-muted-foreground">
          Visitors can't get from one piece to another, so they see “There's no path to that
          destination”. Cut-off places: {disconnected.slice(1).flat().slice(0, 8).join(', ')}
          {disconnected.slice(1).flat().length > 8 ? '…' : ''}.
        </p>
      </div>
      <Button size="sm" onClick={handleRepair} disabled={repairing} className="shrink-0">
        {repairing ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <GitMerge className="h-3.5 w-3.5" />
        )}
        Fix gaps
      </Button>
    </div>
  );


  // Draw corridor mode — each click is queued and processed sequentially.
  // The canvas shows preview feedback immediately; API calls run in order behind the scenes.
  const processDrawQueue = async () => {
    if (isProcessing.current || drawQueue.current.length === 0) return;
    isProcessing.current = true;
    const item = drawQueue.current.shift()!;
    try {
      let nx = item.x,
        ny = item.y;
      let nodeId: string;
      if (!item.snappedId) {
        const loc = await createLocation.mutateAsync({
          floorId,
          name: 'Junction',
          type: 'Junction',
          aliases: [],
          x: nx,
          y: ny,
        });
        nodeId = loc.id!;
      } else {
        nodeId = item.snappedId;
        const existing = floorLocations.find((l) => l.id === item.snappedId);
        if (existing) {
          nx = existing.x;
          ny = existing.y;
        }
      }
      const prevIds = drawIds.current;
      if (prevIds.length > 0) {
        const prevId = prevIds[prevIds.length - 1]!;
        const prevPt = drawPath[drawPath.length - 1];
        if (prevId !== nodeId && prevPt) {
          const distM = toMetres(nx - prevPt.x, ny - prevPt.y);
          await createEdge.mutateAsync({
            fromLocationId: prevId,
            toLocationId: nodeId,
            type: 'walk',
            distanceM: distM,
            accessible: true,
            bidirectional: true,
          });
        }
      }
      drawIds.current = [...prevIds, nodeId];
      setDrawPath((p) => [...p, { x: nx, y: ny }]);
      setLastDrawId(nodeId);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      isProcessing.current = false;
      // Process the next queued click immediately
      processDrawQueue();
    }
  };

  const onDrawClick = (x: number, y: number, snappedId?: string) => {
    drawQueue.current.push({ x, y, snappedId });
    processDrawQueue();
  };

  const onDrawFinish = () => {
    const n = drawIds.current.length;
    drawIds.current = [];
    setDrawPath([]);
    setLastDrawId(null);
    if (n > 1) toast.success(`Corridor done — ${n} nodes, ${n - 1} edges added.`);
  };

  const onDeleteEdge = async (id: string) => {
    try {
      await deleteEdge.mutateAsync(id);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  // Place mode: canvas click → open naming dialog (no API call yet).
  const onCanvasClick = (x: number, y: number, snappedId?: string) => {
    setPendingPlace({ x, y, snappedId });
  };

  // NodePlacementDialog confirmed → now create the location.
  const handlePlaceConfirm = async (
    name: string,
    type: import('@destinofy/shared').LocationType,
  ) => {
    if (!pendingPlace) return;
    const { x, y, snappedId } = pendingPlace;
    setPendingPlace(null);
    try {
      const snapped = snappedId ? floorLocations.find((l) => l.id === snappedId) : undefined;
      // Placed on a path point: that point BECOMES the place, so it keeps its
      // connections. (Creating a second point on top of it left the place
      // unconnected — "There's no path to that destination".)
      if (snapped?.type === 'Junction' && type !== 'Junction') {
        await updateLocationMutation.mutateAsync({ id: snapped.id, input: { name, type } });
        setSelection({ kind: 'location', id: snapped.id });
        setMode('select');
        toast.success(`"${name}" placed on the path — it is connected.`);
        return;
      }
      const loc = await createLocation.mutateAsync({
        floorId,
        name,
        type,
        aliases: [],
        x,
        y,
      });
      // Placed on another named place: link the two so both stay reachable.
      if (snapped && loc.id) {
        await createEdge.mutateAsync({
          fromLocationId: snapped.id,
          toLocationId: loc.id,
          type: 'walk',
          distanceM: 0,
          accessible: true,
          bidirectional: true,
        });
      }
      setSelection({ kind: 'location', id: loc.id });
      setMode('select');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  // AI cleanup: send named locations to GPT for normalisation, show diff.
  const handleAiCleanup = async () => {
    const namedLocs = floorLocations.filter((l) => l.name && l.name !== 'Junction');
    if (namedLocs.length === 0) {
      toast.info('Add some rooms first.');
      return;
    }
    setAiLoading(true);
    try {
      const { data } = await api.post<{
        locations: Array<{
          id: string;
          name: string;
          type: import('@destinofy/shared').LocationType;
        }>;
        changes: string[];
      }>('/api/graph/cleanup', {
        locations: namedLocs.map((l) => ({ id: l.id, name: l.name, type: l.type })),
      });
      if (data.changes.length === 0) {
        toast.success('Everything looks good — no changes suggested.');
      } else {
        setAiResult(data);
      }
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setAiLoading(false);
    }
  };

  // Apply AI cleanup suggestions to the backend.
  const handleAiApply = async () => {
    if (!aiResult) return;
    const updateLocation = updateLocationMutation;
    const results = await Promise.allSettled(
      aiResult.locations.map((l) =>
        updateLocation.mutateAsync({ id: l.id, input: { name: l.name, type: l.type } }),
      ),
    );
    const failed = results.filter((r) => r.status === 'rejected').length;
    const applied = results.length - failed;
    if (failed > 0) {
      toast.error(`${applied} applied, ${failed} failed — check your connection and retry.`);
    } else {
      toast.success(
        `Applied ${aiResult.changes.length} correction${aiResult.changes.length !== 1 ? 's' : ''}.`,
      );
    }
    setAiResult(null);
  };

  // Connect mode: first click = set from, second click = create edge.
  const onNodeClickConnect = async (id: string) => {
    if (!connectFrom) {
      setConnectFrom(id);
      return;
    }
    if (connectFrom === id) {
      setConnectFrom(null);
      return;
    }
    const fromId = connectFrom;
    setConnectFrom(null);
    try {
      const fromLoc = floorLocations.find((l) => l.id === fromId);
      const toLoc = floorLocations.find((l) => l.id === id);
      const distM = fromLoc && toLoc ? toMetres(toLoc.x - fromLoc.x, toLoc.y - fromLoc.y) : 5;
      await createEdge.mutateAsync({
        fromLocationId: fromId,
        toLocationId: id,
        type: 'walk',
        distanceM: distM,
        accessible: true,
        bidirectional: true,
      });
      toast.success('Edge added.');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  // Recalibrate: recompute distanceM for every edge on this floor using the
  // current real-world scale. Only available when widthMeters is set.
  const handleRecalibrate = async () => {
    if (!wM || !hM || floorEdges.length === 0) return;
    setRecalibrating(true);
    try {
      await Promise.all(
        floorEdges.map((edge) => {
          const from = floorLocations.find((l) => l.id === edge.fromLocationId);
          const to = floorLocations.find((l) => l.id === edge.toLocationId);
          if (!from || !to) return Promise.resolve();
          const distM = toMetres(to.x - from.x, to.y - from.y);
          return updateEdge.mutateAsync({ id: edge.id, input: { distanceM: distM } });
        }),
      );
      toast.success(
        `Recalibrated ${floorEdges.length} edge${floorEdges.length !== 1 ? 's' : ''} using real-world scale.`,
      );
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setRecalibrating(false);
    }
  };

  // Clear all: delete every location on this floor (edges cascade server-side).
  // Uses the raw API directly — calling mutateAsync concurrently on the same
  // useMutation instance cancels earlier calls and throws, causing false errors.
  const onClearAI = async () => {
    if (floorLocations.length === 0) {
      toast.info('Nothing to clear.');
      return;
    }
    const count = floorLocations.length;
    const ids = floorLocations.map((l) => l.id);
    try {
      await Promise.all(ids.map((id) => locationsApi.remove(id)));
      // Wipe both caches immediately so the canvas clears without waiting for refetch.
      if (venueId) {
        qc.setQueryData(locationKeys.byVenue(venueId), []);
        qc.setQueryData(edgeKeys.byVenue(venueId), []);
        qc.invalidateQueries({ queryKey: locationKeys.byVenue(venueId) });
        qc.invalidateQueries({ queryKey: edgeKeys.byVenue(venueId) });
      }
      // Reset all local draw/connect state so the canvas is visually clean.
      setDrawPath([]);
      setLastDrawId(null);
      drawIds.current = [];
      drawQueue.current = [];
      isProcessing.current = false;
      setConnectFrom(null);
      setPendingPlace(null);
      setMode('select');
      setSelection(null);
      setClearDialog(false);
      toast.success(`Cleared ${count} nodes and all their edges.`);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  if (plansLoading) return <CanvasSkeleton />;

  if (!currentPlan) {
    return (
      <EmptyState
        icon={Map}
        title="No floor plan uploaded yet"
        description="Upload a floor plan from the venue's Floor Plans tab, then come back here to draw the navigation graph."
        action={
          <Button asChild variant="outline">
            <Link to={`/admin/venues/${venueId}`}>Open venue</Link>
          </Button>
        }
      />
    );
  }

  // ── Scale helpers — only valid past the !currentPlan early return ──────────

  // Effective real-world dimensions of the floor plan.
  // Falls back gracefully to the legacy ×50 assumption when widthMeters is not set,
  // so existing venues without scale data continue to work unchanged.
  const wM = currentPlan.widthMeters ?? null;
  const hM =
    currentPlan.heightMeters ??
    (wM && imgNaturalSize ? wM * (imgNaturalSize.h / imgNaturalSize.w) : null);

  // Convert a normalised (dx, dy) offset to real-world metres.
  const toMetres = (dx: number, dy: number): number => {
    if (wM && hM) return Math.max(1, Math.round(Math.hypot(dx * wM, dy * hM)));
    return Math.max(1, Math.round(Math.hypot(dx, dy) * 50));
  };

  // Allow the editor even when AI extraction is pending/failed —
  // the admin can draw the graph manually without waiting for AI.
  const canStartFresh = floorLocations.length === 0;

  // If the floor plan is a PDF (uploaded via Cloudinary), derive a PNG preview
  // URL using Cloudinary's on-the-fly transformation so the browser can render
  // it as an <img> background in the canvas.
  const canvasImageUrl = (() => {
    const url = currentPlan.fileUrl;
    if (url.toLowerCase().endsWith('.pdf') && url.includes('/upload/')) {
      return url.replace('/upload/', '/upload/f_png,pg_1/');
    }
    return url;
  })();

  // ── Shared JSX blocks — declared after early returns so currentPlan is defined ──

  const modeBtns = (
    <div className="flex shrink-0 items-center gap-1 rounded-lg border bg-background p-1">
      <ModeBtn
        active={mode === 'select'}
        onClick={() => setMode('select')}
        icon={<MousePointer2 className="h-3.5 w-3.5" />}
        label="Select"
        title="Select / drag nodes"
      />
      <ModeBtn
        active={mode === 'draw'}
        onClick={() => setMode('draw')}
        icon={<PenLine className="h-3.5 w-3.5" />}
        label="Draw corridor"
        title="Click along a corridor to draw it — double-click or Esc to finish"
      />
      <ModeBtn
        active={mode === 'place'}
        onClick={() => setMode('place')}
        icon={<MapPin className="h-3.5 w-3.5" />}
        label="Place room"
        title="Click to place a room / lift / stairs node"
      />
      <ModeBtn
        active={mode === 'connect'}
        onClick={() => setMode('connect')}
        icon={<GitMerge className="h-3.5 w-3.5" />}
        label="Connect"
        title="Click two nodes to add a single edge"
      />
    </div>
  );

  // Normal-mode right actions — not rendered inside the fullscreen toolbar.
  const rightActions = (
    <div className="ml-auto flex shrink-0 items-center gap-2">
      {floorLocations.some((l) => l.name && l.name !== 'Junction') && (
        <Button
          size="sm"
          variant="outline"
          onClick={handleAiCleanup}
          disabled={aiLoading}
          title="Auto-fix room names and types using AI (optional)"
        >
          {aiLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          )}
          AI clean-up
        </Button>
      )}
      {wM && hM && floorEdges.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          onClick={handleRecalibrate}
          disabled={recalibrating}
          title={`Recompute all ${floorEdges.length} edge distances using the saved real-world scale (${wM}m × ${Math.round(hM)}m)`}
        >
          {recalibrating ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Recalibrate
        </Button>
      )}
      {floorEdges.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          onClick={handleRepair}
          disabled={repairing}
          title="Join doubled points and paths that nearly touch, so every place can be reached"
        >
          {repairing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <GitMerge className="h-3.5 w-3.5" />
          )}
          Fix gaps
        </Button>
      )}
      <Badge variant="outline">{floorLocations.length} nodes</Badge>
      <Badge variant="outline">{floorEdges.length} edges</Badge>
      {floorLocations.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => setClearDialog(true)}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear all
        </Button>
      )}
      <Button
        size="sm"
        variant="outline"
        onClick={() => setIsFullscreen(true)}
        title="Full screen — more drawing space (F)"
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </Button>
    </div>
  );

  // In fullscreen the visible canvas height = viewport − toolbar (48 px) − padding (8 px).
  // Passing this lets GraphCanvas compute a fit-scale so the whole floor plan is
  // visible at first open — no pre-zoom required to start panning.
  const fsViewportH = isFullscreen ? window.innerHeight - 56 : undefined;

  const graphCanvas = (
    <GraphCanvas
      imageUrl={canvasImageUrl}
      locations={floorLocations}
      edges={floorEdges}
      selection={selection}
      onSelect={setSelection}
      onMoveLocation={onMoveLocation}
      onDeleteEdge={onDeleteEdge}
      mode={mode}
      connectFrom={connectFrom}
      onCanvasClick={onCanvasClick}
      onNodeClickConnect={onNodeClickConnect}
      drawPath={drawPath}
      lastDrawId={lastDrawId}
      onDrawClick={onDrawClick}
      onDrawFinish={onDrawFinish}
      viewportHeight={fsViewportH}
    />
  );

  const graphSidebar = (
    <GraphSidebar
      venueId={venueId}
      floorId={floorId}
      selection={selection}
      setSelection={setSelection}
      locations={floorLocations}
      allLocations={allLocations}
      floors={floors}
      edges={floorEdges}
    />
  );

  const hintBanner = canStartFresh && (
    <p className="rounded-lg border border-dashed bg-secondary/40 px-4 py-3 text-sm text-muted-foreground">
      No nodes yet — start with <strong>Draw corridor</strong>: click along each hallway centreline
      to lay down the walkable network, then use <strong>Place room</strong> to add rooms at their
      entrances.
    </p>
  );

  const dialogs = (
    <>
      <NodePlacementDialog
        open={pendingPlace !== null}
        onConfirm={handlePlaceConfirm}
        onCancel={() => setPendingPlace(null)}
      />
      {aiResult && (
        <ConfirmDialog
          open
          onOpenChange={(o) => {
            if (!o) setAiResult(null);
          }}
          title={`AI suggested ${aiResult.changes.length} correction${aiResult.changes.length !== 1 ? 's' : ''}`}
          className="sm:max-w-2xl"
          description={
            <ul className="mt-2 space-y-1 text-sm max-h-96 overflow-y-auto pr-1">
              {aiResult.changes.map((c, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-green-500" />
                  {c}
                </li>
              ))}
            </ul>
          }
          confirmLabel="Apply corrections"
          onConfirm={handleAiApply}
          isLoading={updateLocationMutation.isPending}
        />
      )}
      <ConfirmDialog
        open={clearDialog}
        onOpenChange={setClearDialog}
        title="Clear all nodes on this floor?"
        description={`This will delete all ${floorLocations.length} nodes and every edge on this floor. This cannot be undone.`}
        onConfirm={onClearAI}
        isLoading={deleteLocation.isPending}
      />
    </>
  );

  // ── Full-screen layout ────────────────────────────────────────────────────

  if (isFullscreen) {
    return (
      <>
        {createPortal(
          <div className="fixed inset-0 z-[9999] flex flex-col bg-background">
            {/* Fullscreen toolbar — same mode tabs with labels on the left,
              only the exit button on the right. No stats/AI/clear clutter. */}
            <div className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
              {modeBtns}
              <span className="truncate text-xs text-muted-foreground">
                {mode === 'select' && 'Drag nodes to reposition · click to edit'}
                {mode === 'draw' &&
                  (drawPath.length === 0
                    ? 'Click along the corridor centreline — double-click or Esc to finish'
                    : `${drawPath.length} point${drawPath.length > 1 ? 's' : ''} — keep clicking, double-click to finish`)}
                {mode === 'place' && 'Click on the floor plan to place a node'}
                {mode === 'connect' &&
                  (!connectFrom ? 'Click the first node…' : 'Now click the second node to connect')}
              </span>
              <div className="ml-auto shrink-0">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIsFullscreen(false)}
                  title="Exit full screen (F)"
                >
                  <Minimize2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Canvas + side panel */}
            <div className="flex min-h-0 flex-1 overflow-hidden">
              {/* Canvas column — overflow-hidden; Konva pan handles all navigation.
                The inner flex-1 wrapper gives GraphCanvas a measurable height so
                its ResizeObserver can compute stageH → effectiveMinScale correctly. */}
              <div className="flex min-w-0 flex-1 flex-col gap-2 overflow-hidden p-2">
                {hintBanner}
                {gapBanner}
                <div className="min-h-0 flex-1">{graphCanvas}</div>
                <Legend />
              </div>

              {/* Side panel — always visible in full-screen */}
              <div className="w-80 shrink-0 overflow-y-auto border-l p-4">{graphSidebar}</div>
            </div>
          </div>,
          document.body,
        )}
        {dialogs}
      </>
    );
  }

  // ── Normal layout ─────────────────────────────────────────────────────────

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] [overflow-x:clip]">
        <div className="flex flex-col gap-2">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            {modeBtns}
            <span className="text-xs text-muted-foreground">
              {mode === 'select' && 'Drag nodes to reposition · click to edit'}
              {mode === 'draw' &&
                (drawPath.length === 0
                  ? 'Click along the corridor centreline — double-click or Esc to finish'
                  : `${drawPath.length} point${drawPath.length > 1 ? 's' : ''} — keep clicking, double-click to finish`)}
              {mode === 'place' &&
                'Click on the floor plan to place a node — a dialog will ask for the name'}
              {mode === 'connect' &&
                (!connectFrom ? 'Click the first node…' : 'Now click the second node to connect')}
            </span>
            {rightActions}
          </div>
          {hintBanner}
          {gapBanner}
          {graphCanvas}
          <Legend />
        </div>
        <div className="min-w-0">{graphSidebar}</div>
      </div>
      {dialogs}
    </>
  );
}

function ModeBtn({
  active,
  onClick,
  icon,
  label,
  title,
  compact,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  title: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
        active
          ? 'bg-primary text-primary-foreground shadow-sm'
          : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
      }`}
    >
      {icon}
      {!compact && label}
    </button>
  );
}

function Legend() {
  const isEvent = useIsEventWorkspace();
  const items = [
    ...pickerTypes(isEvent).filter((t) => t.value !== 'Junction'),
    placeTypeInfo('Junction'),
  ].map((t) => ({ color: t.color, label: t.value === 'Junction' ? 'Junction' : t.label }));
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-1 pt-1 text-[11px] text-muted-foreground">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-2 w-2 rounded-full"
            style={{ backgroundColor: it.color }}
          />
          {it.label}
        </span>
      ))}
    </div>
  );
}

function CanvasSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Skeleton className="aspect-[4/3] w-full rounded-xl" />
      <Skeleton className="h-72 w-full rounded-xl" />
    </div>
  );
}
