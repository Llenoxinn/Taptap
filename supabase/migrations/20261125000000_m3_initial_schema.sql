-- M3 initial schema for Taptap (ARCHITECTURE.md §5)
-- No anon reads; intake writes via Edge Function service role; responders use RLS.

create extension if not exists postgis;

-- 1. Responder profiles (role is ALWAYS hard-coded 'pending' on sign-up)
create table if not exists public.profiles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    role text not null default 'pending' check (role in ('pending', 'responder')),
    created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (user_id, role)
    values (new.id, 'pending')
    on conflict (user_id) do nothing;
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

create or replace function public.is_responder()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1 from public.profiles
        where user_id = auth.uid() and role = 'responder'
    );
$$;

-- 2. Pseudonymous per-install sender keys (no names or phone numbers; P7)
create table if not exists public.senders (
    sender_key bytea primary key,
    first_seen timestamptz not null default now(),
    report_count integer not null default 0,
    flagged boolean not null default false
);

-- 3. Decrypted SOS reports
create table if not exists public.reports (
    msg_id uuid primary key,
    msg_prefix bigint not null,
    sender_key bytea not null references public.senders(sender_key),
    priority smallint not null check (priority in (0, 1, 2)),
    created_at timestamptz not null,
    received_at timestamptz not null default now(),
    lat double precision,
    lon double precision,
    location geography(Point, 4326),
    accuracy_m integer not null default 0,
    people smallint not null check (people between 1 and 255),
    injured smallint not null check (injured between 0 and people),
    expires_at timestamptz not null,
    flags integer not null default 0,
    note text not null default '',
    hops smallint not null check (hops between 0 and 16),
    is_test boolean not null default false,
    status text not null default 'new' check (status in ('new', 'acked', 'resolved', 'false')),
    acked_at timestamptz,
    acked_by uuid references auth.users(id),
    closed_at timestamptz
);

create index if not exists reports_msg_prefix_idx on public.reports (msg_prefix);
create index if not exists reports_queue_idx on public.reports (priority, created_at);
create index if not exists reports_sender_idx on public.reports (sender_key);

create or replace function public.sync_report_location()
returns trigger
language plpgsql
as $$
begin
    if new.lat is not null and new.lon is not null then
        new.location := ST_SetSRID(ST_MakePoint(new.lon, new.lat), 4326)::geography;
    else
        new.location := null;
    end if;
    return new;
end;
$$;

drop trigger if exists reports_sync_location on public.reports;
create trigger reports_sync_location
    before insert or update of lat, lon on public.reports
    for each row execute function public.sync_report_location();

-- Responders may only update lifecycle status/timestamps; non-status fields stay immutable.
create or replace function public.guard_responder_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is not null then
        if new.msg_id is distinct from old.msg_id
            or new.msg_prefix is distinct from old.msg_prefix
            or new.sender_key is distinct from old.sender_key
            or new.priority is distinct from old.priority
            or new.created_at is distinct from old.created_at
            or new.received_at is distinct from old.received_at
            or new.lat is distinct from old.lat
            or new.lon is distinct from old.lon
            or new.accuracy_m is distinct from old.accuracy_m
            or new.people is distinct from old.people
            or new.injured is distinct from old.injured
            or new.expires_at is distinct from old.expires_at
            or new.flags is distinct from old.flags
            or new.note is distinct from old.note
            or new.hops is distinct from old.hops
            or new.is_test is distinct from old.is_test
        then
            raise exception 'Responders may only update report lifecycle fields';
        end if;
    end if;

    if new.status = 'acked' then
        new.acked_at := coalesce(new.acked_at, now());
        new.acked_by := coalesce(new.acked_by, auth.uid());
        new.closed_at := null;
    elsif new.status in ('resolved', 'false') then
        new.closed_at := coalesce(new.closed_at, now());
    else
        new.acked_at := null;
        new.acked_by := null;
        new.closed_at := null;
    end if;

    if new.status = 'false' then
        update public.senders set flagged = true where sender_key = new.sender_key;
    end if;

    return new;
end;
$$;

drop trigger if exists reports_guard_update on public.reports;
create trigger reports_guard_update
    before update on public.reports
    for each row execute function public.guard_responder_update();

-- 4. Anonymous aggregate metrics kept after retention purge (no location, sender_key, note, or msg_id)
create table if not exists public.report_metrics (
    id bigserial primary key,
    priority smallint not null,
    hops smallint not null,
    latency_s integer not null,
    ack_latency_s integer,
    is_test boolean not null,
    day date not null
);

create or replace function public.record_report_metrics()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.report_metrics (priority, hops, latency_s, ack_latency_s, is_test, day)
    values (
        old.priority,
        old.hops,
        greatest(0, extract(epoch from (old.received_at - old.created_at))::integer),
        case
            when old.acked_at is not null then greatest(0, extract(epoch from (old.acked_at - old.created_at))::integer)
            else null
        end,
        old.is_test,
        old.received_at::date
    );
    return old;
end;
$$;

drop trigger if exists reports_record_metrics on public.reports;
create trigger reports_record_metrics
    before delete on public.reports
    for each row execute function public.record_report_metrics();

-- 5. Internal Edge Function tables (RLS enabled, service role only)
create table if not exists public.server_replies (
    ref_msg_id uuid not null,
    ref_prefix bigint not null,
    kind smallint not null check (kind in (2, 3)), -- 2 ACK, 3 RECEIPT
    ack_status smallint not null default 0,
    reply_prefix bigint not null,
    envelope bytea not null,
    expires_at timestamptz not null,
    primary key (ref_msg_id, kind, ack_status)
);

create index if not exists server_replies_ref_prefix_idx on public.server_replies (ref_prefix);

create table if not exists public.pending_updates (
    ref_msg_id uuid primary key,
    sender_key bytea not null,
    lat double precision not null,
    lon double precision not null,
    accuracy_m integer not null,
    expires_at timestamptz not null
);

create table if not exists public.intake_rate_log (
    id bigserial primary key,
    sender_key bytea not null,
    kind smallint not null check (kind in (0, 1)), -- 0 SOS, 1 UPDATE
    accepted_at timestamptz not null default now()
);

create index if not exists intake_rate_log_idx on public.intake_rate_log (sender_key, accepted_at);

-- Idempotent SOS intake RPC (ARCHITECTURE.md §5: never overwrites status/acked_at/acked_by)
create or replace function public.upsert_sos_report(
    p_msg_id uuid,
    p_msg_prefix bigint,
    p_sender_key bytea,
    p_priority smallint,
    p_created_at timestamptz,
    p_lat double precision,
    p_lon double precision,
    p_accuracy_m integer,
    p_people smallint,
    p_injured smallint,
    p_expires_at timestamptz,
    p_flags integer,
    p_note text,
    p_hops smallint,
    p_is_test boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
    v_is_new boolean := false;
    v_pending public.pending_updates%rowtype;
begin
    if exists (select 1 from public.reports where msg_id = p_msg_id) then
        update public.reports
        set hops = least(hops, p_hops)
        where msg_id = p_msg_id;
        return false;
    end if;

    v_is_new := true;
    insert into public.senders (sender_key, report_count)
    values (p_sender_key, 1)
    on conflict (sender_key) do update
    set report_count = public.senders.report_count + 1;

    insert into public.reports (
        msg_id, msg_prefix, sender_key, priority, created_at,
        lat, lon, accuracy_m, people, injured, expires_at,
        flags, note, hops, is_test
    )
    values (
        p_msg_id, p_msg_prefix, p_sender_key, p_priority, p_created_at,
        p_lat, p_lon, p_accuracy_m, p_people, p_injured, p_expires_at,
        p_flags, p_note, p_hops, p_is_test
    )
    on conflict (msg_id) do update
    set hops = least(public.reports.hops, excluded.hops);

    select * into v_pending
    from public.pending_updates
    where ref_msg_id = p_msg_id and sender_key = p_sender_key;

    if found then
        if p_lat is null or p_lon is null or v_pending.accuracy_m < p_accuracy_m then
            update public.reports
            set lat = v_pending.lat,
                lon = v_pending.lon,
                accuracy_m = v_pending.accuracy_m
            where msg_id = p_msg_id;
        end if;
        delete from public.pending_updates where ref_msg_id = p_msg_id;
    end if;

    return v_is_new;
end;
$$;

-- 6. Row-Level Security (no anon access)
alter table public.profiles enable row level security;
alter table public.senders enable row level security;
alter table public.reports enable row level security;
alter table public.report_metrics enable row level security;
alter table public.server_replies enable row level security;
alter table public.pending_updates enable row level security;
alter table public.intake_rate_log enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
    on public.profiles for select
    to authenticated
    using (auth.uid() = user_id);

drop policy if exists "reports_responder_select" on public.reports;
create policy "reports_responder_select"
    on public.reports for select
    to authenticated
    using (public.is_responder());

drop policy if exists "reports_responder_update" on public.reports;
create policy "reports_responder_update"
    on public.reports for update
    to authenticated
    using (public.is_responder())
    with check (public.is_responder());

-- Realtime for live responder queue/map
do $$
begin
    if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reports'
    ) then
        alter publication supabase_realtime add table public.reports;
    end if;
end $$;

-- 7. Retention purge (7 days test, 30 days closed/expired real)
create or replace function public.purge_expired_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    delete from public.reports
    where (is_test and received_at < now() - interval '7 days')
       or (not is_test and least(coalesce(closed_at, expires_at), expires_at) < now() - interval '30 days');

    delete from public.server_replies where expires_at < now() - interval '1 day';
    delete from public.pending_updates where expires_at < now() - interval '1 day';
    delete from public.intake_rate_log where accepted_at < now() - interval '2 hours';

    delete from public.senders s
    where not exists (select 1 from public.reports r where r.sender_key = s.sender_key);
end;
$$;

do $$
begin
    if exists (select 1 from pg_namespace where nspname = 'cron') then
        perform cron.unschedule('taptap_retention_purge');
        perform cron.schedule('taptap_retention_purge', '0 3 * * *', 'select public.purge_expired_data();');
    end if;
exception
    when others then null;
end $$;
