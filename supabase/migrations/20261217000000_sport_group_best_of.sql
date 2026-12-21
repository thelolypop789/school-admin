-- จำนวนเกมแยกรอบ: รอบแบ่งกลุ่มใช้ state.groupBestOf (เช่น 2 ใน 3) · น็อกเอาต์ใช้ state.bestOf (เช่น 3 ใน 5)
-- ไม่มี groupBestOf (ข้อมูลเก่า) = ใช้ bestOf ทุกรอบเหมือนเดิม — ตรงกับ bestOfFor() ใน src/lib/sportDraw.ts
create or replace function private.sport_best_of(p_state jsonb, p_match text) returns int
language sql immutable set search_path = '' as $$
  select case
    when p_match ~ '^g[0-9]' and coalesce(p_state->>'groupBestOf', '') in ('3', '5', '7', '9') then (p_state->>'groupBestOf')::int
    when coalesce(p_state->>'bestOf', '') in ('3', '5', '7', '9') then (p_state->>'bestOf')::int
    else 5 end
$$;
revoke all on function private.sport_best_of(jsonb, text) from public, anon, authenticated;

-- จบคู่ (มีใบบันทึกคะแนน) — เหมือน 20261216000000 แต่ตรวจจำนวนเกมตามรอบ
create or replace function public.sport_score_finish(p_token text, p_draw bigint, p_match text, p_a text, p_b text, p_sa int, p_sb int, p_sheet jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare c public.sport_courts; st jsonb; need int; sheet jsonb;
begin
  c := private.sport_court_by_token(p_token);
  if c.id is null then raise exception 'not_found'; end if;
  if p_match !~ '^(g[0-3]m[1-3]|qf[1-4]|sf[12]|f|3p)$' or p_a !~ '^\d+-[12]$' or p_b !~ '^\d+-[12]$' or p_a = p_b then
    raise exception 'bad_request';
  end if;
  select d.state into st from public.sport_draws d where d.id = p_draw;
  if st is null then raise exception 'not_found'; end if;
  need := private.sport_best_of(st, p_match) / 2 + 1;
  if p_sa is null or p_sb is null or p_sa < 0 or p_sb < 0
     or not ((p_sa = need and p_sb < need) or (p_sb = need and p_sa < need)) then
    raise exception 'bad_score';
  end if;
  if p_sheet is not null and jsonb_typeof(p_sheet) = 'object' and coalesce(p_sheet->>'log', '') ~ '^[ab]+$' and length(p_sheet->>'log') <= 600 then
    sheet := jsonb_build_object('log', p_sheet->>'log', 'court', c.label,
                                't1', floor(extract(epoch from now()) * 1000)::bigint);
    if p_sheet->>'first' in ('a', 'b') then sheet := sheet || jsonb_build_object('first', p_sheet->>'first'); end if;
    if jsonb_typeof(p_sheet->'t0') = 'number' then sheet := sheet || jsonb_build_object('t0', floor((p_sheet->>'t0')::numeric)::bigint); end if;
  end if;
  update public.sport_draws d
     set state = jsonb_set(
           case when jsonb_typeof(d.state->'results') = 'object' then d.state else jsonb_set(d.state, '{results}', '{}'::jsonb) end,
           array['results', p_match],
           jsonb_build_object('a', p_a, 'b', p_b, 'sa', p_sa, 'sb', p_sb) || case when sheet is null then '{}'::jsonb else jsonb_build_object('sheet', sheet) end),
         version = version + 1, updated_by = null, updated_at = now()
   where d.id = p_draw;
end $$;

-- ตัวเดิม 7 อาร์กิวเมนต์ (edge function รุ่นก่อน) — ส่งต่อให้ตัวใหม่ จะได้ตรวจจำนวนเกมตามรอบเหมือนกัน
create or replace function public.sport_score_finish(p_token text, p_draw bigint, p_match text, p_a text, p_b text, p_sa int, p_sb int)
returns void
language sql security definer set search_path = '' as $$
  select public.sport_score_finish(p_token, p_draw, p_match, p_a, p_b, p_sa, p_sb, null::jsonb)
$$;

revoke all on function public.sport_score_finish(text, bigint, text, text, text, int, int, jsonb),
  public.sport_score_finish(text, bigint, text, text, text, int, int) from public, anon, authenticated;
grant execute on function public.sport_score_finish(text, bigint, text, text, text, int, int, jsonb),
  public.sport_score_finish(text, bigint, text, text, text, int, int) to service_role;
