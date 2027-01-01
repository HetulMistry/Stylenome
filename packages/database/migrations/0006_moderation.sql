-- What the owner tells a banned account, and when the ban ends. Null means it does not.
ALTER TABLE accounts ADD COLUMN ban_reason text,
  ADD COLUMN banned_until timestamptz,
  ADD COLUMN warnings jsonb NOT NULL DEFAULT '[]',
  -- For the owner only. The user never sees it.
  ADD COLUMN note text;

-- What the owner set for the whole site, and the log of the admin panel.
ALTER TABLE installations ADD COLUMN site jsonb;
