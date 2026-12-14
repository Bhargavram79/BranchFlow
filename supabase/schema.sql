-- Operational schema for anonymized branch analytics.
-- Do not put customer names, account numbers, contact details, or raw identifiers here.

create extension if not exists pgcrypto;

create table if not exists public.branches (
  id text primary key,
  name text not null,
  region text not null,
  active boolean not null default true
);

create table if not exists public.service_categories (
  code text primary key,
  display_name text not null unique,
  complexity smallint not null default 1 check (complexity between 1 and 5)
);

create table if not exists public.branch_visits (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null references public.branches(id),
  service_code text not null references public.service_categories(code),
  arrived_at timestamptz not null,
  appointment_id uuid,
  source text not null default 'synthetic',
  created_at timestamptz not null default now()
);
create index if not exists branch_visits_branch_arrived_idx
  on public.branch_visits (branch_id, arrived_at);

create table if not exists public.queue_tokens (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null references public.branches(id),
  service_code text not null references public.service_categories(code),
  issued_at timestamptz not null,
  called_at timestamptz,
  service_started_at timestamptz,
  completed_at timestamptz,
  status text not null check (status in ('waiting', 'called', 'serving', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  check (called_at is null or called_at >= issued_at),
  check (service_started_at is null or called_at is null or service_started_at >= called_at),
  check (completed_at is null or service_started_at is null or completed_at >= service_started_at)
);
create index if not exists queue_tokens_branch_service_status_idx
  on public.queue_tokens (branch_id, service_code, status);

create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null references public.branches(id),
  service_code text not null references public.service_categories(code),
  scheduled_at timestamptz not null,
  status text not null check (status in ('booked', 'arrived', 'no_show', 'cancelled', 'completed')),
  customer_segment text check (customer_segment in ('standard', 'senior', 'high_value', 'digital_assisted')),
  created_at timestamptz not null default now()
);
create index if not exists appointments_branch_time_idx
  on public.appointments (branch_id, scheduled_at);

create table if not exists public.staff_roster (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null references public.branches(id),
  staff_ref text not null,
  shift_start timestamptz not null,
  shift_end timestamptz not null,
  availability text not null check (availability in ('available', 'busy', 'break', 'absent')),
  unique (branch_id, staff_ref, shift_start),
  check (shift_end > shift_start)
);
create table if not exists public.staff_skills (
  staff_id uuid not null references public.staff_roster(id) on delete cascade,
  service_code text not null references public.service_categories(code),
  primary key (staff_id, service_code)
);
create index if not exists staff_roster_branch_shift_idx
  on public.staff_roster (branch_id, shift_start, shift_end);

create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  branch_id text not null references public.branches(id),
  service_code text references public.service_categories(code),
  received_at timestamptz not null default now(),
  rating smallint check (rating between 1 and 5),
  topic text,
  sentiment text check (sentiment in ('positive', 'neutral', 'negative')),
  redacted_comment text check (redacted_comment is null or length(redacted_comment) <= 2000),
  created_at timestamptz not null default now()
);
create index if not exists feedback_branch_received_idx
  on public.feedback (branch_id, received_at);

insert into public.service_categories (code, display_name, complexity) values
  ('teller', 'Teller', 1),
  ('loans', 'Loans', 4),
  ('account_services', 'Account Services', 2),
  ('advisory', 'Advisory', 3)
on conflict (code) do nothing;

insert into public.branches (id, name, region) values
  ('central', 'Central Branch', 'Downtown'),
  ('riverside', 'Riverside Branch', 'North District'),
  ('westend', 'West End Branch', 'West District')
on conflict (id) do nothing;

create or replace view public.queue_wait_metrics as
select
  id as token_id,
  branch_id,
  service_code,
  status,
  case when called_at is not null then
    extract(epoch from (called_at - issued_at)) / 60.0
  end as queue_wait_minutes,
  case when completed_at is not null and service_started_at is not null then
    extract(epoch from (completed_at - service_started_at)) / 60.0
  end as service_duration_minutes
from public.queue_tokens;

create or replace view public.hourly_branch_arrivals as
select
  branch_id,
  date_trunc('hour', arrived_at) as arrival_hour,
  service_code,
  count(*)::integer as arrivals
from public.branch_visits
group by branch_id, date_trunc('hour', arrived_at), service_code;

create or replace view public.appointment_attendance as
select
  branch_id,
  date_trunc('hour', scheduled_at) as appointment_hour,
  service_code,
  count(*)::integer as total_appointments,
  count(*) filter (where status = 'no_show')::integer as no_shows
from public.appointments
group by branch_id, date_trunc('hour', scheduled_at), service_code;
