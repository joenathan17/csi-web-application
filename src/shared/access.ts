export const ROLES = ['admin','logistics','approver','viewer'] as const;
export type Role = typeof ROLES[number];
export const PASSWORD_MIN_LENGTH=8;
export const PASSWORD_MAX_LENGTH=128;
export const USERNAME_PATTERN='[A-Za-z0-9][A-Za-z0-9._\\-]{2,31}';
export interface StaffUser { id:string; username:string; email:string; displayName:string; role:Role }
export type Permission = 'read'|'manage'|'settings'|'users'|'approve';
export const ROLE_PERMISSIONS:Record<Role,readonly Permission[]> = {
  admin:['read','manage','settings','users','approve'],logistics:['read','manage'],approver:['read','approve'],viewer:['read'],
};
/** How long a customer has to finish the form after entering the emailed code. */
export const VERIFIED_SESSION_HOURS=4;
