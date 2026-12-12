-- Client history is stored with current maxima in the same clients.data record.
-- The worker seeds and validates history transactionally before this version change.
PRAGMA user_version=7;
