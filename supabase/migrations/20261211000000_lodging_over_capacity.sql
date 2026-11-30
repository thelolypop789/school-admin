-- ห้องพัก: ใส่คนเกินความจุห้องได้ (นอนเสริม) เฉพาะห้องที่โรงเรียนนั้นใช้อยู่โรงเรียนเดียว
--   ห้องที่มีโรงเรียนอื่นพักอยู่ด้วย ยังห้ามเกินความจุ; โรงเรียนอื่นจะเข้าห้องที่ใส่เกินแล้วไม่ได้ (ที่ว่าง = 0)

create or replace function public.lodging_allocate(p_request bigint, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare q public.lodging_requests; r jsonb; v_room public.lodging_rooms; v_want int; v_students int; v_others int;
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
    -- ห้องที่โรงเรียนนี้ใช้คนเดียว ใส่เกินความจุได้ (นอนเสริม) · ห้องที่มีโรงเรียนอื่นอยู่ด้วย ห้ามเกินความจุ
    v_others := private.lodging_used(q.event_id, v_room.id, q.id);
    if v_others > 0 and v_others + v_want > v_room.capacity then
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
