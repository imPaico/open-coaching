CREATE TABLE folders(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, parent_id TEXT REFERENCES folders(id) ON DELETE CASCADE, updated_at TEXT NOT NULL);
CREATE INDEX folders_parent ON folders(parent_id);
CREATE TABLE programs(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, folder_id TEXT REFERENCES folders(id) ON DELETE CASCADE, updated_at TEXT NOT NULL);
CREATE INDEX programs_folder ON programs(folder_id);
CREATE TABLE program_weeks(id TEXT PRIMARY KEY NOT NULL, program_id TEXT NOT NULL REFERENCES programs(id) ON DELETE CASCADE, name TEXT NOT NULL, position INTEGER NOT NULL CHECK(position >= 0), UNIQUE(program_id,position));
CREATE TABLE program_sessions(id TEXT PRIMARY KEY NOT NULL, week_id TEXT NOT NULL REFERENCES program_weeks(id) ON DELETE CASCADE, name TEXT NOT NULL, position INTEGER NOT NULL CHECK(position >= 0), UNIQUE(week_id,position));
CREATE TABLE program_rows(id TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL REFERENCES program_sessions(id) ON DELETE CASCADE, position INTEGER NOT NULL CHECK(position >= 0), exercise_id TEXT REFERENCES exercises(id), exercise_name TEXT NOT NULL, scheme TEXT NOT NULL, rpe TEXT NOT NULL, notes TEXT NOT NULL, UNIQUE(session_id,position));
PRAGMA user_version=2;
