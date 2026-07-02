-- public.clinics definition
-- Drop table
-- DROP TABLE clinics;

create table clinics (
	id varchar default uuid_generate_v4() not null,
	"name" varchar not null,
	billing_plan varchar null,
	created_at timestamp default now() not null,
	constraint clinics_pkey primary key (id)
);
-- public.tokens definition
-- Drop table
-- DROP TABLE tokens;

create table tokens (
	"token" varchar not null,
	created_at timestamp not null,
	constraint tokens_pkey primary key (token)
);
-- public.users definition
-- Drop table
-- DROP TABLE users;

create table users (
	id varchar default uuid_generate_v4() not null,
	clinic_id varchar null,
	email varchar not null,
	hashed_password varchar not null,
	full_name varchar not null,
	specialization varchar null,
	"role" varchar not null,
	is_active bool not null,
	created_at timestamp default now() not null,
	is_temporary_password bool default false not null,
	subscription_expires_at timestamp null,
	constraint users_pkey primary key (id),
	constraint users_clinic_id_fkey foreign key (clinic_id) references clinics(id) on
delete
    cascade
);

create unique index ix_users_email on
public.users
    using btree (email);
-- public.audit_logs definition
-- Drop table
-- DROP TABLE audit_logs;

create table audit_logs (
	id serial4 not null,
	user_id varchar null,
	"action" varchar not null,
	job_id varchar null,
	ip_address varchar null,
	user_agent varchar null,
	details text null,
	created_at timestamp default now() not null,
	constraint audit_logs_pkey primary key (id),
	constraint audit_logs_user_id_fkey foreign key (user_id) references users(id) on
delete
    set
    null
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

create table auth_codes (
	id serial4 not null,
	user_id varchar not null,
	code varchar(6) not null,
	expires_at timestamp not null,
	constraint auth_codes_pkey primary key (id),
	constraint auth_codes_user_id_fkey foreign key (user_id) references users(id) on
delete
    cascade
);
-- public.jobs definition
-- Drop table
-- DROP TABLE jobs;

create table jobs (
	job_id varchar not null,
	user_id varchar not null,
	status varchar not null,
	encrypted_result bytea null,
	created_at timestamp not null,
	constraint jobs_pkey primary key (job_id),
	constraint jobs_user_id_fkey foreign key (user_id) references users(id) on
delete
    cascade
);

create index ix_jobs_user_id on
public.jobs
    using btree (user_id);
-- public.login_attempts definition
-- Drop table
-- DROP TABLE login_attempts;

create table login_attempts (
	id serial4 not null,
	user_id varchar not null,
	attempts int4 default 1 null,
	last_attempt timestamp not null,
	locked_until timestamp null,
	constraint login_attempts_pkey primary key (id),
	constraint login_attempts_user_id_key unique (user_id),
	constraint login_attempts_user_id_fkey foreign key (user_id) references users(id) on
delete
    cascade
);

create index ix_login_attempts_user_id on
public.login_attempts
    using btree (user_id);
-- public.logs definition
-- Drop table
-- DROP TABLE logs;

create table logs (
	id serial4 not null,
	job_id varchar not null,
	user_id varchar not null,
	status varchar not null,
	duration_sec float8 null,
	file_size_mb float8 null,
	transcription_time_ms int4 null,
	llm_time_ms int4 null,
	total_processing_ms int4 null,
	model_transcribe varchar null,
	model_llm varchar null,
	instruction_len int4 null,
	result_len int4 null,
	error_stage varchar null,
	error_message text null,
	created_at timestamp not null,
	constraint logs_pkey primary key (id),
	constraint logs_user_id_fkey foreign key (user_id) references users(id) on
delete
    set
    null
);

create index ix_logs_job_id on
public.logs
    using btree (job_id);

create index ix_logs_user_id on
public.logs
    using btree (user_id);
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

create table user_sessions (
	id varchar not null,
	user_id varchar not null,
	ip_address varchar null,
	user_agent varchar null,
	created_at timestamp default now() not null,
	constraint user_sessions_pkey primary key (id),
	constraint user_sessions_user_id_fkey foreign key (user_id) references users(id) on
delete
    cascade
);

create index ix_user_sessions_user_id on
public.user_sessions
    using btree (user_id);
