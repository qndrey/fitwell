// Account-level queries (not scoped to one person): invites, sign-in bookkeeping, deletion.
// Everything about a person's own data goes through UserData instead.

export interface User {
  id: string;
  email: string;
  name: string | null;
  status: 'invited' | 'active';
  created_at: number;
  consented_at: number | null;
  last_login_at: number | null;
  /** The member who invited this person (send_friend_invite); null for people the owner added or approved. */
  invited_by: string | null;
}

/** The strict shape an address must have before we mail it or store it. */
export const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function findUserByEmail(db: D1Database, email: string): Promise<User | null> {
  return db.prepare('SELECT * FROM users WHERE email = ?').bind(normalizeEmail(email)).first<User>();
}

export function findUser(db: D1Database, id: string): Promise<User | null> {
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<User>();
}

/** Adds an invited address (or returns the existing person). */
export async function inviteUser(db: D1Database, email: string, name?: string, now = Date.now()): Promise<User> {
  const existing = await findUserByEmail(db, email);
  if (existing) return existing;
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO users (id, email, name, status, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, normalizeEmail(email), name ?? null, 'invited', now).run();
  return (await findUser(db, id))!;
}

/** Creates the account for an address that proved it owns it by typing the emailed code (or opening the link). Returns the existing person if one appeared meanwhile. */
export async function signUpUser(db: D1Database, email: string, now = Date.now()): Promise<User> {
  if (email.length > 254 || !EMAIL.test(normalizeEmail(email))) throw new Error('not a valid email address');
  await db.prepare("INSERT OR IGNORE INTO users (id, email, name, status, created_at) VALUES (?, ?, NULL, 'invited', ?)").bind(crypto.randomUUID(), normalizeEmail(email), now).run();
  return (await findUserByEmail(db, email))!;
}

/** Accounts made since `since` that nobody invited (open sign-ups), for the daily ceiling. */
export async function countNewAccounts(db: D1Database, since: number): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM users WHERE invited_by IS NULL AND created_at > ?').bind(since).first<number>('n')) ?? 0;
}

/** After a successful sign-in with the consent box ticked. Creates the profile row on first sign-in. */
export async function recordLogin(db: D1Database, userId: string, now = Date.now()): Promise<void> {
  await db.batch([
    db.prepare("UPDATE users SET status = 'active', last_login_at = ?, consented_at = COALESCE(consented_at, ?) WHERE id = ?").bind(now, now, userId),
    db.prepare('INSERT OR IGNORE INTO profiles (user_id, updated_at) VALUES (?, ?)').bind(userId, now),
  ]);
}

/** Erases a person and everything they stored (rows cascade from users). Sign-in attempts go too. */
export async function deleteUser(db: D1Database, user: Pick<User, 'id' | 'email'>): Promise<void> {
  await db.batch([
    // Invitations this person sent that nobody used go with them; friends who joined stay (their invited_by is cleared).
    db.prepare("DELETE FROM users WHERE invited_by = ? AND status = 'invited'").bind(user.id),
    db.prepare('DELETE FROM member_invites WHERE inviter_id = ?').bind(user.id),
    // Off every inviter's list; their count stays.
    db.prepare('UPDATE member_invites SET email = NULL WHERE email = ?').bind(normalizeEmail(user.email)),
    db.prepare('DELETE FROM food_entries WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM meal_plans WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM recipes WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM import_links WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM weights WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM measurements WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM daily_metrics WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM grocery_ticks WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM review_notes WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM achievements WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM streak_freezes WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM injuries WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM programs WHERE user_id = ?').bind(user.id),
    // Challenges: the person's own are cancelled (every score in them goes); in others they just leave.
    db.prepare('DELETE FROM challenges WHERE owner_id = ?').bind(user.id),
    db.prepare('DELETE FROM challenge_members WHERE user_id = ?').bind(user.id),
    // A household the person was the last member of goes with them (its plans, ticks and invitations); in a larger one they just leave.
    db.prepare('DELETE FROM households WHERE id IN (SELECT household_id FROM household_members WHERE user_id = ?1) AND (SELECT COUNT(*) FROM household_members m WHERE m.household_id = households.id) = 1').bind(user.id),
    db.prepare('DELETE FROM household_invites WHERE inviter_id = ?1 OR invitee_id = ?1').bind(user.id),
    db.prepare('DELETE FROM household_members WHERE user_id = ?').bind(user.id),
    // Friends: what this person shared or was shown, and their connections, go from both sides.
    db.prepare('DELETE FROM nickname_lookups WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM item_transfers WHERE sender_id = ? OR recipient_id = ?').bind(user.id, user.id),
    // Coaching in both roles, with every workout assigned through it.
    db.prepare('DELETE FROM assignments WHERE coach_id = ? OR trainee_id = ?').bind(user.id, user.id),
    db.prepare('DELETE FROM assigned_programs WHERE coaching_id IN (SELECT id FROM coaching WHERE coach_id = ?1 OR trainee_id = ?1)').bind(user.id),
    db.prepare('DELETE FROM coach_targets WHERE coaching_id IN (SELECT id FROM coaching WHERE coach_id = ?1 OR trainee_id = ?1)').bind(user.id),
    db.prepare('DELETE FROM coaching WHERE coach_id = ? OR trainee_id = ?').bind(user.id, user.id),
    db.prepare('DELETE FROM digest_log WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM kudos WHERE giver_id = ? OR owner_id = ?').bind(user.id, user.id),
    db.prepare('DELETE FROM share_consents WHERE owner_id = ? OR viewer_id = ?').bind(user.id, user.id),
    db.prepare('DELETE FROM shares WHERE owner_id = ? OR viewer_id = ?').bind(user.id, user.id),
    // Including requests still waiting for this person's answer, which are addressed to their email.
    db.prepare('DELETE FROM connections WHERE requester_id = ? OR addressee_id = ? OR addressee_email = ?').bind(user.id, user.id, normalizeEmail(user.email)),
    db.prepare('DELETE FROM workouts WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM workout_templates WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM custom_foods WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM goals WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM profiles WHERE user_id = ?').bind(user.id),
    db.prepare('DELETE FROM login_requests WHERE email = ?').bind(normalizeEmail(user.email)),
    db.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
}
