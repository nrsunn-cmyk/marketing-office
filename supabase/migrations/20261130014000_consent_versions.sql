-- ADM-D3 (ADMIN-ROADMAP-01 관리자 4차): 공개 상담 개인정보 동의 문구 판 기록
-- 주인님 결정(2026-11-30): 백업 관련 문구는 동의서에 넣지 않는다(문구 자체는 바꾸지 않는다).
-- 보고서: Plan/Claude-Backend-20261130/ADM-D3-CONSENT-VERSIONS.md
--
-- 원칙
--   1) 상담마다 이미 consent_version(판 이름)을 저장한다. 이 표는 그 판의 고지 원문(4요소)을 남겨, 어떤 상담이 어떤 문구에 동의했는지 보이게 한다.
--   2) 판 원문은 고칠 수도 지울 수도 없다(트리거). 문구를 바꾸면 새 판을 새 migration 으로 더한다
--      → 코드(brand-copy.ts 고지 4요소·contract.ts 판 이름)와 이 표의 최신 판이 같은지 단위 시험이 확인한다.
--   3) 관리자만 읽는다(app.assert_admin). 공개 상담 접수 함수는 바꾸지 않는다.

create table app.public_inquiry_consent_versions (
  version      text primary key check (version ~ '^privacy-v[0-9]+-[0-9]{8}$'),
  published_on date not null,
  purpose      text not null,
  items        text not null,
  retention    text not null,
  refusal      text not null,
  note         text,
  created_at   timestamptz not null default now()
);
alter table app.public_inquiry_consent_versions enable row level security;
revoke all on app.public_inquiry_consent_versions from public, anon, authenticated;

create or replace function app.consent_version_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'IMMUTABLE_ROW: 동의 문구 판은 고치거나 지울 수 없습니다. 새 판을 더해 주세요' using errcode = 'P0001';
end;
$$;
revoke execute on function app.consent_version_immutable() from public, anon, authenticated;
create trigger public_inquiry_consent_versions_immutable before update or delete on app.public_inquiry_consent_versions
  for each row execute function app.consent_version_immutable();
create trigger public_inquiry_consent_versions_no_truncate before truncate on app.public_inquiry_consent_versions
  for each statement execute function app.consent_version_immutable();

-- 지금까지의 두 판(원문은 그때의 brand-copy.ts 그대로)
insert into app.public_inquiry_consent_versions (version, published_on, purpose, items, retention, refusal, note) values
('privacy-v1-20261123', '2026-11-23',
 '프로젝트 상담 확인, 견적 안내 및 회신 연락',
 '(필수) 업체명, 담당자 이름, 연락처, 요청 서비스, 요청 내용 / (선택) 참고 URL, 희망 일정, 예상 예산',
 '접수일로부터 1년 보관 후 파기 (관계 법령에 따라 보존이 필요한 경우 해당 기간 보관)',
 '개인정보 수집·이용 동의를 거부할 수 있으며, 거부 시 상담 신청 접수가 제한됩니다.',
 '처음 공개한 판'),
('privacy-v2-20261124', '2026-11-24',
 '프로젝트 상담 확인, 견적 안내 및 회신 연락',
 '(필수) 업체명, 담당자 이름, 연락처, 요청 서비스, 요청 내용 / (선택) 참고 URL, 희망 일정, 예상 예산',
 '상담 이력 관리 및 관리자 삭제 시까지 보관 (이용자 삭제 요청 시 지체 없이 파기, 관계 법령에 따라 보존이 필요한 경우 해당 기간 보관)',
 '개인정보 수집·이용 동의를 거부할 수 있으며, 거부 시 상담 신청 접수가 제한됩니다.',
 '보유 기간을 「관리자 삭제 시까지 보관」으로 바꿈(주인님 결정 2026-11-24)');

-- 판 목록(최신 순) + 판별 동의 건수. 표에 없는 판 이름으로 들어온 상담이 있으면 known=false 로 함께 보인다
create or replace function public.admin_list_consent_versions() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); r jsonb; n int;
begin
  with counts as (
    select q.consent_version as version, count(*)::int as n from public.public_inquiries q group by q.consent_version
  ), merged as (
    select v.version, v.published_on, v.purpose, v.items, v.retention, v.refusal, v.note, true as known, coalesce(c.n, 0) as n
      from app.public_inquiry_consent_versions v left join counts c on c.version = v.version
    union all
    select c.version, null, null, null, null, null, null, false, c.n
      from counts c where not exists (select 1 from app.public_inquiry_consent_versions v where v.version = c.version)
  )
  select coalesce(jsonb_agg(jsonb_build_object('version', m.version, 'publishedOn', m.published_on, 'purpose', m.purpose, 'items', m.items,
           'retention', m.retention, 'refusal', m.refusal, 'note', m.note, 'known', m.known, 'inquiryCount', m.n)
           order by m.known desc, m.published_on desc nulls last, m.version desc), '[]'::jsonb), count(*)
    into r, n from merged m;
  perform app.admin_log(me, 'admin_list_consent_versions', '{}'::jsonb, n);
  return r;
end;
$$;
revoke execute on function public.admin_list_consent_versions() from public, anon;
grant execute on function public.admin_list_consent_versions() to authenticated;
