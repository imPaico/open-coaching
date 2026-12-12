CREATE TABLE classifications(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, "group" TEXT NOT NULL CHECK("group" IN ('compound','accessory')), active INTEGER NOT NULL CHECK(active IN (0,1)));
CREATE UNIQUE INDEX classification_names ON classifications(lower(trim(name)));
ALTER TABLE exercises ADD COLUMN classification_id TEXT REFERENCES classifications(id);
ALTER TABLE program_rows RENAME TO program_rows_v3;
CREATE TABLE program_rows(id TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL REFERENCES program_sessions(id) ON DELETE CASCADE, position INTEGER NOT NULL CHECK(position >= 0), exercise_id TEXT REFERENCES exercises(id), exercise_name TEXT NOT NULL, classification_id TEXT REFERENCES classifications(id), classification_name TEXT NOT NULL, classification_group TEXT CHECK(classification_group IN ('compound','accessory')), sets INTEGER CHECK(sets IS NULL OR (typeof(sets)='integer' AND sets>0 AND sets<=9007199254740991)), reps INTEGER CHECK(reps IS NULL OR (typeof(reps)='integer' AND reps>0 AND reps<=9007199254740991)), intensity TEXT NOT NULL, notes TEXT NOT NULL, UNIQUE(session_id,position));
INSERT INTO program_rows SELECT id,session_id,position,exercise_id,exercise_name,NULL,'',NULL,NULL,NULL,scheme || CASE WHEN rpe='' THEN '' WHEN scheme='' THEN 'RPE: ' || rpe ELSE char(10) || 'RPE: ' || rpe END,notes FROM program_rows_v3;
DROP TABLE program_rows_v3;
PRAGMA user_version=4;
