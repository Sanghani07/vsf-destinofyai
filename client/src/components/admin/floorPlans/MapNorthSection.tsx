import { useState } from 'react';
import { Compass } from 'lucide-react';
import { toast } from 'sonner';
import type { FloorPlan } from '@destinofy/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUpdateFloorPlanMeta } from '@/hooks/useFloorPlans';
import { useDeviceHeading } from '@/hooks/useDeviceHeading';
import { extractApiError } from '@/lib/api';

// "Map north" for a floor plan: the compass heading that "up" on the plan
// image points to. Patient live tracking needs it to tell whether someone is
// walking the right way. Two ways to set it:
//   1. type it (e.g. from the drawing's north arrow), or
//   2. stand in a straight corridor with a phone, say which way that corridor
//      runs on the plan, point the phone along it and tap Measure.

const RUNS: Array<{ label: string; planBearing: number }> = [
  { label: 'up (towards the top of the plan)', planBearing: 0 },
  { label: 'right', planBearing: 90 },
  { label: 'down', planBearing: 180 },
  { label: 'left', planBearing: 270 },
];

const norm = (d: number) => ((d % 360) + 360) % 360;

export function MapNorthSection({ plan }: { plan: FloorPlan }) {
  const [value, setValue] = useState(plan.planUpHeadingDeg != null ? String(Math.round(plan.planUpHeadingDeg)) : '');
  const [runs, setRuns] = useState(0);
  const updateMeta = useUpdateFloorPlanMeta(plan.floorId);
  const { heading, accuracyDeg, permissionState, requestPermission } = useDeviceHeading();

  const save = async (deg: number | null) => {
    try {
      await updateMeta.mutateAsync({ id: plan.id, input: { planUpHeadingDeg: deg } });
      toast.success(deg == null ? 'Map north cleared.' : `Map north saved: up on this plan = ${Math.round(deg)}° from north.`);
    } catch (err) {
      toast.error(extractApiError(err).message);
    }
  };

  const handleSave = () => {
    const d = parseFloat(value);
    if (value.trim() === '') return void save(null);
    if (isNaN(d) || d < 0 || d >= 360) {
      toast.error('Enter an angle from 0 to 359.');
      return;
    }
    void save(d);
  };

  const handleMeasure = async () => {
    if (heading == null) {
      const ok = await requestPermission();
      if (!ok) toast.error('Compass not available — use a phone over HTTPS and allow motion & orientation.');
      else toast.message('Compass started — point the phone along the corridor and tap Measure again.');
      return;
    }
    if (accuracyDeg != null && (accuracyDeg < 0 || accuracyDeg > 25)) {
      toast.error('Compass accuracy is poor here — move the phone in a figure-8 and try again away from metal.');
      return;
    }
    // Phone points along a corridor whose plan direction is `planBearing`:
    // heading = planUp + planBearing  →  planUp = heading − planBearing.
    const planUp = norm(heading - RUNS[runs]!.planBearing);
    setValue(String(Math.round(planUp)));
    await save(planUp);
  };

  return (
    <div className="rounded-lg border bg-secondary/40 p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <Compass className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs font-medium">Map north (for wrong-direction warnings)</span>
        {plan.planUpHeadingDeg != null && (
          <span className="ml-auto text-[11px] text-success">up = {Math.round(plan.planUpHeadingDeg)}°</span>
        )}
      </div>
      <p className="mb-3 text-[11px] text-muted-foreground">
        The compass heading that the <strong>top</strong> of this plan image points to (0 = north, 90 = east).
        If the drawing's north arrow points straight up, enter 0.
      </p>

      <div className="flex items-end gap-2">
        <div className="space-y-1">
          <Label className="text-[11px]">Up on plan (°)</Label>
          <Input type="number" min="0" max="359" step="1" placeholder="e.g. 0"
            value={value} onChange={(e) => setValue(e.target.value)} className="h-7 w-24 text-xs" />
        </div>
        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={handleSave} disabled={updateMeta.isPending}>
          Save
        </Button>
      </div>

      <div className="mt-3 border-t pt-3">
        <p className="mb-2 text-[11px] text-muted-foreground">
          Or measure it on site with a phone (open the admin over HTTPS on the phone): stand in a straight
          corridor, choose which way it runs on the plan, point the top of the phone along it, tap Measure.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <select value={runs} onChange={(e) => setRuns(Number(e.target.value))}
            className="h-7 rounded-md border bg-background px-2 text-xs">
            {RUNS.map((r, i) => <option key={r.planBearing} value={i}>Corridor runs {r.label}</option>)}
          </select>
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void handleMeasure()} disabled={updateMeta.isPending}>
            {heading == null ? 'Start compass' : 'Measure'}
          </Button>
          <span className="text-[11px] text-muted-foreground">
            {heading != null
              ? `Phone heading: ${Math.round(heading)}°${accuracyDeg != null && accuracyDeg >= 0 ? ` (±${Math.round(accuracyDeg)}°)` : ''}`
              : permissionState === 'denied' ? 'Compass permission denied' : 'Compass off'}
          </span>
        </div>
      </div>
    </div>
  );
}
