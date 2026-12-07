// Soft-delete plugin: adds isDeleted / deletedAt / deletedBy fields and
// hides flagged docs from every read by default. Pass { withDeleted: true }
// to a query (or .setOptions({ withDeleted: true })) to bypass — used by
// super-admin endpoints that need to see the full history.
//
// The plugin only affects the schemas that opt in (we apply it explicitly
// per model). It doesn't touch Tenant, SuperAdmin, AuditLog, etc.

import { Schema, Types } from 'mongoose';

function injectFilter(query) {
  if (query.getOptions().withDeleted) return;
  const filter = query.getFilter();
  // If the caller already mentions isDeleted (e.g. listing trashed items),
  // respect that — don't double up.
  if (Object.prototype.hasOwnProperty.call(filter, 'isDeleted')) return;
  query.where({ isDeleted: { $ne: true } });
}

export function softDeletePlugin(schema) {
  schema.add({
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date },
    deletedBy: { type: Schema.Types.ObjectId },
  });

  // Cover every Mongoose read path. updateOne / updateMany / deleteOne /
  // deleteMany are intentionally NOT filtered — explicit mutations should
  // affect what they reference, including soft-deleted rows.
  const readHooks = [
    'find',
    'findOne',
    'findOneAndUpdate',
    'count',
    'countDocuments',
    'estimatedDocumentCount',
    'distinct',
  ];
  for (const hook of readHooks) {
    schema.pre(hook, function () {
      injectFilter(this);
    });
  }

  // Aggregations bypass query hooks — inject a $match stage at the front
  // unless withDeleted is set via aggregate.options.
  schema.pre('aggregate', function () {
    if (this.options?.withDeleted) return;
    const first = this.pipeline()[0];
    // If the user has already filtered by isDeleted explicitly, leave it.
    if (first?.$match && Object.prototype.hasOwnProperty.call(first.$match, 'isDeleted')) {
      return;
    }
    this.pipeline().unshift({ $match: { isDeleted: { $ne: true } } });
  });

  // Helper for services: soft-delete by id with the actor recorded.
  schema.statics.softDeleteById = async function (id, deletedBy) {
    const _id = typeof id === 'string' ? new Types.ObjectId(id) : id;
    return this.updateOne(
      { _id, isDeleted: { $ne: true } },
      {
        $set: {
          isDeleted: true,
          deletedAt: new Date(),
          deletedBy: deletedBy ? new Types.ObjectId(String(deletedBy)) : undefined,
        },
      },
    );
  };

  // Cascade-friendly: mark every doc matching a filter as deleted.
  schema.statics.softDeleteMany = async function (filter, deletedBy) {
    return this.updateMany(
      { ...filter, isDeleted: { $ne: true } },
      {
        $set: {
          isDeleted: true,
          deletedAt: new Date(),
          deletedBy: deletedBy ? new Types.ObjectId(String(deletedBy)) : undefined,
        },
      },
    );
  };
}
