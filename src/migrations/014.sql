CREATE TABLE calendar_events(id TEXT PRIMARY KEY NOT NULL, client_id TEXT REFERENCES clients(id), data TEXT NOT NULL);
CREATE TABLE calendar_settings(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
CREATE TABLE calendar_sync_queue(id TEXT PRIMARY KEY NOT NULL REFERENCES calendar_events(id) ON DELETE CASCADE, data TEXT NOT NULL);
PRAGMA user_version=14;
