-- ============================================================================
-- Billing (Premium subscription + Auto Apply credits) and draft approval.
--
-- Billing state deliberately does NOT live on public.profiles: the
-- profiles_update_own policy lets a user update ANY column of their own
-- profile row, so a plan or credit balance stored there could be granted
-- by the user to themselves with a single REST call. billing_accounts and
-- credit_ledger are readable by their owner but have no insert/update/
-- delete policies at all — only the service role (Stripe webhook) and the
-- narrowly-scoped security definer functions below can change them.
-- ============================================================================

create table if not exists public.billing_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'premium')),
  auto_apply_credits integer not null default 5,
  stripe_customer_id text unique,
  stripe_subscription_id text,
  subscription_status text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.billing_accounts enable row level security;
create policy billing_accounts_select_own on public.billing_accounts
  for select using (auth.uid() = user_id or public.is_admin());

create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  delta integer not null,
  reason text not null check (reason in (
    'signup_grant', 'pack_purchase', 'subscription_grant', 'auto_apply', 'admin_adjustment'
  )),
  application_id uuid references public.applications(id) on delete set null,
  stripe_event_id text,
  created_at timestamptz not null default now()
);

create index if not exists credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);
-- An application is charged at most once, however many times it is retried.
create unique index if not exists credit_ledger_one_charge_per_application
  on public.credit_ledger (application_id) where reason = 'auto_apply';
-- A Stripe event grants credits at most once, however many times Stripe retries it.
create unique index if not exists credit_ledger_one_grant_per_event
  on public.credit_ledger (stripe_event_id) where stripe_event_id is not null;

alter table public.credit_ledger enable row level security;
create policy credit_ledger_select_own on public.credit_ledger
  for select using (auth.uid() = user_id or public.is_admin());

-- Processed Stripe webhook events (idempotency). Service role only.
create table if not exists public.stripe_events (
  id text primary key,
  type text not null,
  created_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;

-- Every new profile gets a free billing account with the starter credits.
create or replace function public.handle_new_profile_billing()
returns trigger as $$
begin
  insert into public.billing_accounts (user_id) values (new.id) on conflict (user_id) do nothing;
  insert into public.credit_ledger (user_id, delta, reason) values (new.id, 5, 'signup_grant');
  return new;
end;
$$ language plpgsql security definer set search_path = public;

drop trigger if exists on_profile_created_billing on public.profiles;
create trigger on_profile_created_billing
  after insert on public.profiles
  for each row execute function public.handle_new_profile_billing();

-- Backfill existing users.
insert into public.billing_accounts (user_id)
select id from public.profiles
on conflict (user_id) do nothing;

insert into public.credit_ledger (user_id, delta, reason)
select p.id, 5, 'signup_grant' from public.profiles p
where not exists (
  select 1 from public.credit_ledger l where l.user_id = p.id and l.reason = 'signup_grant'
);

-- ----------------------------------------------------------------------------
-- charge_auto_apply_credit: called by the application engine only AFTER a
-- provider has confirmed a real submission. Charging after success (never
-- before) means there is nothing to refund, so no user-callable refund
-- function exists that could be abused to mint credits. Callable by the
-- application's owner (synchronous swipe route) or the service role
-- (background worker); a caller can only ever DEcrement, and only once
-- per application thanks to credit_ledger_one_charge_per_application.
-- Returns true when a charge was recorded, false when this application
-- had already been charged.
-- ----------------------------------------------------------------------------
create or replace function public.charge_auto_apply_credit(p_application_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_inserted integer;
begin
  select user_id into v_user_id from public.applications where id = p_application_id;
  if v_user_id is null then
    raise exception 'application_not_found';
  end if;

  if not (auth.uid() = v_user_id or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'not_authorized';
  end if;

  insert into public.credit_ledger (user_id, delta, reason, application_id)
  values (v_user_id, -1, 'auto_apply', p_application_id)
  on conflict (application_id) where reason = 'auto_apply' do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    return false;
  end if;

  update public.billing_accounts
  set auto_apply_credits = greatest(auto_apply_credits - 1, 0), updated_at = now()
  where user_id = v_user_id;
  return true;
end;
$$;

revoke all on function public.charge_auto_apply_credit(uuid) from public;
grant execute on function public.charge_auto_apply_credit(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- grant_auto_apply_credits: service role only (the Stripe webhook). Atomic
-- ledger insert + balance increment, idempotent per Stripe event id.
-- Returns true when credits were granted, false for a duplicate event.
-- ----------------------------------------------------------------------------
create or replace function public.grant_auto_apply_credits(
  p_user_id uuid,
  p_amount integer,
  p_reason text,
  p_stripe_event_id text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer;
begin
  if p_amount <= 0 then
    raise exception 'amount_must_be_positive';
  end if;

  insert into public.credit_ledger (user_id, delta, reason, stripe_event_id)
  values (p_user_id, p_amount, p_reason, p_stripe_event_id)
  on conflict (stripe_event_id) where stripe_event_id is not null do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    return false;
  end if;

  insert into public.billing_accounts (user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.billing_accounts
  set auto_apply_credits = auto_apply_credits + p_amount, updated_at = now()
  where user_id = p_user_id;
  return true;
end;
$$;

revoke all on function public.grant_auto_apply_credits(uuid, integer, text, text) from public;
grant execute on function public.grant_auto_apply_credits(uuid, integer, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- Draft approval: "ask me before each application is sent".
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists review_drafts_before_submit boolean not null default false;

alter table public.applications
  add column if not exists drafts_approved_at timestamptz;

alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications add constraint applications_status_check check (status in (
  'interested', 'queued', 'applying', 'awaiting_approval', 'submitted', 'failed',
  'manual_required', 'interview', 'offer', 'rejected', 'withdrawn'
));
