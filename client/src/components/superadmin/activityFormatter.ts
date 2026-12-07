// Maps an audit action key → the verb (and optional suffix) we'll
// render between the actor and the target name. Keep verbs in past tense
// so the sentence reads naturally: "Saurabh removed Ops Admin".
const ACTION_VERBS: Record<string, { verb: string; suffix?: string; noTarget?: boolean }> = {
  // Super-admin operator actions
  'superAdmin.create': { verb: 'added', suffix: 'as a super-admin' },
  'superAdmin.delete': { verb: 'removed super-admin' },

  // Tenant (hospital) lifecycle
  'tenant.create': { verb: 'onboarded hospital' },
  'tenant.suspend': { verb: 'suspended hospital' },
  'tenant.activate': { verb: 'reactivated hospital' },
  'tenant.update': { verb: 'updated hospital settings', noTarget: true },

  // Venue
  'venue.create': { verb: 'created venue' },
  'venue.update': { verb: 'updated venue' },
  'venue.delete': { verb: 'deleted venue' },

  // Floor
  'floor.create': { verb: 'added floor' },
  'floor.update': { verb: 'updated floor' },
  'floor.delete': { verb: 'deleted floor' },

  // Floor plan
  'floorPlan.register': { verb: 'uploaded floor plan' },
  'floorPlan.graph.save': { verb: 'edited floor plan graph' },
  'floorPlan.import': { verb: 'imported floor plan graph' },

  // Location
  'location.create': { verb: 'added location' },
  'location.update': { verb: 'updated location' },
  'location.delete': { verb: 'deleted location' },

  // Edges (no name on edges — they connect two locations)
  'edge.create': { verb: 'added a route edge', noTarget: true },
  'edge.update': { verb: 'updated a route edge', noTarget: true },
  'edge.delete': { verb: 'deleted a route edge', noTarget: true },

  // Destination mapping (keywords)
  'mapping.create': { verb: 'added destination keyword' },
  'mapping.bulkCreate': { verb: 'added destination keywords for' },
  'mapping.update': { verb: 'updated destination keyword' },
  'mapping.delete': { verb: 'deleted destination keyword' },

  // QR codes
  'qr.create': { verb: 'created QR code' },
  'qr.delete': { verb: 'deleted QR code' },

  // Hospital user management
  'user.create': { verb: 'added user' },
  'user.update': { verb: 'updated user' },
  'user.delete': { verb: 'removed user' },

  // Auth — target is the actor themselves; no target name to display
  'auth.login': { verb: 'signed in', noTarget: true },
  'auth.superadmin.login': { verb: 'signed in', noTarget: true },
  'auth.password.change': { verb: 'changed their password', noTarget: true },
  'auth.password.reset': { verb: 'reset their password', noTarget: true },
};

export interface ActionDescription {
  verb: string;
  suffix?: string;
  showTarget: boolean;
}

export function describeAction(action: string): ActionDescription {
  const entry = ACTION_VERBS[action];
  if (entry) {
    return {
      verb: entry.verb,
      suffix: entry.suffix,
      showTarget: !entry.noTarget,
    };
  }
  // Fallback — render the raw action key so unknown actions still appear
  // (we'd rather show "did foo.bar" than swallow the event silently).
  return { verb: action, showTarget: true };
}

// True for actions that should render with a destructive-style badge / accent.
export function isDestructiveAction(action: string): boolean {
  return (
    action.endsWith('.delete') ||
    action.endsWith('.suspend') ||
    action === 'superAdmin.delete'
  );
}
