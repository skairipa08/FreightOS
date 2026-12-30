import {
  acknowledgementSchema, accountProfileSchema, invitationInput, invitationsSchema, membersSchema, organizationProfileSchema,
  sessionsSchema, type AccountProfileInput, type ChangePassword, type InvitationInput, type MailRequest,
  type OrganizationProfileInput, type Locale, type Registration, type ResetPassword, type RoleInput,
} from '@freightos/contracts';
import { request } from '@/features/private-workspace/api-client';

const account = '/account';
const org = '/organization-management';
export const accountApi = {
  profile: (signal?: AbortSignal, locale?: Locale) => request(account, accountProfileSchema, { signal, locale }),
  update: (body: AccountProfileInput) => request(account, accountProfileSchema, { method: 'PATCH', body }),
  register: (body: Registration) => request(account + '/register', acknowledgementSchema, { method: 'POST', body }),
  requestVerification: (body: MailRequest) => request(account + '/verify/request', acknowledgementSchema, { method: 'POST', body }),
  verify: (token: string) => request(account + '/verify', acknowledgementSchema, { method: 'POST', body: { token } }),
  forgot: (body: MailRequest) => request(account + '/password/forgot', acknowledgementSchema, { method: 'POST', body }),
  reset: (body: ResetPassword) => request(account + '/password/reset', acknowledgementSchema, { method: 'POST', body }),
  change: (body: ChangePassword) => request(account + '/password/change', acknowledgementSchema, { method: 'POST', body }),
  sessions: (signal?: AbortSignal) => request(account + '/sessions', sessionsSchema, { signal }),
  revokeOthers: (proof?: { currentPassword: string; code: string }) => request(account + '/sessions/revoke-others', acknowledgementSchema, { method: 'POST', body: proof ?? {} }),
  createOrganization: (body: OrganizationProfileInput) => request(org, organizationProfileSchema, { method: 'POST', body }),
  organization: (organizationId: string, signal?: AbortSignal) => request(org + '/profile', organizationProfileSchema, { organizationId, signal }),
  updateOrganization: (organizationId: string, body: OrganizationProfileInput) => request(org + '/profile', organizationProfileSchema, { method: 'PATCH', body, organizationId }),
  members: (organizationId: string, signal?: AbortSignal) => request(org + '/team', membersSchema, { organizationId, signal }),
  invitations: (organizationId: string, signal?: AbortSignal) => request(org + '/invitations', invitationsSchema, { organizationId, signal }),
  invite: (organizationId: string, body: InvitationInput) => request(org + '/invitations', acknowledgementSchema, {
    organizationId, method: 'POST', body: invitationInput.parse(body),
  }),
  accept: (token: string) => request(org + '/invitations/accept', acknowledgementSchema, { method: 'POST', body: { token } }),
  resend: (organizationId: string, id: string) => request(org + '/invitations/' + id + '/resend', acknowledgementSchema, { organizationId, method: 'POST', body: {} }),
  revoke: (organizationId: string, id: string) => request(org + '/invitations/' + id + '/revoke', acknowledgementSchema, { organizationId, method: 'POST', body: {} }),
  role: (organizationId: string, id: string, body: RoleInput) => request(org + '/team/' + id, acknowledgementSchema, { organizationId, method: 'PATCH', body }),
  remove: (organizationId: string, id: string) => request(org + '/team/' + id + '/remove', acknowledgementSchema, { organizationId, method: 'POST', body: {} }),
};
