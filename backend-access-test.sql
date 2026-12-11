-- Temporary fixtures: every change is rolled back. Run after backend-initial.sql.
begin;
insert into public.tournaments(id,name,status) values('10000000-0000-4000-8000-000000000001','TESTE DE ACESSO','published');
insert into public.categories(id,tournament_id,name) values('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','TESTE');
insert into public.teams(id,tournament_id,category_id,name) values
('10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','Equipe A'),
('10000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','Equipe B');
insert into public.matches(id,tournament_id,category_id,code,team_a,team_b) values('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','TESTE','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004');
insert into public.lineup_sheets(match_id,team_id,status) values
('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000003','approved'),
('10000000-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000000004','submitted');
set local role anon;
do $$ begin
 if (select count(*) from public.lineup_sheets where match_id='10000000-0000-4000-8000-000000000005')<>0 then raise exception 'Single approval exposed sheets'; end if;
 if (select count(*) from public.teams where tournament_id='10000000-0000-4000-8000-000000000001')<>2 then raise exception 'Public teams unavailable'; end if;
 if exists(select 1 from public.tournaments where id='00000000-0000-4000-8000-000000000001') then raise exception 'Draft exposed'; end if;
 if has_table_privilege(current_user,'public.lineup_sheets','INSERT') then raise exception 'Anonymous write allowed'; end if;
end $$;
reset role;
set local role authenticated;
do $$ begin
 if (select count(*) from public.lineup_sheets where match_id='10000000-0000-4000-8000-000000000005')<>0 then raise exception 'Unassigned user can read sheets'; end if;
 begin
  insert into public.teams(tournament_id,category_id,name) values('10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','Unauthorized');
  raise exception 'Unassigned user can write';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
update public.lineup_sheets set status='approved' where match_id='10000000-0000-4000-8000-000000000005';
set local role anon;
do $$ begin
 if (select count(*) from public.lineup_sheets where match_id='10000000-0000-4000-8000-000000000005')<>2 then raise exception 'Joint approval did not release both sheets'; end if;
end $$;
reset role;
rollback;
select 'PASS: public read, draft isolation, approval gate, unauthorized write denied; fixtures rolled back' as verification;
