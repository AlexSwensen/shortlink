-- Replaces the guards from `link-lock-triggers`. SQLite does not fire delete triggers when REPLACE
-- conflict resolution removes a row, so a locked link must be protected from every way a row can
-- collide with it: by id, by slug, and by rowid (also reachable as oid and _rowid_). The old
-- guards missed rowid collisions, UPDATEs that only change the rowid, and source rows with a NULL
-- id (text primary keys may be NULL in SQLite), which `id <> OLD.id` never matched.
DROP TRIGGER `link_locked_no_replace_insert`;
--> statement-breakpoint
DROP TRIGGER `link_locked_no_replace_update`;
--> statement-breakpoint
-- In a BEFORE INSERT trigger NEW.rowid is -1 when no rowid was given, which is indistinguishable
-- from an explicit -1. To keep that ambiguity harmless, a locked row is never allowed to have
-- rowid -1 (enforced below), so an auto-assigned insert can never match a locked row. Move any
-- row that already sits at -1 out of the way first.
-- The new rowid is the smallest unused non-negative one (0, or the row after an existing one).
-- It is not `max(rowid) + 1`, which overflows when a row already holds the largest rowid.
UPDATE `link` SET `rowid` = (
	SELECT min(`c`.`candidate`) FROM (
		SELECT 0 AS `candidate`
		UNION ALL
		SELECT `rowid` + 1 FROM `link` WHERE `rowid` >= 0 AND `rowid` < 9223372036854775807
	) AS `c`
	WHERE NOT EXISTS (SELECT 1 FROM `link` AS `l` WHERE `l`.`rowid` = `c`.`candidate`)
) WHERE `rowid` = -1;
--> statement-breakpoint
CREATE TRIGGER `link_locked_no_replace_insert`
BEFORE INSERT ON `link`
WHEN EXISTS (
	SELECT 1 FROM `link`
	WHERE `locked` = 1 AND (`id` = NEW.`id` OR `slug` = NEW.`slug` OR `rowid` = NEW.`rowid`)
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
--> statement-breakpoint
-- AFTER triggers, where NEW.rowid is the real rowid, so ordinary inserts (which are assigned a
-- positive rowid) are unaffected.
CREATE TRIGGER `link_locked_rowid_reserved_insert`
AFTER INSERT ON `link`
WHEN NEW.`locked` = 1 AND NEW.`rowid` = -1
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot use rowid -1');
END;
--> statement-breakpoint
CREATE TRIGGER `link_locked_rowid_reserved_update`
AFTER UPDATE ON `link`
WHEN NEW.`locked` = 1 AND NEW.`rowid` = -1
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot use rowid -1');
END;
