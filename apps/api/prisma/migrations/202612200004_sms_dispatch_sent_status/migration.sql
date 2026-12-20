-- Additive enum extension for real SMS provider dispatch (Netgsm / Twilio).
ALTER TYPE "SmsDispatchStatus" ADD VALUE IF NOT EXISTS 'SENT';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SMS_DISPATCH_BLOCKED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SMS_SENT';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SMS_DISPATCH_FAILED';
