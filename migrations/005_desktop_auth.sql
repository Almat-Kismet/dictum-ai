-- Apply before deploying the API with desktop authorization.
BEGIN;

ALTER TABLE public.user_sessions
    ADD COLUMN IF NOT EXISTS client_type varchar(7) NOT NULL DEFAULT 'web';

CREATE TABLE IF NOT EXISTS public.desktop_auth_grants (
    code_digest varchar(64) PRIMARY KEY,
    user_id varchar NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    browser_session_id varchar NOT NULL,
    kick_session_id varchar,
    port integer NOT NULL,
    code_challenge varchar(43) NOT NULL,
    expires_at timestamp NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_desktop_auth_grants_user_id
    ON public.desktop_auth_grants (user_id);
CREATE INDEX IF NOT EXISTS ix_desktop_auth_grants_expires_at
    ON public.desktop_auth_grants (expires_at);

DO $migration$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'med_admin') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON public.desktop_auth_grants TO med_admin;
    END IF;
END;
$migration$;

COMMIT;
