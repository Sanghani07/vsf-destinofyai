import { tenantIdOrThrow } from '../middleware/injectTenant.js';
import { recordAudit } from '../services/audit.js';
import {
  createUser,
  deleteUser,
  listUsers,
  updateUser,
} from '../services/users/userService.js';

export async function listUsersHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const users = await listUsers(tenantId);
  res.json({ users });
}

export async function createUserHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const user = await createUser(tenantId, req.body);
  recordAudit(req, 'user.create', user.id, { email: user.email, role: user.role });
  res.status(201).json({ user });
}

export async function updateUserHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  const user = await updateUser(tenantId, req.auth.userId, req.params.id, req.body);
  recordAudit(req, 'user.update', user.id);
  res.json({ user });
}

export async function deleteUserHandler(req, res) {
  const tenantId = tenantIdOrThrow(req);
  await deleteUser(tenantId, req.auth.userId, req.params.id);
  recordAudit(req, 'user.delete', req.params.id);
  res.status(204).end();
}
