"""Example template and database triggers shared by schema setup and the demo."""

DEFAULT_TEMPLATE_NAME = "Первичный приём (пример)"
DEFAULT_TEMPLATE_PROMPT = """Если консультация велась на русском языке (или преобладал русский), выводи протокол на русском языке по следующей структуре:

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

6. Plan & Recommendations:"""

# IDs are varchar, like users.id. A stable prefix avoids an extension dependency.
# The trigger runs only on account creation, never on login or template edits.
POSTGRES_TEMPLATE_STATEMENTS = (
    f"""CREATE OR REPLACE FUNCTION dictum_example_template_prompt()
RETURNS text LANGUAGE sql IMMUTABLE AS $function$
    SELECT $prompt${DEFAULT_TEMPLATE_PROMPT}$prompt$::text;
$function$;""",
    f"""CREATE OR REPLACE FUNCTION dictum_create_example_template()
RETURNS trigger LANGUAGE plpgsql SET search_path FROM CURRENT AS $function$
BEGIN
    INSERT INTO user_templates (id, user_id, name, prompt)
    VALUES ('example:' || NEW.id, NEW.id, '{DEFAULT_TEMPLATE_NAME}',
            dictum_example_template_prompt());
    RETURN NEW;
END;
$function$;""",
    "DROP TRIGGER IF EXISTS users_create_example_template ON users;",
    """CREATE TRIGGER users_create_example_template
AFTER INSERT ON users FOR EACH ROW
EXECUTE FUNCTION dictum_create_example_template();""",
)

# SQLite is used by the disposable local demo and backend tests.
_SQLITE_PROMPT = DEFAULT_TEMPLATE_PROMPT.replace("'", "''")
SQLITE_TEMPLATE_TRIGGER = f"""CREATE TRIGGER users_create_example_template
AFTER INSERT ON users FOR EACH ROW
BEGIN
    INSERT INTO user_templates (id, user_id, name, prompt)
    VALUES ('example:' || NEW.id, NEW.id, '{DEFAULT_TEMPLATE_NAME}',
            '{_SQLITE_PROMPT}');
END;"""
