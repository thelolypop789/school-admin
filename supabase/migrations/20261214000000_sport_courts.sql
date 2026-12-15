-- กรอกคะแนนสด (เทเบิลเทนนิส): โต๊ะแข่งขัน + ลิงก์กรอกคะแนนต่อโต๊ะ + ป้ายคะแนนจอเดี่ยวทีละโต๊ะ
-- คนกรอกคะแนนไม่มีบัญชี (กรรมการ/นักเรียน): ใช้ลิงก์ที่มีรหัสโต๊ะ (token) ผ่าน edge function sport-score (service_role) เท่านั้น
-- anon ยังไม่มีสิทธิ์ใดๆ ในตาราง; ป้ายคะแนนรับ "สัญญาณ" ผ่าน Realtime broadcast (ไม่มีข้อมูลในสัญญาณ) แล้วดึงคะแนนจาก edge function
-- live = สถานะคู่ที่กำลังแข่งบนโต๊ะ (โครงสร้างอยู่ src/lib/score.ts: คู่ไหน ทีมไหน + log แต้มทีละลูก 'a'/'b')
-- จบคู่ → sport_score_finish บันทึกผล (จำนวนเกม) ลง sport_draws.state.results ให้ตารางกลุ่ม/สายอัปเดตเอง

create table public.sport_courts (
  id int primary key check (id between 1 and 40),
  label text not null default '' check (char_length(label) <= 40),
  token text unique check (token is null or token ~ '^[0-9a-f]{32}$'),
  token_expires timestamptz,
  live jsonb not null default '{}'::jsonb check (jsonb_typeof(live) = 'object' and pg_column_size(live) < 20000),
  version int not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.sport_courts enable row level security;
revoke all on public.sport_courts from anon, authenticated;
-- ไม่มี policy: อ่าน/เขียนผ่านฟังก์ชันข้างล่างเท่านั้น

-- ---------- บุคลากร ----------
-- รายการโต๊ะ: บุคลากรทุกคนเห็นคะแนนสด; ลิงก์กรอกคะแนน (token) เห็นเฉพาะผู้จัดการแข่งขัน
create or replace function public.sport_court_list() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare team boolean := public.sport_is_team();
begin
  if coalesce(public.my_role(), '') = '' then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'label', c.label, 'live', c.live, 'version', c.version, 'updated_at', c.updated_at,
      'token', case when team and c.token_expires > now() then c.token end,
      'token_expires', case when team then c.token_expires end
    ) order by c.id)
    from public.sport_courts c), '[]'::jsonb);
end $$;

create or replace function public.sport_court_save(p_id int, p_label text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  if p_id is null or p_id not between 1 and 40 then raise exception 'bad_request'; end if;
  insert into public.sport_courts (id, label) values (p_id, btrim(coalesce(p_label, '')))
  on conflict (id) do update set label = excluded.label;
end $$;

-- เปิดลิงก์กรอกคะแนนใหม่ (ลิงก์เดิมใช้ไม่ได้ทันที) อายุ p_days วัน
create or replace function public.sport_court_token(p_id int, p_days int default 7) returns text
language plpgsql security definer set search_path = '' as $$
declare t text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  update public.sport_courts
     set token = t, token_expires = now() + make_interval(days => greatest(1, least(coalesce(p_days, 7), 30)))
   where id = p_id;
  if not found then raise exception 'not_found'; end if;
  return t;
end $$;

create or replace function public.sport_court_revoke(p_id int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  update public.sport_courts set token = null, token_expires = null where id = p_id;
end $$;

create or replace function public.sport_court_delete(p_id int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  delete from public.sport_courts where id = p_id;
end $$;

-- เจ้าหน้าที่ล้างคะแนนสดของโต๊ะ (เช่น กรรมการกดผิดคู่)
create or replace function public.sport_court_clear(p_id int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  update public.sport_courts set live = '{}'::jsonb, version = version + 1, updated_at = now() where id = p_id;
end $$;

revoke all on function public.sport_court_list(), public.sport_court_save(int, text), public.sport_court_token(int, int),
  public.sport_court_revoke(int), public.sport_court_delete(int), public.sport_court_clear(int) from public, anon;
grant execute on function public.sport_court_list(), public.sport_court_save(int, text), public.sport_court_token(int, int),
  public.sport_court_revoke(int), public.sport_court_delete(int), public.sport_court_clear(int) to authenticated;

-- ---------- edge function sport-score (service_role เท่านั้น) ----------
create or replace function private.sport_court_by_token(p_token text) returns public.sport_courts
language sql stable security definer set search_path = '' as $$
  select c.* from public.sport_courts c
   where p_token ~ '^[0-9a-f]{32}$' and c.token = p_token and c.token_expires > now()
$$;
revoke all on function private.sport_court_by_token(text) from public, anon, authenticated;

-- หน้ากรอกคะแนน: โต๊ะ + รายการแข่งทั้งหมด (ชื่อโรงเรียน/ผล — ไม่มีข้อมูลส่วนบุคคล)
create or replace function public.sport_score_court(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.sport_courts;
begin
  c := private.sport_court_by_token(p_token);
  if c.id is null then raise exception 'not_found'; end if;
  return jsonb_build_object(
    'court', jsonb_build_object('id', c.id, 'label', c.label, 'live', c.live, 'version', c.version),
    'draws', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'title', d.title, 'state', d.state) order by d.id)
                         from public.sport_draws d), '[]'::jsonb));
end $$;

-- บันทึกสถานะคู่ที่กำลังแข่ง (ทุกแต้ม) — เครื่องเดียวต่อโต๊ะ เขียนทับได้เลย
create or replace function public.sport_score_live(p_token text, p_live jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare c public.sport_courts; v int;
begin
  c := private.sport_court_by_token(p_token);
  if c.id is null then raise exception 'not_found'; end if;
  if p_live is null or jsonb_typeof(p_live) <> 'object' or pg_column_size(p_live) >= 20000 then raise exception 'bad_request'; end if;
  update public.sport_courts set live = p_live, version = version + 1, updated_at = now()
   where id = c.id returning version into v;
  return v;
end $$;

-- จบคู่: บันทึกผล (จำนวนเกมที่ชนะ) ลงรายการแข่ง — ผลเก็บรหัสทีมไว้ ถ้าคู่เปลี่ยนภายหลังผลจะไม่ถูกใช้ (ฝั่งแอป)
create or replace function public.sport_score_finish(p_token text, p_draw bigint, p_match text, p_a text, p_b text, p_sa int, p_sb int) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.sport_courts; best int; need int;
begin
  c := private.sport_court_by_token(p_token);
  if c.id is null then raise exception 'not_found'; end if;
  if p_match !~ '^(g[0-3]m[1-3]|qf[1-4]|sf[12]|f|3p)$' or p_a !~ '^\d+-[12]$' or p_b !~ '^\d+-[12]$' or p_a = p_b then
    raise exception 'bad_request';
  end if;
  select coalesce(nullif((d.state->>'bestOf'), '')::int, 5) into best from public.sport_draws d where d.id = p_draw;
  if best is null then raise exception 'not_found'; end if;
  need := best / 2 + 1;
  if p_sa is null or p_sb is null or p_sa < 0 or p_sb < 0
     or not ((p_sa = need and p_sb < need) or (p_sb = need and p_sa < need)) then
    raise exception 'bad_score';
  end if;
  update public.sport_draws d
     set state = jsonb_set(
           case when jsonb_typeof(d.state->'results') = 'object' then d.state else jsonb_set(d.state, '{results}', '{}'::jsonb) end,
           array['results', p_match], jsonb_build_object('a', p_a, 'b', p_b, 'sa', p_sa, 'sb', p_sb)),
         version = version + 1, updated_by = null, updated_at = now()
   where d.id = p_draw;
end $$;

-- ป้ายคะแนนของโต๊ะ (สาธารณะผ่าน edge function: มีแค่ชื่อโรงเรียนกับคะแนน)
create or replace function public.sport_score_board(p_court int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'label', c.label, 'live', c.live, 'version', c.version, 'updated_at', c.updated_at)
    from public.sport_courts c where c.id = p_court
$$;

revoke all on function public.sport_score_court(text), public.sport_score_live(text, jsonb),
  public.sport_score_finish(text, bigint, text, text, text, int, int), public.sport_score_board(int) from public, anon, authenticated;
grant execute on function public.sport_score_court(text), public.sport_score_live(text, jsonb),
  public.sport_score_finish(text, bigint, text, text, text, int, int), public.sport_score_board(int) to service_role;

-- สัญญาณถึงป้ายคะแนน: broadcast ช่อง sport-court-<id> (ส่งแค่ version — ป้ายดึงคะแนนจริงจาก edge function
-- ใครส่งสัญญาณปลอมก็ทำได้แค่ให้ป้ายดึงข้อมูลซ้ำ) ส่งไม่สำเร็จก็ไม่ทำให้การบันทึกล้ม ป้ายมีดึงซ้ำเป็นระยะอยู่แล้ว
create or replace function private.sport_court_ping() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform realtime.send(jsonb_build_object('v', new.version), 'live', 'sport-court-' || new.id, false);
  exception when others then null;
  end;
  return null;
end $$;
create trigger sport_court_ping after update of live on public.sport_courts
  for each row when (old.version is distinct from new.version) execute function private.sport_court_ping();

-- โต๊ะเริ่มต้น 4 โต๊ะ (ยังไม่มีลิงก์กรอกคะแนน — เปิดในหน้า /sports)
insert into public.sport_courts (id, label) values (1, 'โต๊ะ 1'), (2, 'โต๊ะ 2'), (3, 'โต๊ะ 3'), (4, 'โต๊ะ 4')
on conflict do nothing;
