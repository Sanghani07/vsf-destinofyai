import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import { createUploadSignature } from '../services/floorPlan/uploadService.js';
import {
  getFloorPlan,
  listFloorPlansForFloor,
  registerFloorPlan,
  saveFloorPlanGraph,
  updateFloorPlanMeta,
} from '../services/floorPlan/floorPlanService.js';
import { importExtractedGraph } from '../services/floorPlan/importService.js';

export async function uploadSignatureHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const result = await createUploadSignature(tenantId, req.body.floorId);
  res.json(result);
}

export async function registerFloorPlanHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const plan = await registerFloorPlan(tenantId, req.params.floorId, req.body);
  recordAudit(req, 'floorPlan.register', plan.id, { fileName: plan.fileName });
  res.status(201).json({ floorPlan: plan });
}

export async function getFloorPlanHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const plan = await getFloorPlan(tenantId, req.params.id);
  res.json({ floorPlan: plan });
}

export async function listFloorPlansHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const plans = await listFloorPlansForFloor(tenantId, req.params.floorId);
  res.json({ floorPlans: plans });
}

export async function getFloorPlanGraphHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const plan = await getFloorPlan(tenantId, req.params.id);
  res.json({
    aiStatus: plan.aiStatus,
    aiError: plan.aiError,
    navigationGraph: plan.navigationGraph ?? null,
  });
}

export async function saveFloorPlanGraphHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const plan = await saveFloorPlanGraph(
    tenantId,
    req.params.id,
    req.body.navigationGraph,
    req.body.approve === true,
  );
  recordAudit(req, 'floorPlan.graph.save', plan.id, {
    approve: Boolean(req.body.approve),
  });
  res.json({ floorPlan: plan });
}

export async function updateFloorPlanMetaHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const plan = await updateFloorPlanMeta(tenantId, req.params.id, req.body);
  recordAudit(req, 'floorPlan.meta.update', plan.id, {
    widthMeters: plan.widthMeters,
    heightMeters: plan.heightMeters,
  });
  res.json({ floorPlan: plan });
}

export async function importGraphHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const result = await importExtractedGraph(tenantId, req.params.id);
  recordAudit(req, 'floorPlan.import', req.params.id, { ...result });
  res.status(result.alreadyImported ? 200 : 201).json(result);
}
