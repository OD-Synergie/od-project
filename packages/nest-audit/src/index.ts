export { AuditModule } from './audit.module';
export { AuditService, normalizeIp } from './audit.service';
export { LoginTracker, type LoginTrackingArgs } from './login-tracker.service';
export { SecurityNotifier } from './security-notifier.service';
export { UserNewDeviceHandler } from './handlers/user-new-device.handler';
export { UserSecurityNoticeHandler } from './handlers/user-security-notice.handler';
export {
  AuditAction,
  DEFAULT_AUDIT_RETENTION_DAYS,
  NEW_DEVICE_ALERT_COOLDOWN_MS,
  OutboxEventType,
  SecurityNoticeKind,
  type SecurityNoticeKindType,
  type UserSecurityNoticePayload,
  type TrackedUser,
  type UserNewDeviceLoginPayload,
  type AuditActionType,
  type AuditEntry,
  type AuditModuleOptions,
  type AuditSource,
} from './audit.types';
