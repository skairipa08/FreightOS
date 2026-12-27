import { signal } from './marketplace-integrity';
import { fresh, platformAdmin, requireDualApproval } from './trust-security';
import { Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import {
  acknowledgementSchema, idSchema, invitationInput, invitationsSchema, membersSchema, organizationProfileInput,
  organizationProfileSchema, roleInput, tokenSchema,
  type InvitationInput, type OrganizationProfileInput, type RoleInput, type TokenInput,
} from '@freightos/contracts';
import { Prisma, type OrganizationInvitation, type Role, type Organization } from '@prisma/client';
import { createToken, tokenDigest } from './account-tokens';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthModule, SessionGuard } from './auth';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';
import { LocalMail, LocalMailModule } from './local-mail';
import { Memberships, MembershipsModule } from './memberships';
import { Contract } from './openapi';

const acknowledged = { status: 'accepted' } as const;

function serializeOrganization(organization: Organization) {
  const { businessVerifiedAt, createdAt, updatedAt, ...profile } = organization;
  void createdAt;
  void updatedAt;
  return { ...profile, businessVerified: Boolean(businessVerifiedAt) };
}

function serializeInvitation(invitation: OrganizationInvitation) {
  const { id, email, role, expiresAt, acceptedAt, revokedAt } = invitation;
  const state = acceptedAt ? 'ACCEPTED' : revokedAt ? 'REVOKED' : expiresAt <= new Date() ? 'EXPIRED' : 'PENDING';
  return { id, email, role, expiresAt: expiresAt.toISOString(), state };
}

function canManage(actor: Role, target: Role) {
  return target !== 'OWNER' && (actor === 'OWNER' || (actor === 'ADMIN' && ['ACCOUNTANT', 'DISPATCHER', 'DRIVER', 'VIEWER'].includes(target)));
}

@Injectable()
class OrganizationManagement {
  constructor(private readonly db: Database, private readonly memberships: Memberships,
    private readonly mail: LocalMail, private readonly audit: AuditLogs) {}

  private async write<T>(request: ApiRequest, run: (tx: Prisma.TransactionClient) => Promise<T>) {
    try {
      return await this.db.$transaction(run, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (error instanceof ForbiddenException || error instanceof NotFoundException) await this.audit.denied(request);
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException();
      throw error;
    }
  }

  private async driverBinding(tx: Prisma.TransactionClient, organizationId: string, email: string) {
    const matches = await tx.driver.findMany({
      where: { organizationId, archivedAt: null, workEmail: { equals: email, mode: 'insensitive' } },
      select: { id: true }, take: 2,
    });
    if (matches.length !== 1) throw new ConflictException({ code: 'DRIVER_EMAIL_MATCH_REQUIRED' });
    return matches[0].id;
  }

  private async actor(tx: Prisma.TransactionClient, request: ApiRequest) {
    const result = await tx.session.findUnique({
      where: { id: request.session!.id, revokedAt: null, expiresAt: { gt: new Date() },
        user: { disabledAt: null, emailVerifiedAt: { not: null } } },
      select: { user: { select: { id: true, email: true } } },
    });
    if (!result) throw new ForbiddenException();
    return result.user;
  }

  private async access(tx: Prisma.TransactionClient, request: ApiRequest, permission: 'team' | 'settings') {
    const { id } = await this.actor(tx, request);
    const { organizationId } = request.scope!;
    const role = await this.memberships.role(id, organizationId, tx);
    if (!role) throw new NotFoundException();
    if (!permits(role, permission)) throw new ForbiddenException();
    return { organizationId, role };
  }

  create(request: ApiRequest, input: OrganizationProfileInput) {
    return this.write(request, async tx => {
      const { id, email } = await this.actor(tx, request);
      if (process.env.NODE_ENV === 'production' || process.env.PILOT_INVITE_ONLY === 'true') {
        const invited = (process.env.PILOT_OWNER_EMAILS ?? '').split(',')
          .map(value => value.trim().toLowerCase());
        if (!invited.includes(email.toLowerCase())) {
          throw new ForbiddenException({ code: 'PILOT_INVITATION_REQUIRED', message: 'Şirket kurulumu için pilot daveti gerekli.' });
        }
        if (await tx.organizationMembership.findFirst({ where: { userId: id, role: 'OWNER' } })) {
          throw new ConflictException({ code: 'PILOT_COMPANY_EXISTS', message: 'Bu pilot hesabında zaten bir şirket var.' });
        }
      }
      const org = await tx.organization.create({
        data: { ...input, memberships: { create: { userId: id, role: 'OWNER' } } },
      });
      await this.audit.record(request, 'ORGANIZATION_CREATED', { organizationId: org.id, resourceId: org.id }, tx);
      return serializeOrganization(org);
    });
  }

  async details(request: ApiRequest) {
    const { userId, organizationId } = request.scope!;
    const org = await this.db.organization.findFirst({
      where: { id: organizationId, memberships: { some: { userId } } },
    });
    if (!org) { await this.audit.denied(request); throw new NotFoundException(); }
    return serializeOrganization(org);
  }

  update(request: ApiRequest, input: OrganizationProfileInput) {
    return this.write(request, async tx => {
      const { organizationId } = await this.access(tx, request, 'settings');
      const current=await tx.organization.findUniqueOrThrow({where:{id:organizationId}});
      const identityChanged=input.name!==current.name ||
        [...input.activities].sort().join() !== [...current.activities].sort().join() ||
        input.country!==current.country||input.legalName!==current.legalName||
        (input.registrationNumber!==undefined&&input.registrationNumber!==current.registrationNumber);
      if (identityChanged && (current.marketplacePilot || current.businessVerifiedAt)) {
        if (!await fresh(tx, request)) throw new ForbiddenException({ code: 'MFA_REQUIRED', message: 'Güncel doğrulama gerekli.' });
        await signal(tx, request, this.audit, 'IDENTITY_CHANGED');
      }
      const org = await tx.organization.update({ where: { id: organizationId }, data: {...input,...(identityChanged&&{businessVerifiedAt:null})} });
      await this.audit.record(request, 'ORGANIZATION_UPDATED', { resourceId: org.id }, tx);
      return serializeOrganization(org);
    });
  }

  async team(request: ApiRequest) {
    const { organizationId, userId } = request.scope!;
    const rows = await this.db.organizationMembership.findMany({
      where: { organizationId, organization: { memberships: { some: { userId, role: { in: ['OWNER', 'ADMIN'] } } } } },
      select: { user: { select: { id: true, firstName: true, lastName: true, email: true } }, role: true },
      take: 100, orderBy: [{ role: 'asc' }, { userId: 'asc' }],
    });
    return rows.map(({ user, role }) => ({ userId: user.id, firstName: user.firstName, lastName: user.lastName, email: user.email, role }));
  }

  async invitations(request: ApiRequest) {
    const { organizationId, userId } = request.scope!;
    const rows = await this.db.organizationInvitation.findMany({
      where: { organizationId, organization: { memberships: { some: { userId, role: { in: ['OWNER', 'ADMIN'] } } } } },
      take: 100, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(serializeInvitation);
  }

  async invite(request: ApiRequest, input: InvitationInput, resendId?: string) {
    await this.mail.ready();
    const { token, ...record } = createToken(72 * 60);
    const created = await this.write(request, async tx => {
      const { organizationId, role } = await this.access(tx, request, 'team');
      const existing = resendId
        ? await tx.organizationInvitation.findFirst({ where: { id: resendId, organizationId } })
        : await tx.organizationInvitation.findUnique({ where: { organizationId_email: { organizationId, email: input.email } } });
      if (resendId && (!existing || existing.acceptedAt || existing.revokedAt)) throw new NotFoundException();
      const desired = resendId && existing ? { email: existing.email, role: existing.role, locale: existing.locale } : input;
      if (!canManage(role, desired.role) || (existing && !canManage(role, existing.role))) throw new ForbiddenException();
      if (existing && (resendId ? Date.now() - existing.updatedAt.getTime() < 60_000
        : !existing.acceptedAt && !existing.revokedAt && existing.expiresAt > new Date())) throw new ConflictException();
      const member = await tx.organizationMembership.findFirst({ where: { organizationId, user: { email: desired.email } } });
      if (member) throw new ConflictException();
      if (desired.role === 'ADMIN') {
        const person = await tx.user.findUnique({where:{email:desired.email},select:{id:true}});
        if (person && platformAdmin(person.id)) {
          await requireDualApproval(tx, request, 'admin-invite', { email: desired.email }, person.id);
          // Bind this grant to a single invitation and recipient, including on resend.
          await tx.securityEvent.create({
            data: {
              actorId: request.session!.userId, userId: person.id, organizationId,
              kind: 'ADMIN_INVITED', reference: tokenDigest(record.tokenHash),
            },
          });
        }
      }
      if (desired.role === 'DRIVER') await this.driverBinding(tx, organizationId, desired.email);
      const invitation = existing
        ? await tx.organizationInvitation.update({
          where: { id: existing.id, organizationId },
          data: { ...desired, ...record, acceptedAt: null, revokedAt: null },
        })
        : await tx.organizationInvitation.create({ data: { organizationId, ...desired, ...record } });
      await this.audit.record(request, resendId ? 'INVITATION_RESENT' : 'INVITATION_CREATED', { resourceId: invitation.id }, tx);
      return invitation;
    });
    await this.mail.send('invite', created.email, created.locale, token);
    return acknowledged;
  }

  async resend(request: ApiRequest, id: string) {
    const { organizationId } = request.scope!;
    const invitation = await this.db.organizationInvitation.findFirst({
      where: { id, organizationId },
      select: { email: true, role: true, locale: true },
    });
    if (!invitation) { await this.audit.denied(request); throw new NotFoundException(); }
    return this.invite(request, invitation, id);
  }

  revoke(request: ApiRequest, id: string) {
    return this.write(request, async tx => {
      const { organizationId, role } = await this.access(tx, request, 'team');
      const invitation = await tx.organizationInvitation.findFirst({ where: { id, organizationId, acceptedAt: null, revokedAt: null } });
      if (!invitation) throw new NotFoundException();
      if (!canManage(role, invitation.role)) throw new ForbiddenException();
      await tx.organizationInvitation.update({ where: { id, organizationId }, data: { revokedAt: new Date() } });
      await this.audit.record(request, 'INVITATION_REVOKED', { resourceId: id }, tx);
      return acknowledged;
    });
  }

  accept(request: ApiRequest, input: TokenInput) {
    return this.write(request, async tx => {
      const user = await this.actor(tx, request);
      const [invite] = await tx.organizationInvitation.updateManyAndReturn({
        where: { tokenHash: tokenDigest(input.token), email: user.email, expiresAt: { gt: new Date() }, acceptedAt: null, revokedAt: null },
        data: { acceptedAt: new Date() },
      });
      if (!invite) throw new NotFoundException();
      if (invite.role === 'ADMIN' && platformAdmin(user.id) && !await tx.securityEvent.findFirst({
        where: { userId: user.id, organizationId: invite.organizationId, kind: 'ADMIN_INVITED', reference: tokenDigest(invite.tokenHash) },
      })) throw new ForbiddenException();
      const driverId = invite.role === 'DRIVER' ? await this.driverBinding(tx, invite.organizationId, user.email) : null;
      await tx.organizationMembership.create({
        data: { organizationId: invite.organizationId, userId: user.id, role: invite.role, driverId },
      });
      await tx.securityEvent.create({data:{actorId:user.id,userId:user.id,organizationId:invite.organizationId,kind:'PRIVILEGE_CHANGED'}});
      await this.audit.record(request, 'INVITATION_ACCEPTED', { organizationId: invite.organizationId, resourceId: invite.id }, tx);
      return acknowledged;
    });
  }

  changeMember(request: ApiRequest, userId: string, input?: RoleInput) {
    return this.write(request, async tx => {
      const { organizationId, role } = await this.access(tx, request, 'team');
      const target = await this.memberships.role(userId, organizationId, tx);
      if (!target) throw new NotFoundException();
      if (!canManage(role, target) || (input && !canManage(role, input.role))) throw new ForbiddenException();
      if (input?.role === 'ADMIN' && platformAdmin(userId))
        await requireDualApproval(tx,request,'admin-role',{userId},userId);
      const where = { userId_organizationId: { userId, organizationId } };
      if (input) {
        let driverId: string | null = null;
        if (input.role === 'DRIVER') {
          const user = await tx.user.findFirst({ where: { id: userId, emailVerifiedAt: { not: null }, disabledAt: null } });
          if (!user) throw new NotFoundException();
          driverId = await this.driverBinding(tx, organizationId, user.email);
        }
        await tx.organizationMembership.update({ where, data: { role: input.role, driverId } });
      }
      else await tx.organizationMembership.delete({ where });
      await tx.securityEvent.create({data:{actorId:request.session!.userId,userId,organizationId,kind:'PRIVILEGE_CHANGED'}});
      await tx.securityApproval.updateMany({
        where: { organizationId, state: { in: ['PENDING', 'APPROVED'] }, OR: [{ requestedBy: userId }, { approvedBy: userId }] },
        data: { state: 'REJECTED' },
      });
      const sessions=await tx.session.findMany({where:{userId,revokedAt:null},select:{id:true}});
      await tx.securityElevation.deleteMany({where:{sessionId:{in:sessions.map(row=>row.id)}}});
      await this.audit.record(request, input ? 'MEMBERSHIP_ROLE_CHANGED' : 'MEMBERSHIP_REMOVED', { resourceId: userId }, tx);
      return acknowledged;
    });
  }
}

const uuidParam = () => ApiParam({ name: 'id', schema: { type: 'string', format: 'uuid' } });

@ApiTags('Şirket yönetimi')
@Controller('organization-management')
class OrganizationManagementController {
  constructor(private readonly management: OrganizationManagement) {}

  @Post()
  @UseGuards(SessionGuard)
  @Contract({ auth: true, result: organizationProfileSchema, body: organizationProfileInput, status: 201, errors: [403] })
  create(@Req() r: ApiRequest, @Body(new SchemaPipe(organizationProfileInput)) input: OrganizationProfileInput) {
    return this.management.create(r, input);
  }

  @Get('profile')
  @OrganizationAccess('read')
  @Contract({ auth: true, scoped: true, result: organizationProfileSchema })
  details(@Req() r: ApiRequest) { return this.management.details(r); }

  @Patch('profile')
  @OrganizationAccess('settings')
  @Contract({ auth: true, scoped: true, result: organizationProfileSchema, body: organizationProfileInput })
  update(@Req() r: ApiRequest, @Body(new SchemaPipe(organizationProfileInput)) input: OrganizationProfileInput) {
    return this.management.update(r, input);
  }

  @Get('team')
  @OrganizationAccess('team')
  @Contract({ auth: true, scoped: true, result: membersSchema })
  team(@Req() r: ApiRequest) { return this.management.team(r); }

  @Get('invitations')
  @OrganizationAccess('team')
  @Contract({ auth: true, scoped: true, result: invitationsSchema })
  invitations(@Req() r: ApiRequest) { return this.management.invitations(r); }

  @Post('invitations')
  @HttpCode(202)
  @OrganizationAccess('team')
  @Contract({ auth: true, scoped: true, body: invitationInput, status: 202, result: acknowledgementSchema, errors: [409, 503] })
  invite(@Req() r: ApiRequest, @Body(new SchemaPipe(invitationInput)) input: InvitationInput) {
    return this.management.invite(r, input);
  }

  @Post('invitations/accept')
  @HttpCode(200)
  @UseGuards(SessionGuard)
  @Contract({ auth: true, body: tokenSchema, result: acknowledgementSchema, errors: [403, 404, 409] })
  accept(@Req() r: ApiRequest, @Body(new SchemaPipe(tokenSchema)) input: TokenInput) {
    return this.management.accept(r, input);
  }

  @Post('invitations/:id/resend')
  @HttpCode(202)
  @OrganizationAccess('team')
  @uuidParam()
  @Contract({ auth: true, scoped: true, status: 202, result: acknowledgementSchema, errors: [409, 503] })
  resend(@Req() r: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string) { return this.management.resend(r, id); }

  @Post('invitations/:id/revoke')
  @HttpCode(200)
  @OrganizationAccess('team')
  @uuidParam()
  @Contract({ auth: true, scoped: true, result: acknowledgementSchema })
  revoke(@Req() r: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string) { return this.management.revoke(r, id); }

  @Patch('team/:id')
  @OrganizationAccess('team')
  @uuidParam()
  @Contract({ auth: true, scoped: true, body: roleInput, result: acknowledgementSchema })
  role(@Req() r: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string, @Body(new SchemaPipe(roleInput)) input: RoleInput) {
    return this.management.changeMember(r, id, input);
  }

  @Post('team/:id/remove')
  @HttpCode(200)
  @OrganizationAccess('team')
  @uuidParam()
  @Contract({ auth: true, scoped: true, result: acknowledgementSchema })
  remove(@Req() r: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string) {
    return this.management.changeMember(r, id);
  }
}

@Module({
  imports: [AuthModule, AuthorizationModule, MembershipsModule, AuditLogsModule, LocalMailModule, DatabaseModule],
  controllers: [OrganizationManagementController], providers: [OrganizationManagement],
})
export class OrganizationManagementModule {}
