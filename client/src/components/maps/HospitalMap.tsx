import { useEffect, useState } from 'react';
import { GOOGLE_MAPS_KEY, googleMapsFailed, onGoogleAuthFailure } from '@/lib/googleMaps';
import { MAP_THEME } from '@/lib/mapTheme';
import { usePaperlessPlan } from '@/lib/planImage';
import { MapErrorBoundary } from './MapErrorBoundary';
import { PlanOnGoogleMap } from './PlanOnGoogleMap';
import { PlanOnMap, type MapProps } from './PlanOnMap';

const PLAN_LOOK = {
  floorFill: MAP_THEME.floorPlan.floorFill ?? '',
  floorOpacity: MAP_THEME.floorPlan.floorOpacity ?? 0.95,
  outlineColor: MAP_THEME.floorPlan.outlineColor ?? '',
};

/** True when the real Google Map is used (VITE_GOOGLE_MAPS_API_KEY is set). */
export const USES_GOOGLE_MAPS = Boolean(GOOGLE_MAPS_KEY);

// The hospital map with the floor plan fixed over the building: the real
// Google Map when a key is configured, otherwise the free MapLibre map.
// If Google refuses the key (no billing, daily quota used up…) or the Google
// map crashes, the free map takes over so patients always get a map.
export function HospitalMap(mapProps: MapProps) {
  const [googleDown, setGoogleDown] = useState(googleMapsFailed);
  const processed = usePaperlessPlan(mapProps.plan?.url, Boolean(MAP_THEME.floorPlan.paperless), PLAN_LOOK);
  const props: MapProps = mapProps.plan && processed
    ? { ...mapProps, plan: { ...mapProps.plan, url: processed.url, outline: processed.outline } }
    : mapProps;

  useEffect(() => {
    if (!USES_GOOGLE_MAPS) return;
    return onGoogleAuthFailure(() => setGoogleDown(true));
  }, []);

  if (!USES_GOOGLE_MAPS) return <PlanOnMap {...props} />;
  const free = (
    <div className="relative">
      <PlanOnMap {...props} />
      <p
        className="pointer-events-none absolute bottom-2 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-medium shadow"
        style={{ background: 'rgba(15,23,42,0.85)', color: '#cbd5e1' }}
      >
        Google Maps unavailable — showing the free map
      </p>
    </div>
  );
  if (googleDown) return free;
  return (
    <MapErrorBoundary fallback={free}>
      <PlanOnGoogleMap {...props} />
    </MapErrorBoundary>
  );
}
