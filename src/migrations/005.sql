CREATE TABLE clients(id TEXT PRIMARY KEY NOT NULL, data TEXT NOT NULL);
CREATE TABLE calculator_settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
ALTER TABLE programs ADD COLUMN client_id TEXT REFERENCES clients(id);
ALTER TABLE programs ADD COLUMN calculation_data TEXT;
ALTER TABLE program_rows ADD COLUMN calculation_data TEXT;
PRAGMA user_version=5;
