import { z } from 'zod';

export const userRoles = ['admin', 'staff'] as const;

const passwordRule = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password too long')
  .regex(/[a-z]/, 'Must contain a lowercase letter')
  .regex(/[A-Z]/, 'Must contain an uppercase letter')
  .regex(/[0-9]/, 'Must contain a number');

export const userCreateSchema = z.object({
  email: z.string().email().max(160).toLowerCase().trim(),
  name: z.string().min(2).max(120).trim(),
  role: z.enum(userRoles).default('admin'),
  password: passwordRule,
});
export type UserCreateInput = z.infer<typeof userCreateSchema>;

export const userUpdateSchema = z.object({
  name: z.string().min(2).max(120).trim().optional(),
  role: z.enum(userRoles).optional(),
  isActive: z.boolean().optional(),
});
export type UserUpdateInput = z.infer<typeof userUpdateSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(72),
  newPassword: passwordRule,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const tenantUpdateSchema = z.object({
  name: z.string().min(2).max(120).trim().optional(),
});
export type TenantUpdateInput = z.infer<typeof tenantUpdateSchema>;
