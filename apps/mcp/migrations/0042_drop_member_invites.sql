-- Sign-up is open, so members no longer invite friends and the owner no longer adds addresses. Drops the invitation log
-- (the addresses members typed) and the accounts friends were invited to but never signed in to; they can sign up themselves.
-- users.invited_by stays: SQLite cannot drop a column that has a foreign key, and nothing reads or writes it any more.
DELETE FROM users WHERE status = 'invited' AND invited_by IS NOT NULL;
DROP INDEX IF EXISTS member_invites_inviter;
DROP INDEX IF EXISTS member_invites_email;
DROP TABLE IF EXISTS member_invites;
