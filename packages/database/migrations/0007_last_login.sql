-- Sessions end and are deleted, so the account keeps the date itself.
ALTER TABLE accounts ADD COLUMN last_login_at timestamptz;

-- A session lasts seven days, so its end tells when it began.
UPDATE accounts SET last_login_at = (
  SELECT to_timestamp(max(expires) - 604800) FROM sessions WHERE user_id = accounts.id
);
