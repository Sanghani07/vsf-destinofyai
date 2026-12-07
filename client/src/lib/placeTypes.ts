import { eventPlaceTypes, locationTypes, type LocationType } from '@destinofy/shared';
import { useAuthStore } from '@/stores/authStore';
import { isEventTenant } from '@/lib/eventWorkspace';

// One definition of every place type: how it is named in pickers, the hint
// next to it, the example name, and its dot colour on the maps. Event
// workspaces (a festival on a campus) pick from their own list; hospitals
// keep theirs.

export interface PlaceTypeInfo {
  value: LocationType;
  label: string;
  hint: string;
  color: string;
  placeholder: string;
}

const INFO: Record<LocationType, Omit<PlaceTypeInfo, 'value'>> = {
  // ── Event / campus ──
  Circle: { label: 'Circle', hint: 'Roundabout, chowk, meeting point', color: '#f97316', placeholder: 'e.g. Main Circle, Fountain Circle' },
  Checkpoint: { label: 'Checkpoint', hint: 'Security, registration, help desk', color: '#ef4444', placeholder: 'e.g. Registration Desk, Security Check' },
  Block: { label: 'Block', hint: 'Building or bhawan', color: '#6366f1', placeholder: 'e.g. A Block, Tagore Bhawan' },
  Ground: { label: 'Ground', hint: 'Ground, court, lawn, park', color: '#22c55e', placeholder: 'e.g. Football Ground, Main Lawn' },
  Gate: { label: 'Gate', hint: 'Entry or exit gate', color: '#14b8a6', placeholder: 'e.g. Main Gate, Gate 2' },
  Office: { label: 'Office', hint: 'Admin or department office', color: '#3b82f6', placeholder: 'e.g. Admin Office, Event Office' },
  Classroom: { label: 'Classroom', hint: 'Class, lab, seminar hall', color: '#a855f7', placeholder: 'e.g. Room 101, Seminar Hall' },
  Other: { label: 'Other', hint: 'Anything else', color: '#eab308', placeholder: 'e.g. Food Court, Stage, Parking' },
  // ── Hospital ──
  Room: { label: 'Room / Department', hint: 'OPD, ICU, CT Scan, Pharmacy…', color: '#6366f1', placeholder: 'e.g. Operation Theatre, CT Scan, ICU' },
  Department: { label: 'Department', hint: 'Hospital department', color: '#6366f1', placeholder: 'e.g. Cardiology' },
  Service: { label: 'Service', hint: 'Billing, pharmacy, canteen…', color: '#6366f1', placeholder: 'e.g. Pharmacy' },
  Doctor: { label: 'Doctor', hint: "A doctor's cabin", color: '#6366f1', placeholder: 'e.g. Dr. Mehta' },
  Entrance: { label: 'Entrance', hint: 'Main entrance, emergency gate…', color: '#22c55e', placeholder: 'e.g. Main Entrance, Emergency Entry' },
  Lift: { label: 'Lift', hint: 'Elevator connecting floors', color: '#3b82f6', placeholder: 'e.g. Lift A, Central Lift' },
  Stairs: { label: 'Stairs / Ramp', hint: 'Staircase or ramp', color: '#a855f7', placeholder: 'e.g. Staircase 1, Emergency Stairs' },
  Ramp: { label: 'Ramp', hint: 'Wheelchair ramp', color: '#f59e0b', placeholder: 'e.g. Ramp near OPD' },
  Restroom: { label: 'Restroom', hint: 'Toilet / bathroom', color: '#6366f1', placeholder: 'e.g. Restroom, Ground Floor' },
  // ── Both ──
  Junction: { label: 'Corridor Junction', hint: 'Walkway intersection (no name needed)', color: '#94a3b8', placeholder: 'Leave blank or describe position' },
};

const HOSPITAL_PICKER: LocationType[] = ['Room', 'Entrance', 'Lift', 'Stairs', 'Junction', 'Restroom', 'Other'];
const HOSPITAL_ALL: LocationType[] = locationTypes.filter((t) => !(eventPlaceTypes as readonly string[]).includes(t) || t === 'Other');

export const placeTypeInfo = (t: LocationType): PlaceTypeInfo => ({ value: t, ...(INFO[t] ?? INFO.Other) });
export const placeTypeColor = (t: LocationType | string): string => INFO[t as LocationType]?.color ?? '#94a3b8';
export const placeTypeLabel = (t: LocationType | string): string => INFO[t as LocationType]?.label ?? String(t);

/** Types offered when placing a new location. */
export function pickerTypes(event: boolean): PlaceTypeInfo[] {
  return (event ? [...eventPlaceTypes] : HOSPITAL_PICKER).map(placeTypeInfo);
}

/**
 * Types offered when editing an existing location. `current` is always
 * included so older places (e.g. a hospital type on an event map) still show.
 */
export function editTypes(event: boolean, current?: LocationType): PlaceTypeInfo[] {
  const list: LocationType[] = event ? [...eventPlaceTypes] : HOSPITAL_ALL;
  if (current && !list.includes(current)) list.push(current);
  return list.map(placeTypeInfo);
}

/** Whether the signed-in organisation uses the event place types. */
export function useIsEventWorkspace(): boolean {
  return isEventTenant(useAuthStore((s) => s.tenant));
}
