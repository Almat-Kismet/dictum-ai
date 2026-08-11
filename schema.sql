-- DROP SCHEMA public;

CREATE SCHEMA public AUTHORIZATION pg_database_owner;

COMMENT ON SCHEMA public IS 'standard public schema';

-- DROP SEQUENCE audit_logs_id_seq;

CREATE SEQUENCE audit_logs_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 2147483647
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE auth_codes_id_seq;

CREATE SEQUENCE auth_codes_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 2147483647
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE login_attempts_id_seq;

CREATE SEQUENCE login_attempts_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 2147483647
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE logs_id_seq;

CREATE SEQUENCE logs_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 2147483647
	START 1
	CACHE 1
	NO CYCLE;-- public.clinics definition

-- Drop table

-- DROP TABLE clinics;

CREATE TABLE clinics (
	id varchar DEFAULT uuid_generate_v4() NOT NULL,
	"name" varchar NOT NULL,
	billing_plan varchar NULL,
	created_at timestamp DEFAULT now() NOT NULL,
	CONSTRAINT clinics_pkey PRIMARY KEY (id)
);


-- public.tokens definition

-- Drop table

-- DROP TABLE tokens;

CREATE TABLE tokens (
	"token" varchar NOT NULL,
	created_at timestamp NOT NULL,
	CONSTRAINT tokens_pkey PRIMARY KEY (token)
);


-- public.users definition

-- Drop table

-- DROP TABLE users;

CREATE TABLE users (
	id varchar DEFAULT uuid_generate_v4() NOT NULL,
	clinic_id varchar NULL,
	email varchar NOT NULL,
	hashed_password varchar NOT NULL,
	full_name varchar NOT NULL,
	specialization varchar NULL,
	"role" varchar NOT NULL,
	is_active bool NOT NULL,
	created_at timestamp DEFAULT now() NOT NULL,
	is_temporary_password bool DEFAULT false NOT NULL,
	subscription_expires_at timestamp NULL,
	phone_number varchar NULL,
	total_consultations int4 DEFAULT 0 NOT NULL,
	total_audio_sec float8 DEFAULT 0.0 NOT NULL,
	CONSTRAINT users_pkey PRIMARY KEY (id),
	CONSTRAINT users_clinic_id_fkey FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX ix_users_email ON public.users USING btree (email);


-- public.audit_logs definition

-- Drop table

-- DROP TABLE audit_logs;

CREATE TABLE audit_logs (
	id serial4 NOT NULL,
	user_id varchar NULL,
	"action" varchar NOT NULL,
	job_id varchar NULL,
	ip_address varchar NULL,
	user_agent varchar NULL,
	details text NULL,
	created_at timestamp DEFAULT now() NOT NULL,
	CONSTRAINT audit_logs_pkey PRIMARY KEY (id),
	CONSTRAINT audit_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Table Triggers

create trigger audit_logs_append_only before
delete
    or
update
    on
    public.audit_logs for each row execute function prevent_append_only_mutation();


-- public.auth_codes definition

-- Drop table

-- DROP TABLE auth_codes;

CREATE TABLE auth_codes (
	id serial4 NOT NULL,
	user_id varchar NOT NULL,
	code varchar(6) NOT NULL,
	expires_at timestamp NOT NULL,
	CONSTRAINT auth_codes_pkey PRIMARY KEY (id),
	CONSTRAINT auth_codes_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);


-- public.jobs definition

-- Drop table

-- DROP TABLE jobs;

CREATE TABLE jobs (
	job_id varchar NOT NULL,
	user_id varchar NOT NULL,
	status varchar NOT NULL,
	encrypted_result bytea NULL,
	created_at timestamp NOT NULL,
	CONSTRAINT jobs_pkey PRIMARY KEY (job_id),
	CONSTRAINT jobs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX ix_jobs_user_id ON public.jobs USING btree (user_id);


-- public.login_attempts definition

-- Drop table

-- DROP TABLE login_attempts;

CREATE TABLE login_attempts (
	id serial4 NOT NULL,
	user_id varchar NOT NULL,
	attempts int4 DEFAULT 1 NULL,
	last_attempt timestamp NOT NULL,
	locked_until timestamp NULL,
	CONSTRAINT login_attempts_pkey PRIMARY KEY (id),
	CONSTRAINT login_attempts_user_id_key UNIQUE (user_id),
	CONSTRAINT login_attempts_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX ix_login_attempts_user_id ON public.login_attempts USING btree (user_id);


-- public.logs definition

-- Drop table

-- DROP TABLE logs;

CREATE TABLE logs (
	id serial4 NOT NULL,
	job_id varchar NOT NULL,
	user_id varchar NOT NULL,
	status varchar NOT NULL,
	duration_sec float8 NULL,
	file_size_mb float8 NULL,
	transcription_time_ms int4 NULL,
	llm_time_ms int4 NULL,
	total_processing_ms int4 NULL,
	model_transcribe varchar NULL,
	model_llm varchar NULL,
	instruction_len int4 NULL,
	result_len int4 NULL,
	error_stage varchar NULL,
	error_message text NULL,
	created_at timestamp NOT NULL,
	CONSTRAINT logs_pkey PRIMARY KEY (id),
	CONSTRAINT logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX ix_logs_job_id ON public.logs USING btree (job_id);
CREATE INDEX ix_logs_user_id ON public.logs USING btree (user_id);

-- Table Triggers

create trigger logs_append_only before
delete
    or
update
    on
    public.logs for each row execute function prevent_append_only_mutation();


-- public.user_sessions definition

-- Drop table

-- DROP TABLE user_sessions;

CREATE TABLE user_sessions (
	id varchar NOT NULL,
	user_id varchar NOT NULL,
	ip_address varchar NULL,
	user_agent varchar NULL,
	created_at timestamp DEFAULT now() NOT NULL,
	CONSTRAINT user_sessions_pkey PRIMARY KEY (id),
	CONSTRAINT user_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX ix_user_sessions_user_id ON public.user_sessions USING btree (user_id);


-- public.admin_doctor_stats_view source

CREATE OR REPLACE VIEW admin_doctor_stats_view
AS SELECT l.user_id,
    u.clinic_id,
    u.full_name,
    u.specialization,
    date_trunc('month'::text, l.created_at) AS month,
    count(l.id) AS total_jobs,
    count(
        CASE
            WHEN l.status::text = 'success'::text THEN 1
            ELSE NULL::integer
        END) AS successful_jobs,
    sum(l.duration_sec) AS total_audio_sec,
    sum(l.file_size_mb) AS total_mb
   FROM logs l
     JOIN users u ON l.user_id::text = u.id::text
  GROUP BY l.user_id, u.clinic_id, u.full_name, u.specialization, (date_trunc('month'::text, l.created_at));



-- DROP FUNCTION public.pgaudit_ddl_command_end();

CREATE OR REPLACE FUNCTION public.pgaudit_ddl_command_end()
 RETURNS event_trigger
 LANGUAGE c
 SECURITY DEFINER
 SET search_path TO 'pg_catalog, pg_temp'
AS '$libdir/pgaudit', $function$pgaudit_ddl_command_end$function$
;

-- DROP FUNCTION public.pgaudit_sql_drop();

CREATE OR REPLACE FUNCTION public.pgaudit_sql_drop()
 RETURNS event_trigger
 LANGUAGE c
 SECURITY DEFINER
 SET search_path TO 'pg_catalog, pg_temp'
AS '$libdir/pgaudit', $function$pgaudit_sql_drop$function$
;

-- DROP FUNCTION public.prevent_append_only_mutation();

CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    -- Полностью блокируем любые изменения (UPDATE)
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'Table % is append-only. Updates are not allowed.', TG_TABLE_NAME;
    
    -- Для удаления (DELETE) делаем исключение: разрешаем удалять только старье
    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.created_at < (NOW() - INTERVAL '1 year') THEN
            RETURN OLD; -- Разрешаем удаление
        ELSE
            RAISE EXCEPTION 'Table % is append-only. Cannot delete records newer than 1 year.', TG_TABLE_NAME;
        END IF;
    END IF;
    
    RETURN NULL;
END;
$function$
;

-- DROP FUNCTION public.uuid_generate_v1();

CREATE OR REPLACE FUNCTION public.uuid_generate_v1()
 RETURNS uuid
 LANGUAGE c
 PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_generate_v1$function$
;

-- DROP FUNCTION public.uuid_generate_v1mc();

CREATE OR REPLACE FUNCTION public.uuid_generate_v1mc()
 RETURNS uuid
 LANGUAGE c
 PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_generate_v1mc$function$
;

-- DROP FUNCTION public.uuid_generate_v3(uuid, text);

CREATE OR REPLACE FUNCTION public.uuid_generate_v3(namespace uuid, name text)
 RETURNS uuid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_generate_v3$function$
;

-- DROP FUNCTION public.uuid_generate_v4();

CREATE OR REPLACE FUNCTION public.uuid_generate_v4()
 RETURNS uuid
 LANGUAGE c
 PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_generate_v4$function$
;

-- DROP FUNCTION public.uuid_generate_v5(uuid, text);

CREATE OR REPLACE FUNCTION public.uuid_generate_v5(namespace uuid, name text)
 RETURNS uuid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_generate_v5$function$
;

-- DROP FUNCTION public.uuid_nil();

CREATE OR REPLACE FUNCTION public.uuid_nil()
 RETURNS uuid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_nil$function$
;

-- DROP FUNCTION public.uuid_ns_dns();

CREATE OR REPLACE FUNCTION public.uuid_ns_dns()
 RETURNS uuid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_ns_dns$function$
;

-- DROP FUNCTION public.uuid_ns_oid();

CREATE OR REPLACE FUNCTION public.uuid_ns_oid()
 RETURNS uuid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_ns_oid$function$
;

-- DROP FUNCTION public.uuid_ns_url();

CREATE OR REPLACE FUNCTION public.uuid_ns_url()
 RETURNS uuid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_ns_url$function$
;

-- DROP FUNCTION public.uuid_ns_x500();

CREATE OR REPLACE FUNCTION public.uuid_ns_x500()
 RETURNS uuid
 LANGUAGE c
 IMMUTABLE PARALLEL SAFE STRICT
AS '$libdir/uuid-ossp', $function$uuid_ns_x500$function$
;