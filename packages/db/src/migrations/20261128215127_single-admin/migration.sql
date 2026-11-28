-- Only one account (the admin) may ever exist. Enforced in the database so concurrent sign-ups
-- cannot both succeed.
CREATE TRIGGER `user_single_admin`
BEFORE INSERT ON `user`
WHEN (SELECT count(*) FROM `user`) >= 1
BEGIN
	SELECT RAISE(ABORT, 'Sign-ups are disabled');
END;
