-- Apply after 001_user_templates.sql as the table owner or a database admin.
-- For other installations, grant DELETE to the API role in DATABASE_URL.
DO $migration$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'med_admin') THEN
        GRANT DELETE ON public.user_templates TO med_admin;
    END IF;
END;
$migration$;
