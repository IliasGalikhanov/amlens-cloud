import type { Role } from '../../shared/api/types.ts';

// What each role may do, as the backend enforces it (backend/README.md).
// The interface hides what is not allowed; the backend still checks every call.

const rules = {
  blockAccount: ['admin', 'analyst'],
  unblockAccount: ['admin'],
  closeAccount: ['admin'],
  changeDailyLimit: ['admin'],
  decideTransaction: ['admin', 'analyst'],
  editRules: ['admin'],
  viewMonitoring: ['admin'],
} satisfies Record<string, Role[]>;

export type Action = keyof typeof rules;

export function can(role: Role | undefined, action: Action) {
  return role !== undefined && (rules[action] as Role[]).includes(role);
}
