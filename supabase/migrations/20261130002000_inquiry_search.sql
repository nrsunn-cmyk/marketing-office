-- ADM-A5 (ADMIN-ROADMAP-01 관리자 2차 ③): 공개 상담 검색·접수 기간 거르기·CSV 내보내기.
-- CSV 내보내기는 주인님 결정(2026-11-30 "넣어줘")으로 더했다: 기간 필수·최대 5000건·내보낸 사실을 별도 동작 이름으로 기록.
-- 보고서: Plan/Claude-Backend-20261130/ADM-A5-INQUIRY-SEARCH.md
--
-- 원칙
--   1) 기존 표·함수는 바꾸지 않는다. 관리자 RPC 1개만 더한다(열은 admin_list_public_inquiries 와 같다).
--   2) 검색어는 업체명·담당자·접수 번호에서 글자 그대로(%·_·\ 도 글자로) 찾고, 숫자가 4개 이상이면 전화번호 숫자에서도 찾는다.
--   3) 기간은 접수 시각의 한국 날짜(Asia/Seoul) 기준, 끝일 포함, 최대 366일.
--   4) 열람 기록(admin_access_log)에는 검색어 글자 수만 남긴다. 검색어 자체(이름·전화번호일 수 있음)는 남기지 않는다.

create or replace function public.admin_search_public_inquiries(
  p_q              text default null,
  p_from           date default null,
  p_to             date default null,
  p_status         text default null,
  p_limit          integer default 50,
  p_before_created timestamptz default null,
  p_before_id      uuid default null
) returns table (
  id uuid, ref_code text, created_at timestamptz, status text,
  company_name text, contact_name text, phone text, services text[], other_service text, message text,
  reference_url text, desired_timeline text, budget_range text,
  privacy_consent_at timestamptz, consent_version text, status_changed_at timestamptz, updated_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := app.assert_admin();
  lim    int := least(200, greatest(1, coalesce(p_limit, 50)));
  q      text := nullif(btrim(coalesce(p_q, '')), '');
  pat    text;
  digits text;
  t0     timestamptz;
  t1     timestamptz;
  n      int;
begin
  if p_status is not null and p_status not in ('new', 'contacted', 'quoted', 'closed') then
    raise exception 'VALIDATION: 알 수 없는 상담 상태입니다' using errcode = '22023';
  end if;
  if q is not null and char_length(q) > 50 then
    raise exception 'VALIDATION: 검색어는 50자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'VALIDATION: 기간은 시작일이 끝일보다 앞서야 합니다' using errcode = '22023';
  end if;
  if p_from is not null and p_to is not null and p_to - p_from > 365 then
    raise exception 'VALIDATION: 기간은 최대 366일입니다' using errcode = '22023';
  end if;
  if q is null and p_from is null and p_to is null then
    raise exception 'VALIDATION: 검색어나 기간을 하나 이상 입력해 주세요' using errcode = '22023';
  end if;
  if q is not null then
    pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    digits := regexp_replace(q, '[^0-9]', '', 'g');
    if char_length(digits) < 4 then digits := null; end if;
  end if;
  -- 한국 날짜 → 시각 범위 [시작일 00:00 KST, 끝일 다음 날 00:00 KST)
  if p_from is not null then t0 := (p_from::timestamp) at time zone 'Asia/Seoul'; end if;
  if p_to is not null then t1 := ((p_to + 1)::timestamp) at time zone 'Asia/Seoul'; end if;

  return query
    select x.id, x.ref_code, x.created_at, x.status,
           x.company_name, x.contact_name, x.phone, x.services, x.other_service, x.message,
           x.reference_url, x.desired_timeline, x.budget_range,
           x.privacy_consent_at, x.consent_version, x.status_changed_at, x.updated_at
      from public.public_inquiries x
     where (p_status is null or x.status = p_status)
       and (t0 is null or x.created_at >= t0)
       and (t1 is null or x.created_at < t1)
       and (pat is null
            or x.company_name ilike pat
            or x.contact_name ilike pat
            or x.ref_code ilike pat
            or (digits is not null and strpos(x.phone_digits, digits) > 0))
       and (p_before_created is null
            or (x.created_at, x.id) < (p_before_created, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
     order by x.created_at desc, x.id desc
     limit lim;
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_search_public_inquiries',
    jsonb_build_object('q_length', coalesce(char_length(q), 0), 'from', p_from, 'to', p_to, 'status', p_status,
                       'limit', lim, 'before_created', p_before_created, 'before_id', p_before_id), n);
end;
$$;
revoke execute on function public.admin_search_public_inquiries(text, date, date, text, integer, timestamptz, uuid) from public, anon;
grant execute on function public.admin_search_public_inquiries(text, date, date, text, integer, timestamptz, uuid) to authenticated;

-- ─────────────────────────────────────────────
-- CSV 내보내기용 조회(주인님 결정 2026-11-30)
--   · 접수 기간(시작·끝) 필수, 최대 366일. 검색어·상태는 찾기와 같다.
--   · 최대 5000건(넘으면 TOO_MANY — 기간을 줄이게 한다). 오래된 순(엑셀에서 보기 쉽게).
--   · 열람 기록 동작 이름을 따로 둔다(admin_export_public_inquiries): 누가 언제 몇 건을 파일로 꺼냈는지 남는다.
--     검색어 자체는 남기지 않고 글자 수만.
-- ─────────────────────────────────────────────
create or replace function public.admin_export_public_inquiries(
  p_from   date,
  p_to     date,
  p_q      text default null,
  p_status text default null
) returns table (
  ref_code text, created_at timestamptz, status text,
  company_name text, contact_name text, phone text, services text[], other_service text, message text,
  reference_url text, desired_timeline text, budget_range text,
  privacy_consent_at timestamptz, consent_version text, status_changed_at timestamptz
)
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := app.assert_admin();
  q      text := nullif(btrim(coalesce(p_q, '')), '');
  pat    text;
  digits text;
  t0     timestamptz;
  t1     timestamptz;
  total  int;
begin
  if p_from is null or p_to is null then
    raise exception 'VALIDATION: 내보낼 접수 기간(시작일·끝일)을 골라 주세요' using errcode = '22023';
  end if;
  if p_from > p_to then
    raise exception 'VALIDATION: 기간은 시작일이 끝일보다 앞서야 합니다' using errcode = '22023';
  end if;
  if p_to - p_from > 365 then
    raise exception 'VALIDATION: 기간은 최대 366일입니다' using errcode = '22023';
  end if;
  if p_status is not null and p_status not in ('new', 'contacted', 'quoted', 'closed') then
    raise exception 'VALIDATION: 알 수 없는 상담 상태입니다' using errcode = '22023';
  end if;
  if q is not null and char_length(q) > 50 then
    raise exception 'VALIDATION: 검색어는 50자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  if q is not null then
    pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    digits := regexp_replace(q, '[^0-9]', '', 'g');
    if char_length(digits) < 4 then digits := null; end if;
  end if;
  t0 := (p_from::timestamp) at time zone 'Asia/Seoul';
  t1 := ((p_to + 1)::timestamp) at time zone 'Asia/Seoul';

  select count(*)::int into total
    from public.public_inquiries x
   where x.created_at >= t0 and x.created_at < t1
     and (p_status is null or x.status = p_status)
     and (pat is null or x.company_name ilike pat or x.contact_name ilike pat or x.ref_code ilike pat
          or (digits is not null and strpos(x.phone_digits, digits) > 0));
  if total > 5000 then
    raise exception 'VALIDATION: 한 번에 5000건까지 내보낼 수 있습니다(지금 %건). 기간을 줄여 주세요', total using errcode = '22023';
  end if;

  return query
    select x.ref_code, x.created_at, x.status,
           x.company_name, x.contact_name, x.phone, x.services, x.other_service, x.message,
           x.reference_url, x.desired_timeline, x.budget_range,
           x.privacy_consent_at, x.consent_version, x.status_changed_at
      from public.public_inquiries x
     where x.created_at >= t0 and x.created_at < t1
       and (p_status is null or x.status = p_status)
       and (pat is null or x.company_name ilike pat or x.contact_name ilike pat or x.ref_code ilike pat
            or (digits is not null and strpos(x.phone_digits, digits) > 0))
     order by x.created_at, x.id;
  perform app.admin_log(me, 'admin_export_public_inquiries',
    jsonb_build_object('action', 'public_inquiry_export', 'q_length', coalesce(char_length(q), 0), 'from', p_from, 'to', p_to, 'status', p_status), total);
end;
$$;
revoke execute on function public.admin_export_public_inquiries(date, date, text, text) from public, anon;
grant execute on function public.admin_export_public_inquiries(date, date, text, text) to authenticated;
