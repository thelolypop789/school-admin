-- จับสลากไขว้สายการแข่งขันกีฬา (เทเบิลเทนนิส 12 ทีม 4 กลุ่ม → น็อกเอาต์ 8 ทีม)
-- ตรรกะการจับ/ตารางคะแนน/สายอยู่ฝั่งแอป (src/lib/sportDraw.ts) เก็บทั้งรายการเป็น jsonb ก้อนเดียว
-- เขียนผ่าน RPC เท่านั้น กันบันทึกทับกันด้วย version (เปิดหลายเครื่องพร้อมกันตอนจับบนจอใหญ่)

create table public.sport_draws (
  id bigint generated always as identity primary key,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state) = 'object' and pg_column_size(state) < 200000),
  version int not null default 1,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.sport_draws enable row level security;
revoke all on public.sport_draws from anon, authenticated;
grant select on public.sport_draws to authenticated;
-- บุคลากรทุกคนดูผลจับสลาก/ตารางแข่งได้
create policy sport_draws_read on public.sport_draws for select to authenticated using (public.my_role() is not null);

-- ผู้จัดการแข่งขัน (ตรงกับ isSportTeam ใน src/lib/sportDraw.ts)
create or replace function public.sport_is_team() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_roles() && array['admin','ga_head','facilities_head']::text[], false)
$$;

create or replace function public.sport_draw_create(p_title text, p_state jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  insert into public.sport_draws (title, state, created_by, updated_by)
  values (btrim(p_title), coalesce(p_state, '{}'::jsonb), auth.uid(), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- บันทึกทั้งก้อน ต้องส่ง version ที่อ่านมา ถ้ามีคนบันทึกก่อน → stale_version (แอปโหลดใหม่)
create or replace function public.sport_draw_save(p_id bigint, p_version int, p_title text, p_state jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  update public.sport_draws
     set title = btrim(p_title), state = p_state, version = version + 1, updated_by = auth.uid(), updated_at = now()
   where id = p_id and version = p_version
  returning version into v;
  if v is null then
    if exists (select 1 from public.sport_draws where id = p_id) then raise exception 'stale_version'; end if;
    raise exception 'not_found';
  end if;
  return v;
end $$;

create or replace function public.sport_draw_delete(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  delete from public.sport_draws where id = p_id;
end $$;

revoke execute on function public.sport_is_team(), public.sport_draw_create(text, jsonb),
  public.sport_draw_save(bigint, int, text, jsonb), public.sport_draw_delete(bigint) from public, anon;
grant execute on function public.sport_is_team(), public.sport_draw_create(text, jsonb),
  public.sport_draw_save(bigint, int, text, jsonb), public.sport_draw_delete(bigint) to authenticated;
