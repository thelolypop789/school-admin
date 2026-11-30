-- ห้องพัก: จัดห้องเกินจำนวนคนที่ขอได้ (ผู้ใช้ขอ: ให้ทั้งห้อง / ครูพักรวมกับนักเรียนหญิง)
--   lodging_allocate: เลิกจำกัด "ที่จัด ≤ คนที่ขอ" (ยังกันห้องเต็ม/กฎเหมาห้องเหมือนเดิม) — ยกเว้นคำขอที่ส่งต่อที่พักเครือข่ายแล้ว
--   lodging_decide: อนุมัติได้เมื่อ ที่จัด + ส่งต่อ ≥ คนที่ขอ (เดิมต้องเท่ากันพอดี)

create or replace function public.lodging_allocate(p_request bigint, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.lodging_requests; r jsonb; v_room public.lodging_rooms; v_want int; v_students int;
begin
  if not public.lodging_is_team() then raise exception 'forbidden'; end if;
  select * into q from public.lodging_requests where id = p_request for update;
  if not found or q.status not in ('pending','approved') then raise exception 'not_found'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'bad_request'; end if;
  delete from public.lodging_allocations where request_id = q.id;
  for r in select * from jsonb_array_elements(p_rows) loop
    continue when coalesce((r->>'people')::int, 0) <= 0;
    select * into v_room from public.lodging_rooms where id = (r->>'room_id')::bigint and active for update;
    if not found then raise exception 'room_not_found'; end if;
    insert into public.lodging_allocations (request_id, room_id, people, kind)
    values (q.id, v_room.id, (r->>'people')::int, coalesce(r->>'kind', 'mixed'))
    on conflict (request_id, room_id, kind) do update set people = public.lodging_allocations.people + excluded.people;
  end loop;
  for v_room in select ro.* from public.lodging_rooms ro where ro.id in (select room_id from public.lodging_allocations where request_id = q.id) loop
    select coalesce(sum(people), 0), coalesce(sum(people) filter (where kind <> 'teacher'), 0) into v_want, v_students
      from public.lodging_allocations where request_id = q.id and room_id = v_room.id;
    if private.lodging_used(q.event_id, v_room.id, q.id) + v_want > v_room.capacity then
      raise exception 'room_full:%', v_room.name;
    end if;
    if exists (
      select 1 from public.lodging_allocations a join public.lodging_requests o on o.id = a.request_id
      where a.room_id = v_room.id and o.event_id = q.event_id and o.id <> q.id and o.status in ('pending','approved')
      group by o.id having coalesce(sum(a.people) filter (where a.kind <> 'teacher'), 0) > 10
    ) then
      raise exception 'room_full:%', v_room.name;
    end if;
    if v_students > 10 and exists (
      select 1 from public.lodging_allocations a join public.lodging_requests o on o.id = a.request_id
      where a.room_id = v_room.id and o.event_id = q.event_id and o.id <> q.id and o.status in ('pending','approved')
    ) then
      raise exception 'room_shared:%', v_room.name;
    end if;
  end loop;
  -- จองเกินจำนวนคนได้ (เช่น ให้ทั้งห้อง ครูพักรวมกับนักเรียน) ตราบที่ห้องไม่เต็ม — ยกเว้นคำขอที่ส่งต่อที่พักเครือข่ายแล้ว ต้องไม่ซ้อนกัน
  if q.venue_people is not null and private.lodging_allocated(q.id) + q.venue_people > private.lodging_total(q) then
    raise exception 'too_many';
  end if;
end $$;
create or replace function public.lodging_decide(p_request bigint, p_action text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.lodging_requests;
begin
  if not public.lodging_is_team() then raise exception 'forbidden'; end if;
  select * into q from public.lodging_requests where id = p_request for update;
  if not found then raise exception 'not_found'; end if;
  if p_action = 'approve' then
    if q.status <> 'pending' then raise exception 'not_pending'; end if;
    if private.lodging_allocated(q.id) + coalesce(q.venue_people, 0) < private.lodging_total(q) then
      raise exception 'not_allocated';
    end if;
  elsif p_action = 'reject' then
    if q.status <> 'pending' then raise exception 'not_pending'; end if;
    if coalesce(btrim(p_note), '') = '' then raise exception 'note_required'; end if;
  elsif p_action = 'cancel' then
    if q.status not in ('pending','approved') then raise exception 'not_pending'; end if;
  else
    raise exception 'bad_request';
  end if;
  update public.lodging_requests
     set status = case p_action when 'approve' then 'approved' when 'reject' then 'rejected' else 'cancelled' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(p_note), '')
   where id = q.id;
end $$;

