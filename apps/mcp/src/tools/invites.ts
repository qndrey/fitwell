import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { INVITE_WINDOW_MS, pruneExpiredInvitations } from '../data/memberInvites';
import { EMAIL, findUserByEmail, inviteUser, normalizeEmail } from '../data/users';
import { json, toolError } from './result';

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Only registered for the people listed in ADMIN_EMAILS, so everyone else never sees them. One tool per operation. */
export function registerInviteTools(server: McpServer, deps: { db: D1Database; ownEmail: string }) {
  const OWNER = 'For the owner of this Fitwell server only. ';
  const emailInput = z.object({ email: z.string().max(254).describe('The address, as the owner gave it') });
  /** A valid address, or the error to return. */
  const valid = (email: string) => {
    const a = normalizeEmail(email);
    return EMAIL.test(a) ? a : null;
  };

  server.registerTool(
    'list_invitations',
    {
      title: 'List invitations',
      description:
        OWNER +
        'Everyone with an account with whether they have signed in, who invited them if a member did (members can invite friends themselves with send_friend_invite) and how many invitations each person sent in the last 30 days.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async () => {
      await pruneExpiredInvitations(deps.db, Date.now());
      const { results } = await deps.db
        .prepare(
          `SELECT u.email, u.status, u.created_at, u.last_login_at, i.email AS invited_by,
             (SELECT COUNT(*) FROM member_invites m WHERE m.inviter_id = u.id AND m.created_at > ?) AS invites_30d
           FROM users u LEFT JOIN users i ON i.id = u.invited_by ORDER BY u.created_at`,
        )
        .bind(Date.now() - INVITE_WINDOW_MS)
        .all<{ email: string; status: string; created_at: number; last_login_at: number | null; invited_by: string | null; invites_30d: number }>();
      return json({ people: results.map((u) => ({ email: u.email, status: u.status === 'active' ? 'signed in' : 'invited, not signed in yet', invitedAt: day(u.created_at), lastSignIn: u.last_login_at ? day(u.last_login_at) : null, invitedBy: u.invited_by, invitesLast30Days: u.invites_30d })) });
    },
  );

  server.registerTool(
    'add_invitation',
    {
      title: 'Invite an address',
      description: OWNER + 'Adds an address directly, with no email to them. Anyone can sign up on their own, so this is only needed to create an account ahead of time.',
      inputSchema: emailInput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ email }) => {
      await pruneExpiredInvitations(deps.db, Date.now());
      const address = valid(email);
      if (!address) return toolError('Give a valid email address.');
      const existing = await findUserByEmail(deps.db, address);
      if (existing) return json({ email: address, alreadyInvited: true, status: existing.status === 'active' ? 'signed in' : 'invited, not signed in yet' });
      await inviteUser(deps.db, address);
      return json({ email: address, invited: true, next: 'No email was sent. Tell them to add the connector and sign in with their address.' });
    },
  );

  server.registerTool(
    'remove_invitation',
    {
      title: 'Remove an invitation',
      description: OWNER + 'Takes back an invitation that has not been used yet (someone who already signed in deletes their own data with delete_my_account).',
      inputSchema: emailInput,
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ email }) => {
      await pruneExpiredInvitations(deps.db, Date.now());
      const address = valid(email);
      if (!address) return toolError('Give a valid email address.');
      const user = await findUserByEmail(deps.db, address);
      if (!user) return toolError('That address is not on the list.');
      if (address === normalizeEmail(deps.ownEmail)) return toolError('You cannot remove yourself.');
      if (user.status === 'active') return toolError('That person has already signed in and has data stored. They can delete their account themselves with delete_my_account.');
      await deps.db.prepare("DELETE FROM users WHERE id = ? AND status = 'invited'").bind(user.id).run();
      await deps.db.prepare('UPDATE member_invites SET email = NULL WHERE email = ?').bind(address).run(); // off the inviter's list; it still counts for them
      return json({ email: address, removed: true });
    },
  );
}
