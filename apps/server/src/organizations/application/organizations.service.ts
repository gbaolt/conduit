import { randomBytes } from 'node:crypto';

import {
  type BulkResult,
  type BulkSkipReason,
  canWorkspace,
  type CreateInvitationsResult,
  type CreateOrganizationInput,
  ICON_CONTENT_TYPES,
  ICON_MAX_BYTES,
  type IconUploadInput,
  type InviteRole,
  skipReason,
  type UpdateMemberRolesInput,
  type UpdateOrganizationInput,
  type WorkspaceRole,
} from '@conduit/contract';
import { Inject, Injectable } from '@nestjs/common';

import { bulkSkipReason } from '@/organizations/domain/bulk-skip-reason';
import { InvitationsRepository } from '@/organizations/domain/invitations.repository';
import { JoinAccessRepository } from '@/organizations/domain/join-access.repository';
import { organizationError } from '@/organizations/domain/organization-errors';
import { OrganizationsGateway } from '@/organizations/domain/organizations.gateway';
import { PUBLIC_MAIL_DOMAINS } from '@/organizations/domain/public-mail-domains';
import { runBulk } from '@/organizations/domain/run-bulk';
import { ObjectStorage } from '@/storage/domain/object-storage';
import { WorkspaceMembersRepository } from '@/workspaces/domain/workspace-members.repository';
import type { WorkspaceViewer } from '@/workspaces/domain/workspace-viewer';

type Joiner = { id: string; email: string; emailVerified: boolean };

const newToken = () => randomBytes(32).toString('base64url');
const domainOf = (email: string) =>
  email.slice(email.lastIndexOf('@') + 1).toLowerCase();

const iconPrefix = (viewer: WorkspaceViewer) =>
  `workspaces/${viewer.organizationId}/icons/`;

@Injectable()
export class OrganizationsService {
  constructor(
    @Inject(OrganizationsGateway)
    private readonly organizations: OrganizationsGateway,
    @Inject(WorkspaceMembersRepository)
    private readonly members: WorkspaceMembersRepository,
    @Inject(InvitationsRepository)
    private readonly invitations: InvitationsRepository,
    @Inject(JoinAccessRepository)
    private readonly joinAccess: JoinAccessRepository,
    @Inject(ObjectStorage) private readonly storage: ObjectStorage
  ) {}

  async list(headers: Headers, userId: string) {
    const [organizations, deactivated] = await Promise.all([
      this.organizations.list(headers),
      this.members.deactivatedOrganizationIds(userId),
    ]);
    return organizations.filter(({ id }) => !deactivated.includes(id));
  }

  create(headers: Headers, input: CreateOrganizationInput) {
    return this.organizations.create(headers, input);
  }

  async update(
    headers: Headers,
    viewer: WorkspaceViewer,
    input: UpdateOrganizationInput
  ) {
    if (!canWorkspace('editWorkspace', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }
    // A logo must be a file this workspace uploaded, not any URL the caller sends.
    if (
      input.logo &&
      !input.logo.startsWith(this.storage.publicUrl(iconPrefix(viewer)))
    ) {
      throw organizationError('INVALID_ICON');
    }
    return this.organizations.update(headers, viewer.organizationId, input);
  }

  async iconUploadUrl(
    viewer: WorkspaceViewer,
    { contentType, size }: IconUploadInput
  ) {
    if (!canWorkspace('editWorkspace', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }
    if (
      !Object.hasOwn(ICON_CONTENT_TYPES, contentType) ||
      size > ICON_MAX_BYTES
    ) {
      throw organizationError('INVALID_ICON');
    }
    const extension =
      ICON_CONTENT_TYPES[contentType as keyof typeof ICON_CONTENT_TYPES];

    // The random segment makes the object unguessable and a fresh URL defeats caches.
    return this.storage.presignUpload({
      key: `${iconPrefix(viewer)}${crypto.randomUUID()}.${extension}`,
      contentType,
      size,
    });
  }

  async listInvitations(headers: Headers) {
    const invitations = await this.organizations.listInvitations(headers);
    const now = new Date();

    // Better Auth keeps expired invitations "pending", but accepting one fails.
    return invitations.filter((invitation) => invitation.expiresAt > now);
  }

  acceptInvitation(headers: Headers, invitationId: string) {
    return this.organizations.acceptInvitation(headers, invitationId);
  }

  async inviteToWorkspace(
    headers: Headers,
    viewer: WorkspaceViewer,
    emails: string[],
    role: InviteRole
  ): Promise<CreateInvitationsResult> {
    if (!canWorkspace('invite', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }

    const result: CreateInvitationsResult = { sent: [], skipped: [] };
    // Sequential: each call sends an email, and a repeated address must see the first invitation.
    for (const email of new Set(emails.map((e) => e.trim().toLowerCase()))) {
      const outcome = await this.organizations.invite(
        headers,
        viewer.organizationId,
        email,
        role
      );
      if (outcome === 'sent') result.sent.push(email);
      else result.skipped.push({ email, reason: outcome });
    }
    return result;
  }

  listWorkspaceInvitations(viewer: WorkspaceViewer) {
    if (!canWorkspace('invite', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }
    return this.invitations.listPending(viewer.organizationId);
  }

  async revokeInvitation(
    headers: Headers,
    viewer: WorkspaceViewer,
    invitationId: string
  ) {
    if (!canWorkspace('revokeInvitation', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }

    // Better Auth would cancel an invitation of any workspace the caller administers.
    const invitation = await this.invitations.findPending(invitationId);
    if (invitation?.organizationId !== viewer.organizationId) {
      throw organizationError('INVITATION_NOT_FOUND');
    }

    await this.organizations.cancelInvitation(headers, invitationId);
  }

  async revokeInvitations(
    _headers: Headers,
    viewer: WorkspaceViewer,
    ids: string[]
  ): Promise<BulkResult> {
    if (!canWorkspace('revokeInvitation', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }

    const unique = [...new Set(ids)];
    if (unique.length === 0) return { done: [], skipped: [] };

    let pending: Set<string>;
    try {
      pending = new Set(
        await this.invitations.findPendingIds(viewer.organizationId, unique)
      );
    } catch (error) {
      const reason = bulkSkipReason(error);
      return { done: [], skipped: unique.map((id) => ({ id, reason })) };
    }

    const result: BulkResult = { done: [], skipped: [] };
    for (const id of unique) {
      if (pending.has(id)) result.done.push(id);
      else result.skipped.push({ id, reason: 'not_found' });
    }
    if (result.done.length === 0) return result;

    try {
      await this.organizations.cancelInvitations(
        viewer.organizationId,
        result.done
      );
    } catch (error) {
      const reason = bulkSkipReason(error);
      return {
        done: [],
        skipped: unique.map((id) => ({
          id,
          reason: pending.has(id) ? reason : 'not_found',
        })),
      };
    }
    return result;
  }

  async previewInvitation(invitationId: string) {
    const invitation = await this.invitations.findPending(invitationId);
    if (!invitation) throw organizationError('INVITATION_NOT_FOUND');
    return {
      email: invitation.email,
      organizationName: invitation.organizationName,
    };
  }

  async updateMemberRole(
    headers: Headers,
    viewer: WorkspaceViewer,
    memberId: string,
    role: WorkspaceRole
  ) {
    const target = await this.findTarget(viewer, memberId);

    if (
      !canWorkspace('changeRole', viewer.workspaceRole, {
        role: target.role,
        newRole: role,
        isSelf: target.userId === viewer.userId,
      })
    ) {
      throw organizationError('FORBIDDEN');
    }

    await this.organizations.updateMemberRole(
      headers,
      viewer.organizationId,
      memberId,
      role
    );
  }

  async updateMemberRoles(
    headers: Headers,
    viewer: WorkspaceViewer,
    input: UpdateMemberRolesInput
  ): Promise<BulkResult> {
    if (!canWorkspace('changeRole', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }

    const { role } = input;
    const ids = [...new Set(input.ids)];
    const targets = await this.members.findMembers(viewer.organizationId, ids);
    const byId = new Map(targets.map((target) => [target.memberId, target]));
    const selfId = targets.find(
      (target) => target.userId === viewer.userId
    )?.memberId;
    const update = async (id: string): Promise<BulkSkipReason | null> => {
      const target = byId.get(id);
      if (!target) return 'not_found';
      const reason = skipReason('changeRole', viewer.workspaceRole, {
        role: target.role,
        newRole: role,
        isSelf: target.userId === viewer.userId,
      });
      if (reason) return reason;
      if (target.role !== role) {
        await this.organizations.updateMemberRole(
          headers,
          viewer.organizationId,
          id,
          role
        );
      }
      return null;
    };
    const result = await runBulk(
      ids.filter((id) => id !== selfId),
      update
    );
    if (selfId) {
      const self = await runBulk([selfId], update);
      result.done.push(...self.done);
      result.skipped.push(...self.skipped);
    }
    return result;
  }

  async removeMember(
    headers: Headers,
    viewer: WorkspaceViewer,
    memberId: string
  ) {
    const target = await this.findTarget(viewer, memberId);

    if (
      !canWorkspace('removeMember', viewer.workspaceRole, {
        role: target.role,
        isSelf: target.userId === viewer.userId,
      })
    ) {
      throw organizationError('FORBIDDEN');
    }

    await this.organizations.removeMember(
      headers,
      viewer.organizationId,
      memberId
    );
  }

  async getJoinLink(viewer: WorkspaceViewer) {
    this.requireJoinLinkAdmin(viewer);
    const token = await this.joinAccess.getOrCreateToken(
      viewer.organizationId,
      viewer.userId,
      newToken()
    );
    return { token };
  }

  async resetJoinLink(viewer: WorkspaceViewer) {
    this.requireJoinLinkAdmin(viewer);
    const token = newToken();
    await this.joinAccess.replaceToken(
      viewer.organizationId,
      viewer.userId,
      token
    );
    return { token };
  }

  async previewJoinLink(token: string) {
    const link = await this.findLink(token);
    return { organizationName: link.organizationName, logo: link.logo };
  }

  async joinWithLink(headers: Headers, userId: string, token: string) {
    const { organizationId } = await this.findLink(token);
    await this.joinWithoutInvitation(headers, userId, organizationId);
    return { organizationId };
  }

  listAllowedDomains(viewer: WorkspaceViewer) {
    this.requireDomainAdmin(viewer);
    return this.joinAccess.listDomains(viewer.organizationId);
  }

  async setAllowedDomains(viewer: WorkspaceViewer, domains: string[]) {
    this.requireDomainAdmin(viewer);
    const unique = [...new Set(domains.map((d) => d.trim().toLowerCase()))];
    if (unique.some((domain) => PUBLIC_MAIL_DOMAINS.has(domain))) {
      throw organizationError('PUBLIC_MAIL_DOMAIN');
    }
    await this.joinAccess.setDomains(viewer.organizationId, unique);
    return this.joinAccess.listDomains(viewer.organizationId);
  }

  async listJoinable(user: Joiner) {
    if (!user.emailVerified) return [];
    return this.joinAccess.listJoinable(user.id, domainOf(user.email));
  }

  async joinOrganization(
    headers: Headers,
    user: Joiner,
    organizationId: string
  ) {
    if (
      !user.emailVerified ||
      !(await this.joinAccess.allowsDomain(
        organizationId,
        domainOf(user.email)
      ))
    ) {
      throw organizationError('FORBIDDEN');
    }
    await this.joinWithoutInvitation(headers, user.id, organizationId);
    return { organizationId };
  }

  /** Idempotent: a current member only has the workspace made active. */
  private async joinWithoutInvitation(
    headers: Headers,
    userId: string,
    organizationId: string
  ) {
    if (await this.members.isDeactivated(organizationId, userId)) {
      throw organizationError('DEACTIVATED');
    }
    await this.organizations.addMember(userId, organizationId);
    await this.organizations.setActive(headers, organizationId);
  }

  private async findLink(token: string) {
    const link = await this.joinAccess.findByToken(token);
    if (!link) throw organizationError('JOIN_LINK_INVALID');
    return link;
  }

  private requireJoinLinkAdmin(viewer: WorkspaceViewer) {
    if (!canWorkspace('manageJoinLink', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }
  }

  private requireDomainAdmin(viewer: WorkspaceViewer) {
    if (!canWorkspace('manageAllowedDomains', viewer.workspaceRole)) {
      throw organizationError('FORBIDDEN');
    }
  }

  private async findTarget(viewer: WorkspaceViewer, memberId: string) {
    const target = await this.members.findMember(
      viewer.organizationId,
      memberId
    );
    if (!target) throw organizationError('NOT_FOUND');
    return target;
  }
}
