-- Dictum AI: persistent private templates and one example for NEW accounts.
-- Run the entire file as a SQL script in DBeaver BEFORE deploying the backend.
-- Safe to rerun. Existing users and templates are not changed.
-- Requires permission to create tables/functions/triggers in public.
BEGIN;
SET LOCAL search_path = public, pg_catalog;

CREATE TABLE IF NOT EXISTS user_templates (
    id varchar NOT NULL PRIMARY KEY,
    user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name varchar(120) NOT NULL,
    prompt text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT user_templates_name_check
        CHECK (length(name) BETWEEN 1 AND 120 AND length(trim(name)) > 0),
    CONSTRAINT user_templates_prompt_check
        CHECK (length(prompt) BETWEEN 1 AND 15000 AND length(trim(prompt)) > 0)
);
CREATE INDEX IF NOT EXISTS ix_user_templates_user_updated
    ON user_templates (user_id, updated_at);

CREATE OR REPLACE FUNCTION dictum_example_template_prompt()
RETURNS text LANGUAGE sql IMMUTABLE AS $function$
    SELECT $prompt$Если консультация велась на русском языке (или преобладал русский), выводи протокол на русском языке по следующей структуре:

1. Жалобы:

2. Анамнез заболевания:

3. Анамнез жизни:

4. Объективный статус:

5. Предварительный диагноз:

6. Назначения и рекомендации:


Егер консультация қазақ тілінде өтсе (немесе басым бөлігі қазақша болса), хаттаманы қазақ тілінде келесі құрылым бойынша шығар:

1. Шағымдары:

2. Аурудың анамнезі:

3. Өмір анамнезі:

4. Объективті статус:

5. Алдын ала диагноз:

6. Тағайындаулар мен ұсынымдар:


If the consultation was conducted in English (or English was predominant), output the SOAP/consultation note in English using the following structure:

1. Chief Complaint (CC):

2. History of Present Illness (HPI):

3. Past Medical History (PMH):

4. Physical Examination (Objective):

5. Impression / Preliminary Diagnosis:

6. Plan & Recommendations:$prompt$::text;
$function$;

CREATE OR REPLACE FUNCTION dictum_create_example_template()
RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $function$
BEGIN
    INSERT INTO user_templates (id, user_id, name, prompt)
    VALUES ('example:' || NEW.id, NEW.id, 'Первичный приём (пример)',
            dictum_example_template_prompt());
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS users_create_example_template ON users;

CREATE TRIGGER users_create_example_template
AFTER INSERT ON users FOR EACH ROW
EXECUTE FUNCTION dictum_create_example_template();

COMMIT;
