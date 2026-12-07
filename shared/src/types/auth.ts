export type UserRole = 'admin' | 'staff';

export interface AuthUser {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  forcePasswordChange?: boolean;
}

export interface SuperAdminUser {
  id: string;
  email: string;
  name: string;
  isSuperAdmin: true;
  forcePasswordChange?: boolean;
  // True only for the seeded primary super-admin. Used by the UI to
  // gate the "Remove" buttons on other super-admin rows.
  isPrimary?: boolean;
}

export interface AuthMeResponse {
  user: AuthUser | SuperAdminUser;
  tenant?: {
    id: string;
    name: string;
    slug: string;
  };
}
