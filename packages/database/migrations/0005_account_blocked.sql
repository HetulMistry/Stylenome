-- Set by the owner in the admin panel. A blocked account cannot log in.
ALTER TABLE accounts ADD COLUMN blocked boolean NOT NULL DEFAULT false;
