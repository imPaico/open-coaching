CREATE TABLE exercises(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL COLLATE NOCASE UNIQUE, source_id TEXT UNIQUE);
CREATE TABLE tags(id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL COLLATE NOCASE, category TEXT NOT NULL CHECK(category IN ('muscle','movement','equipment','category','custom')), UNIQUE(category,name));
CREATE TABLE exercise_tags(exercise_id TEXT NOT NULL REFERENCES exercises(id) ON DELETE CASCADE, tag_id TEXT NOT NULL REFERENCES tags(id), role TEXT CHECK(role IN ('primary','secondary')), PRIMARY KEY(exercise_id,tag_id));
CREATE INDEX exercise_tags_tag ON exercise_tags(tag_id,exercise_id);
PRAGMA application_id=1330597699;
PRAGMA user_version=1;
