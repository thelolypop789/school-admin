-- กรอกคะแนนสด: รหัสกรรมการ 6 หลัก (รหัสเดียวทุกโต๊ะ) แทนการส่งลิงก์ทีละโต๊ะ
-- กรรมการเปิด /score → แตะการ์ดโต๊ะ → ใส่รหัส → ได้ token ของโต๊ะนั้น (ใช้ทางเดิม /score/<token>)
-- ผิดเกิน 10 ครั้ง/15 นาที ต่อ IP (เก็บแค่ hash) → rate_limited; เปลี่ยนรหัส = ปิดลิงก์ทุกโต๊ะ (กรรมการต้องใส่รหัสใหม่)

create table public.sport_score_config (
  id int primary key default 1 check (id = 1),
  code text check (code is null or code ~ '^\d{6}$'),
  updated_at timestamptz not null default now()
);
alter table public.sport_score_config enable row level security;
revoke all on public.sport_score_config from anon, authenticated;
insert into public.sport_score_config (id) values (1) on conflict do nothing;

create table public.sport_score_fails (
  ip_hash text not null,
  at timestamptz not null default now()
);
create index sport_score_fails_idx on public.sport_score_fails (ip_hash, at);
alter table public.sport_score_fails enable row level security;
revoke all on public.sport_score_fails from anon, authenticated;

-- ---------- ผู้จัดการแข่งขัน ----------
create or replace function public.sport_score_code_get() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  return (select code from public.sport_score_config where id = 1);
end $$;

-- สร้างรหัสใหม่ (สุ่ม 6 หลัก) และปิดลิงก์กรอกคะแนนทุกโต๊ะ
create or replace function public.sport_score_code_new() returns text
language plpgsql security definer set search_path = '' as $$
declare c text := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint & 2147483647) % 1000000)::text, 6, '0');
begin
  if not public.sport_is_team() then raise exception 'forbidden'; end if;
  update public.sport_score_config set code = c, updated_at = now() where id = 1;
  update public.sport_courts set token = null, token_expires = null where token is not null;
  return c;
end $$;

revoke all on function public.sport_score_code_get(), public.sport_score_code_new() from public, anon;
grant execute on function public.sport_score_code_get(), public.sport_score_code_new() to authenticated;

-- ---------- edge function sport-score (service_role เท่านั้น) ----------
-- การ์ดโต๊ะในหน้ากรรมการ/เลือกป้ายคะแนน (ชื่อโต๊ะ + คะแนนสด เหมือนป้ายคะแนน)
create or replace function public.sport_score_courts() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'live', c.live) order by c.id), '[]'::jsonb)
    from public.sport_courts c
$$;

-- ใส่รหัสกรรมการ → {token} ของโต๊ะ (ใช้ของเดิมถ้ายังเหลืออายุเกิน 1 วัน ไม่งั้นออกใหม่ 7 วัน) หรือ {error}
-- ไม่ raise เมื่อรหัสผิด เพราะต้องเก็บครั้งที่ผิดไว้นับ (raise จะย้อนการ insert)
create or replace function public.sport_score_login(p_court int, p_code text, p_ip_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cfg text; c public.sport_courts; t text;
begin
  delete from public.sport_score_fails where at < now() - interval '1 day';
  if (select count(*) from public.sport_score_fails where ip_hash = p_ip_hash and at > now() - interval '15 minutes') >= 10 then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  select code into cfg from public.sport_score_config where id = 1;
  if cfg is null or p_code is null or p_code <> cfg then
    insert into public.sport_score_fails (ip_hash) values (coalesce(p_ip_hash, 'unknown'));
    return jsonb_build_object('error', 'bad_code');
  end if;
  select * into c from public.sport_courts where id = p_court for update;
  if c.id is null then return jsonb_build_object('error', 'not_found'); end if;
  if c.token is not null and c.token_expires > now() + interval '1 day' then return jsonb_build_object('token', c.token); end if;
  t := replace(gen_random_uuid()::text, '-', '');
  update public.sport_courts set token = t, token_expires = now() + interval '7 days' where id = c.id;
  return jsonb_build_object('token', t);
end $$;

revoke all on function public.sport_score_courts(), public.sport_score_login(int, text, text) from public, anon, authenticated;
grant execute on function public.sport_score_courts(), public.sport_score_login(int, text, text) to service_role;
