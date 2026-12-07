import { Award, Camera, IdCard, MapPinned, Store, type LucideIcon } from 'lucide-react';
import { isEventTenantSlug } from '@destinofy/shared';

// The Vadodara Startup Festival organisation gets an event-planning admin
// instead of the hospital one: its dashboard and sidebar show only the
// options below. Every other organisation keeps the hospital admin.
// (The list of event organisations lives in @destinofy/shared, so the server agrees.)
export function isEventTenant(tenant: { slug: string } | null | undefined): boolean {
  return isEventTenantSlug(tenant?.slug);
}

export interface EventOption {
  /** URL segment for options that open /admin/event/:key. */
  key: string;
  title: string;
  body: string;
  icon: LucideIcon;
  href: string;
}

export const eventOptions: EventOption[] = [
  {
    key: 'location-guidance',
    title: 'Event location guidance',
    body: 'Map the festival venue and guide visitors to stages, stalls and halls with turn-by-turn directions.',
    icon: MapPinned,
    href: '/admin/venues',
  },
  {
    key: 'photography',
    title: 'Event photography',
    body: 'Upload the festival photos; visitors take a selfie and get every photo they appear in.',
    icon: Camera,
    href: '/admin/event/photography',
  },
  {
    key: 'id-card-qr',
    title: 'ID Card QR generated',
    body: 'Generate a QR code for every attendee, startup and volunteer ID card.',
    icon: IdCard,
    href: '/admin/event/id-card-qr',
  },
  {
    key: 'public-choice-award',
    title: 'Public choice startup award',
    body: 'Let visitors vote for their favourite startup and track the results.',
    icon: Award,
    href: '/admin/event/public-choice-award',
  },
  {
    key: 'stall-information',
    title: 'Stall information',
    body: 'List every stall with its startup, category and place on the floor.',
    icon: Store,
    href: '/admin/event/stall-information',
  },
];
