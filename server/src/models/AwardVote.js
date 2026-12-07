import { Schema, model } from 'mongoose';

// One visitor's People's Choice vote: their top 3 startups. One vote per
// signed-in visitor (enforced by a unique index).
const awardVoteSchema = new Schema(
  {
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    startupIds: { type: [Schema.Types.ObjectId], ref: 'AwardStartup', required: true },
    visitorId: { type: Schema.Types.ObjectId, ref: 'Visitor', required: true },
    ip: { type: String, maxlength: 64 },
  },
  { timestamps: true, collection: 'awardVotes' },
);

awardVoteSchema.index({ tenantId: 1, visitorId: 1 }, { unique: true });

export const AwardVote = model('AwardVote', awardVoteSchema);
