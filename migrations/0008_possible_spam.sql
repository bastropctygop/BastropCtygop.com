-- Flag public submissions whose hidden field was filled after verification passed.
-- Applied once, when schema_version is below 8.

ALTER TABLE event_requests ADD COLUMN possible_spam INTEGER NOT NULL DEFAULT 0;

ALTER TABLE volunteer_signups ADD COLUMN possible_spam INTEGER NOT NULL DEFAULT 0;
