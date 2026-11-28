-- A locked link can never be unlocked, deleted or replaced. Enforced in the database so no code
-- path (including races between lock and delete, or REPLACE conflict resolution) can bypass it.
CREATE TRIGGER `link_locked_no_delete`
BEFORE DELETE ON `link`
WHEN OLD.`locked` = 1
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be deleted');
END;
--> statement-breakpoint
-- `IS NOT` (not `<>`) so setting the column to NULL is caught too; `UPDATE OR REPLACE ... SET
-- locked = NULL` would otherwise slip through and fall back to the default of 0.
CREATE TRIGGER `link_locked_no_unlock`
BEFORE UPDATE OF `locked` ON `link`
WHEN OLD.`locked` = 1 AND NEW.`locked` IS NOT 1
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be unlocked');
END;
--> statement-breakpoint
-- SQLite does not fire delete triggers when REPLACE conflict resolution removes a row, so
-- INSERT OR REPLACE / UPDATE OR REPLACE could overwrite a locked link. Refuse any new row or
-- change that would collide with a locked link's id or slug.
CREATE TRIGGER `link_locked_no_replace_insert`
BEFORE INSERT ON `link`
WHEN EXISTS (
	SELECT 1 FROM `link` WHERE `locked` = 1 AND (`id` = NEW.`id` OR `slug` = NEW.`slug`)
)
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be replaced');
END;
--> statement-breakpoint
CREATE TRIGGER `link_locked_no_replace_update`
BEFORE UPDATE OF `id`, `slug` ON `link`
WHEN EXISTS (
	SELECT 1 FROM `link`
	WHERE `locked` = 1 AND `id` <> OLD.`id` AND (`id` = NEW.`id` OR `slug` = NEW.`slug`)
)
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be replaced');
END;
