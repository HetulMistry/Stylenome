CREATE TYPE scan_status AS ENUM ('queued', 'rendering', 'extracting', 'analyzing', 'completed', 'failed');

CREATE TABLE projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  url text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  status scan_status NOT NULL,
  failure text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scans_project_created_idx ON scans(project_id, created_at);

CREATE TABLE scan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id uuid NOT NULL REFERENCES scans(id),
  status scan_status NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX scan_events_scan_idx ON scan_events(scan_id);

CREATE TABLE pages (
  id uuid PRIMARY KEY,
  scan_id uuid NOT NULL UNIQUE REFERENCES scans(id),
  url text NOT NULL,
  metadata jsonb NOT NULL,
  captured_at timestamptz NOT NULL
);

CREATE TABLE observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES pages(id),
  evidence jsonb NOT NULL
);
CREATE INDEX observations_page_idx ON observations(page_id);

CREATE TABLE artifacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scan_id uuid NOT NULL REFERENCES scans(id),
  key text NOT NULL UNIQUE,
  content_type text NOT NULL,
  bytes integer NOT NULL,
  sha256 text NOT NULL
);
CREATE INDEX artifacts_scan_idx ON artifacts(scan_id);
