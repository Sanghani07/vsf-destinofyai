import { useState, type ReactNode } from 'react';
import { Box, Building2, Gamepad2, Globe2 } from 'lucide-react';
import type { RouteFloor } from '@destinofy/shared';
import { usePublicVenue, useVenueWorld } from '@/hooks/usePublicNav';
import { HospitalMap, USES_GOOGLE_MAPS } from '@/components/maps/HospitalMap';
import { MapErrorBoundary } from '@/components/maps/MapErrorBoundary';
import { MAP_THEME } from '@/lib/mapTheme';
import { Live3DMap } from '@/components/maps/Live3DMap';
import { GameCity } from '@/components/maps/city/GameCity';
import { PlanWorld3D } from '@/components/maps/city/PlanWorld3D';
import { planToLatLng } from '@/lib/geo';
import type { PlanPlacement, PlanPoint } from '@/components/maps/PlanOnMap';

// Patient map with a view switcher:
//   3D City    — game-style 3D world of the real campus (default; no key).
//   Satellite 3D — Google Photorealistic 3D of the real campus, 360° orbit tour,
//                route / pins / campus volumes on the real buildings (key only).
//   Map        — one map with the floor plan fixed over the building and the
//                route on it: the real Google Map (with a key) or the free
//                MapLibre map.
//   3D Indoor  — the indoor route map on its own.

type View = 'city' | 'live' | 'map' | 'indoor';

const PV = MAP_THEME.patientViews;
// 3D or 2D, kept while the visitor moves between the start and route screens
// (each has its own map).
let rememberedFlat = false;
const VIEWS: Array<{ id: View; label: string; icon: ReactNode }> = [
  ...(PV.city ? [{ id: 'city' as const, label: '3D City', icon: <Gamepad2 className="h-3.5 w-3.5" /> }] : []),
  { id: 'map', label: PV.city || PV.satellite3d ? 'Floor Map' : 'Map', icon: <Globe2 className="h-3.5 w-3.5" /> },
  { id: 'indoor', label: '3D Indoor', icon: <Box className="h-3.5 w-3.5" /> },
  ...(USES_GOOGLE_MAPS && PV.satellite3d ? [{ id: 'live' as const, label: 'Satellite 3D', icon: <Building2 className="h-3.5 w-3.5" /> }] : []),
];

/** The plan's placement on the map, when the admin has set one. */
export function placementOf(floor: RouteFloor | undefined): PlanPlacement | null {
  if (!floor?.planUrl || floor.geoLat == null || floor.geoLng == null) return null;
  if (!floor.widthMeters || !floor.heightMeters) return null;
  return {
    url: floor.planUrl,
    lat: floor.geoLat,
    lng: floor.geoLng,
    widthM: floor.widthMeters,
    heightM: floor.heightMeters,
    headingDeg: floor.planUpHeadingDeg ?? 0,
  };
}

export interface MapOverlayData {
  floor: RouteFloor;
  route?: PlanPoint[];
  origin?: PlanPoint | null;
  destination?: PlanPoint | null;
  live?: PlanPoint | null;
}

export function VenueMapViews({
  venueId,
  fullscreen,
  overlay,
  children,
}: {
  venueId: string | undefined;
  /** Fill the parent's height (fullscreen overlay) instead of a fixed height. */
  fullscreen?: boolean;
  /** What to draw on the map (floor plan, route, markers). */
  overlay?: MapOverlayData;
  /** The indoor route map. */
  children: ReactNode;
}) {
  const venue = usePublicVenue(venueId).data;
  const world = useVenueWorld(PV.models3d ? venueId : undefined).data ?? null;
  const placement = placementOf(overlay?.floor);
  const venuePin = venue?.lat != null && venue?.lng != null ? { lat: venue.lat, lng: venue.lng } : null;
  const mapCenter = placement ?? venuePin;

  // Lead with the combined map once the plan is placed; until then the
  // indoor map is the more useful default.
  const [picked, setPicked] = useState<View | null>(null);
  // With a placed plan the Map tab opens as the 3D model of the plan; 2D is
  // the flat plan (cropped Google map).
  const [flat, setFlatState] = useState(rememberedFlat);
  const setFlat = (v: boolean) => {
    rememberedFlat = v;
    setFlatState(v);
  };
  const available = (v: View) => v === 'indoor' || Boolean(mapCenter);
  const preferred: View = PV.city && mapCenter ? 'city' : placement || (PV.campusOnMap && venue?.campusFeatures?.length) ? 'map' : 'indoor';
  const shown: View = picked && available(picked) ? picked : preferred;
  const height = fullscreen ? '100%' : 420;
  // The Map tab gets more room so the floor plan on the hospital reads clearly.
  const mapHeight = fullscreen ? '100%' : 'min(70vh, 640px)';

  return (
    <div className={fullscreen ? 'flex h-full min-h-0 flex-col gap-2' : 'flex flex-col gap-2'}>
      <div
        role="tablist"
        aria-label="Map view"
        className="flex shrink-0 gap-1 overflow-x-auto rounded-xl border p-1"
        style={{ background: 'rgba(15,32,64,0.6)', borderColor: 'rgba(51,65,85,0.6)' }}
      >
        {VIEWS.map((v) => {
          const disabled = !available(v.id);
          return (
            <button
              key={v.id}
              role="tab"
              aria-selected={shown === v.id}
              disabled={disabled}
              title={disabled ? 'The hospital has not set its map location yet' : undefined}
              onClick={() => setPicked(v.id)}
              className="flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40"
              style={shown === v.id ? { background: '#14b8a6', color: '#fff' } : { color: '#94a3b8' }}
            >
              {v.icon}
              {v.label}
            </button>
          );
        })}
      </div>

      {shown === 'indoor' && <div className={fullscreen ? 'min-h-0 flex-1' : undefined}>{children}</div>}

      {shown === 'city' && mapCenter && (
        <div className={fullscreen ? 'min-h-0 flex-1' : undefined}>
          <GameCity
            venueId={venueId}
            center={venuePin ?? mapCenter}
            hospitalAt={placement ? { lat: placement.lat, lng: placement.lng } : null}
            route={placement ? (overlay?.route ?? []).map((p) => planToLatLng(placement, p.x, p.y)) : undefined}
            you={placement && overlay?.origin ? planToLatLng(placement, overlay.origin.x, overlay.origin.y) : null}
            dest={placement && overlay?.destination ? planToLatLng(placement, overlay.destination.x, overlay.destination.y) : null}
            campus={venue?.campusFeatures}
            height={height}
          />
        </div>
      )}

      {shown === 'live' && mapCenter && (
        <div className={fullscreen ? 'min-h-0 flex-1' : undefined}>
          <Live3DMap
            center={mapCenter}
            plan={placement}
            route={overlay?.route}
            origin={overlay?.origin}
            destination={overlay?.destination}
            campus={venue?.campusFeatures}
            height={height}
          />
        </div>
      )}

      {shown === 'map' && mapCenter && (
        <div className={fullscreen ? 'flex min-h-0 flex-1 flex-col gap-2' : 'flex flex-col gap-2'}>
          <div className={fullscreen ? 'relative min-h-0 flex-1' : 'relative'}>
            {placement && (
              <div className="absolute left-2 top-2 z-10 flex gap-0.5 rounded-lg p-0.5 shadow-lg" style={{ background: 'rgba(15,32,64,0.88)' }}>
                {([['3D', false], ['2D', true]] as const).map(([label, isFlat]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setFlat(isFlat)}
                    aria-pressed={flat === isFlat}
                    className="rounded-md px-3 py-1 text-xs font-bold"
                    style={flat === isFlat ? { background: '#14b8a6', color: '#fff' } : { color: '#cbd5e1' }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {placement && !flat ? (
              <MapErrorBoundary fallback={<p className="p-6 text-center text-sm" style={{ color: '#94a3b8' }}>The 3D map couldn't load — tap 2D.</p>}>
                <PlanWorld3D
                  venueId={venueId}
                  floorId={overlay?.floor.id}
                  plan={placement}
                  route={overlay?.route}
                  origin={overlay?.origin}
                  destination={overlay?.destination}
                  live={overlay?.live}
                  height={mapHeight}
                />
              </MapErrorBoundary>
            ) : (
            <MapErrorBoundary
              fallback={
                <div
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border p-6 text-center text-sm"
                  style={{ height, borderColor: 'rgba(51,65,85,0.6)', color: '#94a3b8' }}
                >
                  <p>The outdoor map couldn't load right now.</p>
                  <button
                    onClick={() => setPicked('indoor')}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                    style={{ background: '#14b8a6', color: '#fff' }}
                  >
                    Open the indoor map
                  </button>
                </div>
              }
            >
              <HospitalMap
                center={mapCenter}
                plan={placement}
                route={overlay?.route}
                origin={overlay?.origin}
                destination={overlay?.destination}
                live={overlay?.live}
                // Only the plan's square is shown: the city around it (and
                // the 3D models of it) would just distract from the route.
                cropToPlan={Boolean(placement)}
                campus={PV.campusOnMap && !placement ? venue?.campusFeatures : undefined}
                world={PV.models3d && !placement ? world : null}
                initialTilt={placement ? 0 : MAP_THEME.googleMap.patientTilt}
                height={mapHeight}
              />
            </MapErrorBoundary>
            )}
          </div>
          {!placement && (
            <p className="text-center text-xs" style={{ color: '#94a3b8' }}>
              This floor isn't placed on the map yet — the hospital can do it under
              Floor plans → <strong>Place on map</strong>.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
