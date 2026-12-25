CREATE TABLE IF NOT EXISTS timds_contact_answers (
  lead_id TEXT PRIMARY KEY NOT NULL REFERENCES timds_contact_leads(id) ON DELETE CASCADE,
  answers_json TEXT NOT NULL CHECK (json_valid(answers_json) AND json_type(answers_json) = 'object')
);
