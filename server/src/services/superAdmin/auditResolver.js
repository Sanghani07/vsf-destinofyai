import { Types } from 'mongoose';
import { SuperAdmin } from '../../models/SuperAdmin.js';
import { Tenant } from '../../models/Tenant.js';
import { Venue } from '../../models/Venue.js';
import { Floor } from '../../models/Floor.js';
import { FloorPlan } from '../../models/FloorPlan.js';
import { Location } from '../../models/Location.js';
import { DestinationMapping } from '../../models/DestinationMapping.js';
import { QrCode } from '../../models/QrCode.js';
import { User } from '../../models/User.js';

// Maps an audit log's action *prefix* to the model that owns the target,
// plus the field that holds the human-readable name. The lookup uses
// `withDeleted: true` (no-op for models without the soft-delete plugin)
// so an entity removed AFTER its action was logged still surfaces by name.
const ACTION_TO_MODEL = [
  { prefix: 'superAdmin.', model: SuperAdmin, nameField: 'name' },
  { prefix: 'tenant.', model: Tenant, nameField: 'name' },
  { prefix: 'venue.', model: Venue, nameField: 'name' },
  { prefix: 'floor.', model: Floor, nameField: 'name' },
  { prefix: 'floorPlan.', model: FloorPlan, nameField: 'fileName' },
  { prefix: 'location.', model: Location, nameField: 'name' },
  { prefix: 'mapping.', model: DestinationMapping, nameField: 'keyword' },
  { prefix: 'qr.', model: QrCode, nameField: 'label' },
  { prefix: 'user.', model: User, nameField: 'name' },
];

// Some actions reference a different model than their prefix would imply.
// Example: `mapping.bulkCreate` records the *venue* id as the target, not
// any one mapping.
const ACTION_EXACT_OVERRIDES = {
  'mapping.bulkCreate': { model: Venue, nameField: 'name' },
};

function modelForAction(action) {
  if (ACTION_EXACT_OVERRIDES[action]) return ACTION_EXACT_OVERRIDES[action];
  for (const entry of ACTION_TO_MODEL) {
    if (action.startsWith(entry.prefix)) return entry;
  }
  return null;
}

/**
 * Takes an array of audit-log rows and attaches a resolved `targetName`
 * to each (string or null). Batched: one query per touched model, not
 * one per row.
 *
 * Logs whose `target` isn't a valid ObjectId (e.g. auth.password.reset
 * stores the email) get a fallback of metadata.name / metadata.keyword /
 * metadata.code if present.
 */
export async function resolveTargetNames(logs) {
  // Group target ids by model so we can batch-fetch each model once.
  const idsByModel = new Map(); // Model -> { nameField, ids: Set<string> }

  for (const log of logs) {
    if (!log.target || !Types.ObjectId.isValid(log.target)) continue;
    const entry = modelForAction(log.action);
    if (!entry) continue;
    const bucket = idsByModel.get(entry.model) ?? {
      nameField: entry.nameField,
      ids: new Set(),
    };
    bucket.ids.add(String(log.target));
    idsByModel.set(entry.model, bucket);
  }

  // Issue one find per model in parallel.
  const nameMap = new Map(); // `${modelName}:${id}` -> name string
  await Promise.all(
    [...idsByModel.entries()].map(async ([Model, { nameField, ids }]) => {
      const docs = await Model.find({
        _id: { $in: [...ids].map((s) => new Types.ObjectId(s)) },
      })
        .select(`_id ${nameField}`)
        .setOptions({ withDeleted: true })
        .lean();
      for (const doc of docs) {
        const name = doc[nameField];
        if (name) nameMap.set(`${Model.modelName}:${String(doc._id)}`, name);
      }
    }),
  );

  return logs.map((log) => {
    let targetName = null;
    if (log.target && Types.ObjectId.isValid(log.target)) {
      const entry = modelForAction(log.action);
      if (entry) {
        targetName =
          nameMap.get(`${entry.model.modelName}:${String(log.target)}`) ?? null;
      }
    }
    // Metadata fallback for cases where the entity was hard-deleted or
    // the action stored an email/string as target.
    if (!targetName && log.metadata && typeof log.metadata === 'object') {
      const m = log.metadata;
      targetName = m.name ?? m.keyword ?? m.code ?? m.email ?? null;
    }
    return { ...log, targetName };
  });
}
