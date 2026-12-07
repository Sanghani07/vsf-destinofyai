import { Schema, model } from 'mongoose';

const auditLogSchema = new Schema(
  {
    // Null when the actor is a super-admin acting platform-wide.
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', default: null, index: true },
    actorId: { type: Schema.Types.ObjectId, required: true },
    actorRole: { type: String, enum: ['admin', 'staff', 'super_admin'], required: true },
    action: { type: String, required: true, trim: true, maxlength: 80 },
    target: { type: String, trim: true, maxlength: 200 },
    ip: { type: String, trim: true, maxlength: 64 },
    userAgent: { type: String, trim: true, maxlength: 400 },
    metadata: { type: Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'auditLogs' },
);

auditLogSchema.index({ tenantId: 1, createdAt: -1 });

export const AuditLog = model('AuditLog', auditLogSchema);
