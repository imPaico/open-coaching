-- The worker preserves retained programs and exports and empties these tables
-- inside the same transaction before rebuilding the ownership constraints.
DROP TABLE programs;
DROP TABLE folders;
CREATE TABLE folders(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE, updated_at TEXT NOT NULL, client_id TEXT NOT NULL REFERENCES clients(id));
CREATE INDEX folders_parent ON folders(parent_id);
CREATE INDEX folders_client ON folders(client_id);
CREATE TABLE programs(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE, updated_at TEXT NOT NULL, client_id TEXT NOT NULL REFERENCES clients(id), calculation_data TEXT);
CREATE INDEX programs_folder ON programs(folder_id);
CREATE INDEX programs_client ON programs(client_id);
PRAGMA user_version=6;
