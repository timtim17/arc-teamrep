import type { AuditEvent } from './types';

export function logAuditEvent(event: Omit<AuditEvent, 'timestamp'>): AuditEvent {
  const fullEvent: AuditEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };

  console.log(JSON.stringify({ level: 'AUDIT', ...fullEvent }));
  return fullEvent;
}
