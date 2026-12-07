import { Types } from 'mongoose';

// Mongoose `.lean()` skips schema transforms — it returns the raw BSON shape
// with `_id`/`__v`. Pipe lean results through this at the service boundary so
// controllers and clients only ever see `id`.
export function serialize(doc) {
  const { _id, __v, passwordHash, ...rest } = doc;
  void __v;
  void passwordHash;

  // Stringify any nested ObjectId fields (tenantId, venueId, etc.) so clients
  // get plain strings, not Buffer-shaped ids.
  for (const [key, value] of Object.entries(rest)) {
    if (value instanceof Types.ObjectId) {
      rest[key] = String(value);
    } else if (
      value &&
      typeof value === 'object' &&
      '_bsontype' in value &&
      value._bsontype === 'ObjectId'
    ) {
      rest[key] = String(value);
    }
  }
  return { id: String(_id), ...rest };
}

export function serializeMany(docs) {
  return docs.map((d) => serialize(d));
}
