-- A locked link can never be unlocked or deleted. Enforced in the database so no code path
-- (including a race between lock and delete) can bypass it.
CREATE TRIGGER `link_locked_no_delete`
BEFORE DELETE ON `link`
WHEN OLD.`locked` = 1
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `link_locked_no_unlock`
BEFORE UPDATE OF `locked` ON `link`
WHEN OLD.`locked` = 1 AND NEW.`locked` <> 1
BEGIN
	SELECT RAISE(ABORT, 'Locked links cannot be unlocked');
END;