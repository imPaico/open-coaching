ALTER TABLE programs ADD COLUMN start_date TEXT;
ALTER TABLE program_sessions ADD COLUMN day_index INTEGER CHECK(day_index BETWEEN 0 AND 6);
CREATE UNIQUE INDEX program_session_day ON program_sessions(week_id,day_index);
PRAGMA user_version=10;
