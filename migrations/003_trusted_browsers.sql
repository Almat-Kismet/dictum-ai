-- Run the entire script in DBeaver before deploying the updated backend.
BEGIN;

CREATE TABLE IF NOT EXISTS public.trusted_browsers (
    token_digest varchar(64) PRIMARY KEY,
    user_id varchar NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    last_login_at timestamp NOT NULL
);

CREATE INDEX IF NOT EXISTS ix_trusted_browsers_user_id
    ON public.trusted_browsers (user_id);
CREATE INDEX IF NOT EXISTS ix_trusted_browsers_last_login_at
    ON public.trusted_browsers (last_login_at);

COMMIT;