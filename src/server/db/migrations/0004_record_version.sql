-- Record version for optimistic concurrency control across syncable entities
ALTER TABLE tasks ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE habits ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE projects ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE calendar_events ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
