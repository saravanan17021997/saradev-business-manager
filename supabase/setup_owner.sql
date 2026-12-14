-- =====================================================================
-- SaraDev Business Manager — make yourself the OWNER (run ONCE)
--
-- 1. First create your login: Studio → Authentication → Users → Add user
--    (email + password, tick "Auto confirm user").
-- 2. Replace the email below with that login's email.
-- 3. Run this in Studio → SQL Editor.
--
-- After this, add other people (e.g. a second person) from the app:
-- Settings → Users → Add member (they also need a login first).
-- =====================================================================

insert into saradev.members (user_id, email, full_name, role)
select id, email, email, 'owner'
from auth.users
where lower(email) = lower('YOUR-EMAIL@example.com')
on conflict (user_id) do update set role = 'owner';

-- Check: this should show your email with role "owner".
select email, role from saradev.members;
