-- BUSINESS-INFO-ADMIN-01: 공개 바닥글의 사업자 정보(주인님 지시 2026-12-14 16:01, AGY 인계서 FOOTER-PROVIDER-HANDOFF).
-- 한 줄짜리 표에 임시 기본값을 넣고, 관리자만 고친다. 공개 화면은 공개(published)를 켠 뒤에만 읽는다(승인 전 숨김).
-- 등록번호가 임시 값(000-00-00000)이면 공개를 켤 수 없다. 저장할 때마다 관리자 열람 기록에 바뀐 칸 이름을 남긴다.
create table app.business_info (
  id              boolean primary key default true check (id),
  company_name    text not null check (char_length(company_name) between 1 and 100),
  ceo_name        text not null check (char_length(ceo_name) between 1 and 50),
  business_number text not null check (business_number ~ '^[0-9]{3}-[0-9]{2}-[0-9]{5}$'),
  address         text not null check (char_length(address) between 1 and 200),
  phone           text check (phone ~ '^[0-9][0-9-]{6,18}[0-9]$'),
  email           text check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  published       boolean not null default false,
  revision        integer not null default 1,
  updated_at      timestamptz not null default now(),
  updated_by      uuid
);
alter table app.business_info enable row level security;
revoke all on app.business_info from public, anon, authenticated;
insert into app.business_info (company_name, ceo_name, business_number, address, phone, email)
values ('(주)나다움(임시)', '홍길동', '000-00-00000', '서울특별시 (임시 주소)', '02-0000-0000', 'contact@example.com');

-- 공개 화면용. 공개를 켜기 전이면 null
create function public.public_business_info() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('company_name', b.company_name, 'ceo_name', b.ceo_name, 'business_number', b.business_number,
           'address', b.address, 'phone', b.phone, 'email', b.email)
    from app.business_info b where b.published
$$;

-- 관리자 편집 화면용. 공개 여부와 관계없이 지금 값과 판(revision)
create function public.admin_business_info() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_admin();
  return (select jsonb_build_object('company_name', b.company_name, 'ceo_name', b.ceo_name, 'business_number', b.business_number,
            'address', b.address, 'phone', b.phone, 'email', b.email, 'published', b.published,
            'revision', b.revision, 'updated_at', b.updated_at, 'provisional', b.business_number = '000-00-00000')
            from app.business_info b);
end $$;

-- 저장. 화면이 본 판과 다르면 CONFLICT. 등록번호는 숫자 10자리면 하이픈을 붙여 저장한다. 빈 전화·이메일은 null(공개 화면에서 생략). 돌려줌: 새 판
create function public.admin_save_business_info(p_company_name text, p_ceo_name text, p_business_number text, p_address text,
                                                p_phone text, p_email text, p_published boolean, p_revision integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  old app.business_info;
  b   app.business_info;
  cn  text := btrim(coalesce(p_company_name, ''));
  ceo text := btrim(coalesce(p_ceo_name, ''));
  dg  text := regexp_replace(coalesce(p_business_number, ''), '[^0-9]', '', 'g');
  adr text := btrim(coalesce(p_address, ''));
  ph  text := nullif(btrim(coalesce(p_phone, '')), '');
  em  text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  bn  text;
begin
  select * into old from app.business_info x where x.id for update;
  if old.revision is distinct from p_revision then
    raise exception 'CONFLICT: 다른 곳에서 먼저 고쳤습니다' using errcode = 'P0001';
  end if;
  if char_length(cn) not between 1 and 100 then
    raise exception 'VALIDATION: 상호는 1~100자로 입력해 주세요' using errcode = '22023';
  end if;
  if char_length(ceo) not between 1 and 50 then
    raise exception 'VALIDATION: 대표자는 1~50자로 입력해 주세요' using errcode = '22023';
  end if;
  if char_length(dg) <> 10 or p_business_number !~ '^[0-9 -]+$' then
    raise exception 'VALIDATION: 사업자등록번호는 숫자 10자리로 입력해 주세요' using errcode = '22023';
  end if;
  bn := substr(dg, 1, 3) || '-' || substr(dg, 4, 2) || '-' || substr(dg, 6, 5);
  if char_length(adr) not between 1 and 200 then
    raise exception 'VALIDATION: 사업장 주소는 1~200자로 입력해 주세요' using errcode = '22023';
  end if;
  if ph is not null and (ph !~ '^[0-9][0-9-]{6,18}[0-9]$' or char_length(regexp_replace(ph, '-', '', 'g')) not between 8 and 12) then
    raise exception 'VALIDATION: 문의 전화는 숫자와 하이픈으로 8~12자리 입력해 주세요' using errcode = '22023';
  end if;
  if em is not null and (char_length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then
    raise exception 'VALIDATION: 문의 이메일 형식을 확인해 주세요' using errcode = '22023';
  end if;
  if coalesce(p_published, false) and bn = '000-00-00000' then
    raise exception 'VALIDATION: 임시 사업자등록번호를 실제 번호로 바꾼 뒤 공개해 주세요' using errcode = '22023';
  end if;
  update app.business_info x set company_name = cn, ceo_name = ceo, business_number = bn, address = adr, phone = ph, email = em,
         published = coalesce(p_published, false), revision = x.revision + 1, updated_at = now(), updated_by = me
   where x.id returning * into b;
  perform app.admin_log(me, 'admin_save_business_info', jsonb_build_object('revision', b.revision, 'published', b.published,
    'changed', (select coalesce(jsonb_agg(n.key order by n.key), '[]'::jsonb) from jsonb_each(to_jsonb(b)) n join jsonb_each(to_jsonb(old)) o on o.key = n.key
                where n.key in ('company_name', 'ceo_name', 'business_number', 'address', 'phone', 'email', 'published') and n.value is distinct from o.value)), 1);
  return b.revision;
end $$;

revoke execute on function public.public_business_info(), public.admin_business_info(),
  public.admin_save_business_info(text, text, text, text, text, text, boolean, integer) from public, anon;
grant execute on function public.public_business_info() to anon, authenticated;
grant execute on function public.admin_business_info(), public.admin_save_business_info(text, text, text, text, text, text, boolean, integer) to authenticated;
