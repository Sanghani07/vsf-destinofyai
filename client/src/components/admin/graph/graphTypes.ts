import type { Location, NavigationEdge } from '@destinofy/shared';

export type GraphSelection =
  | { kind: 'location'; id: string }
  | { kind: 'edge'; id: string }
  | null;

export interface GraphCanvasItems {
  locations: Location[];
  edges: NavigationEdge[];
}
