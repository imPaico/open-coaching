CREATE TABLE classification_groups(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, active INTEGER NOT NULL CHECK(active IN (0,1)));
CREATE UNIQUE INDEX classification_group_names ON classification_groups(lower(trim(name)));
INSERT INTO classification_groups VALUES('compound','Multiarticolari',1),('accessory','Complementari',1);
CREATE TABLE program_tags(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, number INTEGER NOT NULL UNIQUE CHECK(typeof(number)='integer' AND number>0 AND number<=9007199254740991), active INTEGER NOT NULL CHECK(active IN (0,1)));
CREATE UNIQUE INDEX program_tag_names ON program_tags(lower(trim(name)));
INSERT INTO program_tags VALUES('program-tag:primary','primary',1,1),('program-tag:secondary','secondary',2,1),('program-tag:tertiary','tertiary',3,1);
-- Rebuild with foreign_keys disabled outside the transaction, so exercise references retain their table name.
CREATE TABLE classifications_new(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, "group" TEXT NOT NULL REFERENCES classification_groups(id), active INTEGER NOT NULL CHECK(active IN (0,1)), color TEXT NOT NULL);
INSERT INTO classifications_new SELECT id,name,"group",active,CASE id WHEN 'classification:squat' THEN '#1D4ED8' WHEN 'classification:panca' THEN '#15803D' WHEN 'classification:stacco' THEN '#B45309' ELSE '#475569' END FROM classifications;
DROP TABLE classifications;
ALTER TABLE classifications_new RENAME TO classifications;
CREATE UNIQUE INDEX classification_names ON classifications(lower(trim(name)));
CREATE TABLE program_rows_new(id TEXT PRIMARY KEY NOT NULL, session_id TEXT NOT NULL REFERENCES program_sessions(id) ON DELETE CASCADE, position INTEGER NOT NULL CHECK(position >= 0), exercise_id TEXT REFERENCES exercises(id), exercise_name TEXT NOT NULL, classification_id TEXT REFERENCES classifications(id), classification_name TEXT NOT NULL, classification_group TEXT REFERENCES classification_groups(id), sets INTEGER CHECK(sets IS NULL OR (typeof(sets)='integer' AND sets>0 AND sets<=9007199254740991)), reps INTEGER CHECK(reps IS NULL OR (typeof(reps)='integer' AND reps>0 AND reps<=9007199254740991)), intensity TEXT NOT NULL, notes TEXT NOT NULL, calculation_data TEXT, classification_color TEXT, classification_group_name TEXT, role_tag TEXT, UNIQUE(session_id,position));
INSERT INTO program_rows_new SELECT r.*, (SELECT color FROM classifications WHERE id=r.classification_id), (SELECT name FROM classification_groups WHERE id=r.classification_group), NULL FROM program_rows r;
DROP TABLE program_rows;
ALTER TABLE program_rows_new RENAME TO program_rows;
PRAGMA user_version=11;
