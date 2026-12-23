import type { RoleCode } from '@bbms/shared';

export interface AdminUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: RoleCode;
  roleLabel: string;
  hospitalId: number | null;
  hospitalName: string | null;
  designation: string | null;
  isActive: boolean;
  emailVerified: boolean;
  lockedUntil: string | null;
  failedLoginCount: number;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
