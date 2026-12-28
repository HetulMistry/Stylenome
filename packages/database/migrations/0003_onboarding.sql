-- True until a new account finishes or skips the introduction. Accounts from
-- before this column never see it.
ALTER TABLE accounts ADD COLUMN onboarding boolean NOT NULL DEFAULT false;
