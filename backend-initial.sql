begin;
create table public.tournaments (
 id uuid primary key default gen_random_uuid(), name text not null,
 logo_url text, status text not null default 'draft' check(status in ('draft','published','closed')),
 created_at timestamptz not null default now()
);
create table public.categories (
 id uuid primary key default gen_random_uuid(), tournament_id uuid not null references public.tournaments(id),
 name text not null, rules jsonb not null default '{}'::jsonb,
 unique(tournament_id,name), unique(id,tournament_id)
);
create table public.teams (
 id uuid primary key default gen_random_uuid(), tournament_id uuid not null references public.tournaments(id),
 category_id uuid not null, name text not null,
 foreign key(category_id,tournament_id) references public.categories(id,tournament_id),
 unique(category_id,name), unique(id,tournament_id), unique(id,category_id)
);
create table public.players (
 id uuid primary key default gen_random_uuid(), team_id uuid not null references public.teams(id),
 display_name text not null, active boolean not null default true, unique(id,team_id)
);
create table public.memberships (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id),
 tournament_id uuid not null references public.tournaments(id), team_id uuid,
 role text not null check(role in ('admin','captain')),
 foreign key(team_id,tournament_id) references public.teams(id,tournament_id),
 check((role='admin' and team_id is null) or (role='captain' and team_id is not null))
);
create unique index membership_admin_unique on public.memberships(user_id,tournament_id) where role='admin';
create unique index membership_captain_unique on public.memberships(team_id) where role='captain';
create table public.courts (
 id uuid primary key default gen_random_uuid(), tournament_id uuid not null references public.tournaments(id),
 name text not null, enabled boolean not null default true, unique(tournament_id,name)
);
create table public.matches (
 id uuid primary key default gen_random_uuid(), tournament_id uuid not null references public.tournaments(id),
 category_id uuid not null, code text not null, team_a uuid, team_b uuid,
 scheduled_at timestamptz, phase text not null default 'Master',
 status text not null default 'scheduled' check(status in ('scheduled','open','playing','completed','suspended')),
 rules_snapshot jsonb not null default '{}'::jsonb,
 foreign key(category_id,tournament_id) references public.categories(id,tournament_id),
 foreign key(team_a,category_id) references public.teams(id,category_id),
 foreign key(team_b,category_id) references public.teams(id,category_id),
 check(team_a is null or team_b is null or team_a<>team_b), unique(tournament_id,code)
);
create table public.lineup_sheets (
 id uuid primary key default gen_random_uuid(), match_id uuid not null references public.matches(id),
 team_id uuid not null references public.teams(id),
 slots jsonb not null default '[]'::jsonb check(jsonb_typeof(slots)='array'),
 status text not null default 'draft' check(status in ('draft','awaiting_captain','submitted','approved')),
 submitted_by uuid references auth.users(id), captain_confirmed_by uuid references auth.users(id),
 approved_by uuid references auth.users(id), updated_at timestamptz not null default now(),
 unique(match_id,team_id)
);
create table public.results (
 id uuid primary key default gen_random_uuid(), match_id uuid not null references public.matches(id),
 position integer not null check(position>0), court_id uuid references public.courts(id),
 sets jsonb not null default '[]'::jsonb, winner_team uuid references public.teams(id),
 walkover boolean not null default false, updated_at timestamptz not null default now(),
 unique(match_id,position)
);
create table public.announcements (
 id uuid primary key default gen_random_uuid(), tournament_id uuid not null references public.tournaments(id),
 title text not null, body text not null, published boolean not null default false
);
create table public.audit_log (
 id bigint generated always as identity primary key, actor uuid, action text not null,
 entity_id uuid, created_at timestamptz not null default now()
);
create index teams_tournament on public.teams(tournament_id);
create index players_team on public.players(team_id);
create index matches_tournament on public.matches(tournament_id);
create index memberships_user on public.memberships(user_id);
create index sheets_match on public.lineup_sheets(match_id);

create function public.is_tournament_admin(tid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.memberships where tournament_id=tid and user_id=auth.uid() and role='admin')
$$;
create function public.is_team_captain(team uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.memberships where team_id=team and user_id=auth.uid() and role='captain')
$$;
create function public.is_tournament_public(tid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tournaments where id=tid and status in ('published','closed'))
$$;
create function public.match_sheets_released(mid uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(
 select 1 from public.matches m
 join public.lineup_sheets a on a.match_id=m.id and a.team_id=m.team_a and a.status='approved'
 join public.lineup_sheets b on b.match_id=m.id and b.team_id=m.team_b and b.status='approved'
 where m.id=mid and public.is_tournament_public(m.tournament_id))
$$;
revoke all on function public.is_tournament_admin(uuid),public.is_team_captain(uuid),public.is_tournament_public(uuid),public.match_sheets_released(uuid) from public;
grant execute on function public.is_tournament_admin(uuid),public.is_team_captain(uuid),public.is_tournament_public(uuid),public.match_sheets_released(uuid) to anon,authenticated;

do $$
declare tab text;
begin
 foreach tab in array array['tournaments','categories','teams','players','memberships','courts','matches','lineup_sheets','results','announcements','audit_log'] loop
  execute format('alter table public.%I enable row level security',tab);
  execute format('revoke all on table public.%I from anon,authenticated',tab);
 end loop;
end $$;
grant select on public.tournaments,public.categories,public.teams,public.players,public.courts,public.matches,public.results,public.announcements,public.lineup_sheets to anon,authenticated;
grant select on public.memberships to authenticated;
grant insert,update on public.tournaments,public.categories,public.teams,public.players,public.courts,public.matches,public.results,public.announcements to authenticated;

create policy tournament_read on public.tournaments for select using(status in ('published','closed') or public.is_tournament_admin(id));
create policy tournament_update on public.tournaments for update to authenticated using(public.is_tournament_admin(id)) with check(public.is_tournament_admin(id));
create policy membership_self_read on public.memberships for select to authenticated using(user_id=auth.uid());
create policy category_read on public.categories for select using(public.is_tournament_public(tournament_id) or public.is_tournament_admin(tournament_id));
create policy category_admin on public.categories for all to authenticated using(public.is_tournament_admin(tournament_id)) with check(public.is_tournament_admin(tournament_id));
create policy team_read on public.teams for select using(public.is_tournament_public(tournament_id) or public.is_tournament_admin(tournament_id) or public.is_team_captain(id));
create policy team_admin on public.teams for all to authenticated using(public.is_tournament_admin(tournament_id)) with check(public.is_tournament_admin(tournament_id));
create policy player_read on public.players for select using(exists(select 1 from public.teams t where t.id=team_id and (public.is_tournament_public(t.tournament_id) or public.is_tournament_admin(t.tournament_id) or public.is_team_captain(t.id))));
create policy player_admin on public.players for all to authenticated using(exists(select 1 from public.teams t where t.id=team_id and public.is_tournament_admin(t.tournament_id))) with check(exists(select 1 from public.teams t where t.id=team_id and public.is_tournament_admin(t.tournament_id)));
create policy court_read on public.courts for select using(public.is_tournament_public(tournament_id) or public.is_tournament_admin(tournament_id));
create policy court_admin on public.courts for all to authenticated using(public.is_tournament_admin(tournament_id)) with check(public.is_tournament_admin(tournament_id));
create policy match_read on public.matches for select using(public.is_tournament_public(tournament_id) or public.is_tournament_admin(tournament_id));
create policy match_admin on public.matches for all to authenticated using(public.is_tournament_admin(tournament_id)) with check(public.is_tournament_admin(tournament_id));
create policy sheet_read on public.lineup_sheets for select using(
 public.match_sheets_released(match_id) or public.is_team_captain(team_id) or
 exists(select 1 from public.matches m where m.id=match_id and public.is_tournament_admin(m.tournament_id)));
create policy result_read on public.results for select using(exists(select 1 from public.matches m where m.id=match_id and (public.is_tournament_public(m.tournament_id) or public.is_tournament_admin(m.tournament_id))));
create policy result_admin on public.results for all to authenticated using(exists(select 1 from public.matches m where m.id=match_id and public.is_tournament_admin(m.tournament_id))) with check(exists(select 1 from public.matches m where m.id=match_id and public.is_tournament_admin(m.tournament_id) and (winner_team is null or winner_team=m.team_a or winner_team=m.team_b) and (court_id is null or exists(select 1 from public.courts c where c.id=court_id and c.tournament_id=m.tournament_id))));
create policy announcement_read on public.announcements for select using((published and public.is_tournament_public(tournament_id)) or public.is_tournament_admin(tournament_id));
create policy announcement_admin on public.announcements for all to authenticated using(public.is_tournament_admin(tournament_id)) with check(public.is_tournament_admin(tournament_id));
-- Membership provisioning, audit writes, and lineup writes remain server-only.
insert into public.tournaments(id,name,status) values('00000000-0000-4000-8000-000000000001','Pré-Veteranos · ambiente de preparação','draft');
commit;
select count(*) as tables_with_rls from pg_tables where schemaname='public' and rowsecurity;
