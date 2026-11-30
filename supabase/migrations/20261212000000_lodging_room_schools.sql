-- ห้องพัก: ผังห้องแสดงชื่อโรงเรียนที่พักในแต่ละห้อง (ผู้ใช้ขอ — หน้าขอที่พัก /stay เห็นว่าห้องไหนโรงเรียนอะไร)
--   เพิ่ม 'schools' (ชื่อโรงเรียนเท่านั้น) ใน private.lodging_rooms_json — ใช้ทั้ง lodging_public_event และ lodging_occupancy

create or replace function private.lodging_rooms_json(p_event bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  with per as (
    select a.room_id, q.id as req, q.status, sum(a.people) as people,
           coalesce(sum(a.people) filter (where a.kind <> 'teacher'), 0) as students
    from public.lodging_allocations a join public.lodging_requests q on q.id = a.request_id
    where q.event_id = p_event and q.status in ('pending','approved')
    group by a.room_id, q.id, q.status
  ), u as (
    select room_id,
           coalesce(sum(people) filter (where status = 'approved'), 0) as approved,
           coalesce(sum(people) filter (where status = 'pending'), 0) as pending,
           (array_agg(status order by status) filter (where students > 10))[1] as lock_status
    from per group by room_id
  ), k as (
    -- จำนวนคนจริงในห้องแยกประเภท (ไว้วาดรูปคนในผังห้อง — ไม่มีชื่อโรงเรียน)
    select a.room_id, jsonb_object_agg(a.kind, a.n) as people
    from (select a.room_id, a.kind, sum(a.people) as n
          from public.lodging_allocations a join public.lodging_requests q on q.id = a.request_id
          where q.event_id = p_event and q.status in ('pending','approved') group by a.room_id, a.kind) a
    group by a.room_id
  ), s as (
    -- ชื่อโรงเรียนในแต่ละห้อง (ชื่อเท่านั้น ไม่มีผู้ประสานงาน/เบอร์)
    select a.room_id, jsonb_agg(distinct q.school_name) as schools
    from public.lodging_allocations a join public.lodging_requests q on q.id = a.request_id
    where q.event_id = p_event and q.status in ('pending','approved')
    group by a.room_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'building', r.building, 'floor', r.floor, 'name', r.name, 'capacity', r.capacity,
      'approved', coalesce(u.approved, 0)
        + case when u.lock_status = 'approved' then greatest(r.capacity - u.approved - u.pending, 0) else 0 end,
      'pending', coalesce(u.pending, 0)
        + case when u.lock_status = 'pending' then greatest(r.capacity - u.approved - u.pending, 0) else 0 end,
      'locked', u.lock_status is not null,
      'lock_extra', case when u.lock_status is not null then greatest(r.capacity - u.approved - u.pending, 0) else 0 end,
      'people', coalesce(k.people, '{}'::jsonb),
      'schools', coalesce(s.schools, '[]'::jsonb))
    order by r.building, r.floor, r.sort, r.name), '[]'::jsonb)
  from public.lodging_rooms r
  left join u on u.room_id = r.id
  left join k on k.room_id = r.id
  left join s on s.room_id = r.id
  where r.active
$$;
revoke execute on function private.lodging_rooms_json(bigint) from public, anon, authenticated;
