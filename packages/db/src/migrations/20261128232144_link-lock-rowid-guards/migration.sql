-- Replaces the guards from `link-lock-triggers`. SQLite does not fire delete triggers when REPLACE
-- conflict resolution removes a row, so a locked link must be protected from every way a row can
-- collide with it: by id, by slug, and by rowid (also reachable as oid and _rowid_). The old
-- guards missed rowid collisions, UPDATEs that only change the rowid, and source rows with a NULL
-- id (text primary keys may be NULL in SQLite), which `id <> OLD.id` never matched.
DROP TRIGGER `link_locked_no_replace_insert`;
--> statement-breakpoint
DROP TRIGGER `link_locked_no_replace_update`;
--> statement-breakpoint
-- NEW.rowid is -1 in a BEFORE INSERT trigger when the rowid is not given explicitly, so only an
-- explicit rowid can match here.
CREATE TRIGGER `link_locked_no_replace_insert`
BEFORE INSERT ON `link`
WHEN EXISTS (
	SELECT 1 FROM `link`
	WHERE `locked` = 1
		AND (`id` = NEW.`id` OR `slug` = NEW.`slug` OR (`rowid` = NEW.`rowid` AND NEW.`rowid` <> -1))
)
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be replaced');
END;
--> statement-breakpoint
-- Fires for every UPDATE (not only of id/slug) and uses rowid to tell the row being updated from
-- other rows, so it works for NULL ids too.
CREATE TRIGGER `link_locked_no_replace_update`
BEFORE UPDATE ON `link`
WHEN EXISTS (
	SELECT 1 FROM `link`
	WHERE `locked` = 1
		AND `rowid` <> OLD.`rowid`
		AND (`id` = NEW.`id` OR `slug` = NEW.`slug` OR `rowid` = NEW.`rowid`)
)
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be replaced');
END;
