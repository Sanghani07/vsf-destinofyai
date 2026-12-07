import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Link2, Loader2, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  type EdgeCreateInput,
  type Floor,
  type Location,
  type LocationType,
  type NavigationEdge,
  edgeTypes,
} from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { editTypes, placeTypeColor, placeTypeLabel, useIsEventWorkspace } from '@/lib/placeTypes';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ConfirmDialog } from '@/components/admin/ConfirmDialog';
import { extractApiError } from '@/lib/api';
import {
  useCreateLocation,
  useDeleteLocation,
  useRemoveLocationPhoto,
  useUpdateLocation,
  useUploadLocationPhoto,
} from '@/hooks/useLocations';
import { useCreateEdge, useDeleteEdge, useUpdateEdge } from '@/hooks/useEdges';
import type { GraphSelection } from './graphTypes';

interface Props {
  venueId: string;
  floorId: string;
  selection: GraphSelection;
  setSelection: (s: GraphSelection) => void;
  locations: Location[];
  allLocations: Location[];
  floors: Floor[];
  edges: NavigationEdge[];
}

export function GraphSidebar({
  venueId,
  floorId,
  selection,
  setSelection,
  locations,
  allLocations,
  floors,
  edges,
}: Props) {
  const selectedLocation = useMemo(() => {
    if (selection?.kind !== 'location') return null;
    return locations.find((l) => l.id === selection.id) ?? null;
  }, [selection, locations]);

  const selectedEdge = useMemo(() => {
    if (selection?.kind !== 'edge') return null;
    return edges.find((e) => e.id === selection.id) ?? null;
  }, [selection, edges]);

  return (
    <Card className="sticky top-20 self-start w-full">
      <CardContent className="p-5 max-h-[calc(100vh-6rem)] overflow-y-auto overflow-x-hidden">
        {!selection && (
          <EmptyPanel venueId={venueId} floorId={floorId} setSelection={setSelection} />
        )}
        {selectedLocation && (
          <LocationPanel
            venueId={venueId}
            floorId={floorId}
            location={selectedLocation}
            allLocations={allLocations}
            floors={floors}
            edges={edges}
            setSelection={setSelection}
          />
        )}
        {selectedEdge && (
          <EdgePanel
            venueId={venueId}
            edge={selectedEdge}
            locations={locations}
            setSelection={setSelection}
          />
        )}
      </CardContent>
    </Card>
  );
}

/* ------------------------------- empty state ------------------------------ */

function EmptyPanel({
  venueId,
  floorId,
  setSelection,
}: {
  venueId: string;
  floorId: string;
  setSelection: (s: GraphSelection) => void;
}) {
  const [name, setName] = useState('');
  const create = useCreateLocation(venueId);

  const onAdd = async () => {
    if (!name.trim()) {
      toast.error('Give the location a name first.');
      return;
    }
    try {
      const loc = await create.mutateAsync({
        floorId,
        name: name.trim(),
        type: 'Room',
        aliases: [],
        x: 0.5,
        y: 0.5,
      });
      setSelection({ kind: 'location', id: loc.id });
      setName('');
      toast.success('Location added — drag it to position.');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-sm font-semibold">Nothing selected</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Click a node or edge on the map to edit it. Or add a new location below.
        </p>
      </div>

      <div className="rounded-lg border border-dashed bg-secondary/40 p-4">
        <Label htmlFor="add-location" className="text-xs uppercase tracking-wider text-muted-foreground">
          Quick add
        </Label>
        <Input
          id="add-location"
          placeholder="Room name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="mt-2"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void onAdd();
            }
          }}
        />
        <Button
          size="sm"
          onClick={onAdd}
          disabled={create.isPending || !name.trim()}
          className="mt-3 w-full gradient-teal text-primary-foreground"
        >
          <Plus className="h-3.5 w-3.5" />
          {create.isPending ? 'Adding…' : 'Add location'}
        </Button>
        <p className="mt-2 text-[11px] text-muted-foreground">
          New locations land in the centre — drag to position.
        </p>
      </div>

      <Tip />
    </div>
  );
}

function Tip() {
  return (
    <div className="rounded-lg bg-accent/40 p-3 text-xs text-accent-foreground">
      <p className="font-medium">Tips</p>
      <ul className="mt-1.5 space-y-1 list-disc pl-4">
        <li><strong>Place</strong> mode — click the floor plan to drop a node exactly there.</li>
        <li><strong>Connect</strong> mode — click node A then node B to draw a corridor.</li>
        <li><strong>Select</strong> mode — drag nodes to reposition; click an edge to edit it.</li>
        <li>Only draw edges along real corridors — never through walls.</li>
      </ul>
    </div>
  );
}

/* ----------------------------- location panel ----------------------------- */

function LocationPanel({
  venueId,
  floorId,
  location,
  allLocations,
  floors,
  edges,
  setSelection,
}: {
  venueId: string;
  floorId: string;
  location: Location;
  allLocations: Location[];
  floors: Floor[];
  edges: NavigationEdge[];
  setSelection: (s: GraphSelection) => void;
}) {
  const [name, setName] = useState(location.name);
  const [type, setType] = useState<LocationType>(location.type);
  const isEvent = useIsEventWorkspace();
  const [aliases, setAliases] = useState(location.aliases.join(', '));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [connectTo, setConnectTo] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(location.name);
    setType(location.type);
    setAliases(location.aliases.join(', '));
    setConnectTo('');
  }, [location.id, location.name, location.type, location.aliases]);

  const update = useUpdateLocation(venueId);
  const remove = useDeleteLocation(venueId);
  const uploadPhoto = useUploadLocationPhoto(venueId);
  const removePhoto = useRemoveLocationPhoto(venueId);
  const createEdge = useCreateEdge(venueId);

  const dirty =
    name.trim() !== location.name ||
    type !== location.type ||
    aliases !==
      location.aliases.join(', ');

  const floorById = useMemo(() => {
    const m = new Map<string, Floor>();
    for (const f of floors) m.set(f.id, f);
    return m;
  }, [floors]);

  const candidatesForEdge = useMemo(() => {
    const connectedIds = new Set(
      edges
        .filter((e) => e.fromLocationId === location.id || e.toLocationId === location.id)
        .map((e) => (e.fromLocationId === location.id ? e.toLocationId : e.fromLocationId)),
    );
    const sameFloor = allLocations.filter(
      (l) => l.id !== location.id && l.floorId === location.floorId && !connectedIds.has(l.id),
    );
    // Cross-floor: only Lift / Stairs / Ramp on other floors
    const crossFloor = allLocations.filter(
      (l) =>
        l.id !== location.id &&
        l.floorId !== location.floorId &&
        (l.type === 'Lift' || l.type === 'Stairs' || l.type === 'Ramp') &&
        !connectedIds.has(l.id),
    );
    return [...sameFloor, ...crossFloor];
  }, [allLocations, edges, location.id, location.floorId]);

  const onSave = async () => {
    try {
      await update.mutateAsync({
        id: location.id,
        input: {
          name: name.trim(),
          type,
          aliases: aliases
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
      });
      toast.success('Location updated');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const onPickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!e.target) return;
    (e.target as HTMLInputElement).value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file.');
      return;
    }
    try {
      setUploadProgress(0);
      await uploadPhoto.mutateAsync({
        location,
        file,
        onProgress: setUploadProgress,
      });
      toast.success('Photo added');
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setUploadProgress(null);
    }
  };

  const onRemovePhoto = async (publicId: string) => {
    try {
      await removePhoto.mutateAsync({ location, publicId });
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const onDelete = async () => {
    try {
      await remove.mutateAsync(location.id);
      toast.success('Location removed');
      setSelection(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const onConnect = async () => {
    if (!connectTo) return;
    const target = allLocations.find((l) => l.id === connectTo);
    const isCrossFloor = target?.floorId !== location.floorId;
    const edgeType: EdgeCreateInput['type'] =
      isCrossFloor
        ? target?.type === 'Stairs' ? 'stairs' : target?.type === 'Ramp' ? 'ramp' : 'lift'
        : 'walk';
    try {
      await createEdge.mutateAsync({
        fromLocationId: location.id,
        toLocationId: connectTo,
        type: edgeType,
        distanceM: isCrossFloor ? 10 : 5,
        accessible: edgeType !== 'stairs',
        bidirectional: true,
      });
      setConnectTo('');
      toast.success(isCrossFloor ? `Cross-floor ${edgeType} edge added` : 'Edge added');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <header>
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Location · {location.isAIExtracted ? 'AI-extracted' : 'manual'}
        </span>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">{location.name}</h2>
          <Badge variant="outline" className="gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: placeTypeColor(location.type) }} />
            {placeTypeLabel(location.type)}
          </Badge>
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">
          x: {(location.x * 100).toFixed(1)}% · y: {(location.y * 100).toFixed(1)}%
        </p>
      </header>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="loc-name">Name</Label>
        <Input id="loc-name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="loc-type">Type</Label>
        <select
          id="loc-type"
          value={type}
          onChange={(e) => setType(e.target.value as LocationType)}
          className="h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {editTypes(isEvent, location.type).map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="loc-aliases">Aliases (comma-separated)</Label>
        <Input
          id="loc-aliases"
          value={aliases}
          placeholder="cardio, heart"
          onChange={(e) => setAliases(e.target.value)}
        />
      </div>

      {/* Photos */}
      <div className="flex flex-col gap-2">
        <Label className="text-xs uppercase tracking-wider text-muted-foreground">
          Room Photos
        </Label>

        {(location.photos ?? []).length > 0 && (
          <div className="grid grid-cols-3 gap-1.5">
            {(location.photos ?? []).map((p) => (
              <div key={p.publicId} className="group relative h-[72px] rounded-lg overflow-hidden border border-input bg-secondary/40">
                <img src={p.fileUrl} alt="" className="h-full w-full object-cover" />
                <button
                  onClick={() => onRemovePhoto(p.publicId)}
                  disabled={removePhoto.isPending}
                  className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover:opacity-100"
                  aria-label="Remove photo"
                >
                  <X className="h-5 w-5 text-white" />
                </button>
              </div>
            ))}
          </div>
        )}

        {uploadProgress !== null && (
          <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
            <div
              className="h-full rounded-full bg-teal-500 transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}

        {(location.photos ?? []).length < 5 && (
          <>
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={onPickPhoto}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => photoInputRef.current?.click()}
              disabled={uploadProgress !== null}
              className="w-full"
            >
              {uploadProgress !== null
                ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading {uploadProgress}%</>
                : <><ImagePlus className="h-3.5 w-3.5" /> Add Photo</>
              }
            </Button>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={onSave}
          disabled={!dirty || update.isPending}
          className="gradient-teal text-primary-foreground"
        >
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setConfirmDelete(true)}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </Button>
      </div>

      {/* Quick-connect picker */}
      <div className="rounded-lg border bg-secondary/40 p-3">
        <Label className="text-xs uppercase tracking-wider text-muted-foreground">
          <Link2 className="mr-1 inline h-3 w-3" />
          Connect to
        </Label>
        {candidatesForEdge.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            All other locations on this floor are already connected.
          </p>
        ) : (
          <div className="mt-2 flex items-center gap-2 min-w-0">
            <select
              value={connectTo}
              onChange={(e) => setConnectTo(e.target.value)}
              className="h-9 flex-1 min-w-0 rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">Pick a target…</option>
              {candidatesForEdge.map((l) => {
                const isCross = l.floorId !== location.floorId;
                const floorName = isCross ? floorById.get(l.floorId)?.name : undefined;
                return (
                  <option key={l.id} value={l.id}>
                    {l.name}{floorName ? ` — ${floorName}` : ''}
                  </option>
                );
              })}
            </select>
            <Button
              size="sm"
              onClick={onConnect}
              disabled={!connectTo || createEdge.isPending}
              className="gradient-teal text-primary-foreground"
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete "${location.name}"?`}
        description="All edges and patient mappings that reference this location will also be removed."
        onConfirm={onDelete}
        isLoading={remove.isPending}
      />

      {/* Use floorId so React doesn't complain about unused props if we ever add per-floor logic */}
      <span hidden>{floorId}</span>
    </div>
  );
}

/* ------------------------------- edge panel ------------------------------- */

function EdgePanel({
  venueId,
  edge,
  locations,
  setSelection,
}: {
  venueId: string;
  edge: NavigationEdge;
  locations: Location[];
  setSelection: (s: GraphSelection) => void;
}) {
  const [type, setType] = useState<EdgeCreateInput['type']>(edge.type);
  const [distanceM, setDistanceM] = useState(String(edge.distanceM));
  const [accessible, setAccessible] = useState(edge.accessible);
  const [landmark, setLandmark] = useState(edge.landmark ?? '');
  const [bidirectional, setBidirectional] = useState(edge.bidirectional);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setType(edge.type);
    setDistanceM(String(edge.distanceM));
    setAccessible(edge.accessible);
    setLandmark(edge.landmark ?? '');
    setBidirectional(edge.bidirectional);
  }, [edge.id, edge.type, edge.distanceM, edge.accessible, edge.landmark, edge.bidirectional]);

  const from = locations.find((l) => l.id === edge.fromLocationId);
  const to = locations.find((l) => l.id === edge.toLocationId);

  const update = useUpdateEdge(venueId);
  const remove = useDeleteEdge(venueId);

  const distNumber = Number(distanceM);
  const dirty =
    type !== edge.type ||
    distNumber !== edge.distanceM ||
    accessible !== edge.accessible ||
    (landmark || '') !== (edge.landmark ?? '') ||
    bidirectional !== edge.bidirectional;

  const onSave = async () => {
    if (!Number.isFinite(distNumber) || distNumber < 0) {
      toast.error('Distance must be a non-negative number');
      return;
    }
    try {
      await update.mutateAsync({
        id: edge.id,
        input: {
          type,
          distanceM: distNumber,
          accessible,
          landmark: landmark.trim() || undefined,
          bidirectional,
        },
      });
      toast.success('Edge updated');
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const onDelete = async () => {
    try {
      await remove.mutateAsync(edge.id);
      toast.success('Edge removed');
      setSelection(null);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <header>
        <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Edge
        </span>
        <h2 className="mt-1 text-base font-semibold">
          {from?.name ?? '?'} → {to?.name ?? '?'}
        </h2>
      </header>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="edge-type">Type</Label>
        <select
          id="edge-type"
          value={type}
          onChange={(e) => setType(e.target.value as EdgeCreateInput['type'])}
          className="h-11 rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {edgeTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="edge-distance">Distance (metres)</Label>
        <Input
          id="edge-distance"
          type="number"
          inputMode="decimal"
          min={0}
          value={distanceM}
          onChange={(e) => setDistanceM(e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="edge-landmark">Landmark (optional)</Label>
        <Input
          id="edge-landmark"
          value={landmark}
          placeholder="Past the reception desk"
          onChange={(e) => setLandmark(e.target.value)}
        />
      </div>

      <div className="flex items-center gap-2">
        <input
          id="edge-accessible"
          type="checkbox"
          checked={accessible}
          onChange={(e) => setAccessible(e.target.checked)}
          className="h-4 w-4 rounded border-input accent-primary"
        />
        <Label htmlFor="edge-accessible" className="cursor-pointer">
          Accessible (no stairs / step-free)
        </Label>
      </div>

      <div className="flex items-center gap-2">
        <input
          id="edge-bidi"
          type="checkbox"
          checked={bidirectional}
          onChange={(e) => setBidirectional(e.target.checked)}
          className="h-4 w-4 rounded border-input accent-primary"
        />
        <Label htmlFor="edge-bidi" className="cursor-pointer">
          Bidirectional
        </Label>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <Button
          size="sm"
          onClick={onSave}
          disabled={!dirty || update.isPending}
          className="gradient-teal text-primary-foreground"
        >
          {update.isPending ? 'Saving…' : 'Save'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setConfirmDelete(true)}
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Delete
        </Button>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this edge?"
        description="The two locations stay; only the connection between them is removed."
        onConfirm={onDelete}
        isLoading={remove.isPending}
      />
    </div>
  );
}
