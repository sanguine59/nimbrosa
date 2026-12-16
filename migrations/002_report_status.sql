-- Triage state for each distinct issue. Existing reports start open.
CREATE TYPE report_status AS ENUM ('open', 'in_progress', 'resolved');

ALTER TABLE processed_reports
  ADD COLUMN status report_status NOT NULL DEFAULT 'open';
