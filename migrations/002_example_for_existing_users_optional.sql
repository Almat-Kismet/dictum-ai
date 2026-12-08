-- OPTIONAL: run only if existing accounts should also receive the example.
-- Apply 001_user_templates.sql first. Accounts with any template are skipped.
-- Safe to rerun; edited examples are not overwritten.
BEGIN;
SET LOCAL search_path = public, pg_catalog;

INSERT INTO user_templates (id, user_id, name, prompt)
SELECT 'example:' || u.id, u.id, 'Первичный приём (пример)',
       dictum_example_template_prompt()
FROM users AS u
WHERE NOT EXISTS (SELECT 1 FROM user_templates AS t WHERE t.user_id = u.id)
ON CONFLICT (id) DO NOTHING;

COMMIT;
