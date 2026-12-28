ALTER TABLE projects ADD COLUMN user_id uuid REFERENCES accounts(id) ON DELETE CASCADE;
CREATE INDEX projects_user_idx ON projects(user_id);

-- A server had one account until now, so its scans belong to that account.
UPDATE projects SET user_id = (SELECT id FROM accounts WHERE installation = 'operator')
WHERE (SELECT count(*) FROM accounts WHERE installation = 'operator') = 1;

-- Deleting an account takes its scans along.
ALTER TABLE scans DROP CONSTRAINT scans_project_id_fkey,
  ADD CONSTRAINT scans_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE;
ALTER TABLE scan_events DROP CONSTRAINT scan_events_scan_id_fkey,
  ADD CONSTRAINT scan_events_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE;
ALTER TABLE pages DROP CONSTRAINT pages_scan_id_fkey,
  ADD CONSTRAINT pages_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE CASCADE;
ALTER TABLE observations DROP CONSTRAINT observations_page_id_fkey,
  ADD CONSTRAINT observations_page_id_fkey FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE;

-- A file whose scan is gone stays listed until the worker has erased it.
ALTER TABLE artifacts ALTER COLUMN scan_id DROP NOT NULL,
  DROP CONSTRAINT artifacts_scan_id_fkey,
  ADD CONSTRAINT artifacts_scan_id_fkey FOREIGN KEY (scan_id) REFERENCES scans(id) ON DELETE SET NULL;
