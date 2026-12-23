import { Badge } from '../../components/ui';
import type { AdminUser } from './types';

export function UserStatusBadge({ user }: { user: AdminUser }) {
  if (user.deletedAt) return <Badge tone="gray">Deleted</Badge>;
  if (!user.isActive) return <Badge tone="red">Inactive</Badge>;
  if (user.lockedUntil) return <Badge tone="amber">Locked</Badge>;
  return <Badge tone="green">Active</Badge>;
}
