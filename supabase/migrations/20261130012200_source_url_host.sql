-- 배포 번호: 원래 20261124010000(후보). 4cdab3f 의 최신 20261130012000·R2 012100 뒤로 번호만 바꿈(내용 동일)
-- 20261124010000_source_url_host (SRC-URL-HOST-IMPL-01, 설계 SRC-URL-HOST-DESIGN-01). 번호는 후보다: 넣는 묶음의 운영 최신 번호 뒤로 맞춘다.
-- 자료·출처 주소 규칙에 "호스트가 있어야 한다"를 더한다. 「https://」「https://?q」「https://#x」처럼 호스트 없는 값을 거절한다.
--   서버(z.url·new URL)는 이미 이런 값을 거절한다. 이 규칙은 브라우저 역할이 표·RPC를 직접 부를 때의 방어선이다.
--   식: 스킴 뒤의 / \ 를 건너뛴 첫 글자가 구분자(/ \ ? #)나 공백이 아니어야 한다.
--   건너뛸 때 탭·LF·CR 도 함께 건너뛴다. 서버(WHATWG URL)가 이 세 글자를 지우고 읽기 때문이다(Tester QA-SRC-URL-HOST-PG17-01 경미 1).
--   서버가 받는 값 가운데 이 식이 새로 거절하는 값은 없다(대조 35종, compare-result.json). 대소문자 구분은 지금 규칙과 같다.

create or replace function app.source_url_ok(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p ~ '^https?://[/\\\t\n\r]*[^/\\?#[:space:]]'
$$;
revoke execute on function app.source_url_ok(text) from public, anon;
-- 자료 표는 로그인 역할이 직접 insert 하므로 CHECK 가 그 권한으로 도우미를 부른다(실행 권한이 없으면 저장이 모두 막힌다). 순수 정규식이라 줘도 새는 것이 없다.
grant execute on function app.source_url_ok(text) to authenticated;

-- 1) 자료(링크)
alter table public.source_assets drop constraint source_assets_url_check;
alter table public.source_assets add constraint source_assets_url_check
  check (url is null or app.source_url_ok(url)) not valid;
alter table public.source_assets validate constraint source_assets_url_check;

-- 2) 출처 기록
alter table public.research_sources drop constraint research_sources_url_check;
alter table public.research_sources add constraint research_sources_url_check
  check (app.source_url_ok(url) and length(url) <= 2000) not valid;
alter table public.research_sources validate constraint research_sources_url_check;

-- 3) 전략 사실의 url 출처: 함수 본문은 20261117001000 과 같고 url 한 줄만 바뀐다
create or replace function app.check_strategy_facts(
  p_list            jsonb,
  p_profile_id      uuid,
  p_profile_version integer,
  p_workspace_id    uuid,
  p_project_id      uuid
) returns void
language plpgsql stable set search_path = '' as $$
declare
  f jsonb;
  s jsonb;
begin
  if jsonb_typeof(p_list) is distinct from 'array' then
    raise exception 'VALIDATION: 사실 목록 형식이 올바르지 않습니다' using errcode = '22023';
  end if;
  for f in select x from jsonb_array_elements(p_list) x loop
    if f ? 'section' and (f ->> 'section') not in ('goals', 'offers', 'audiences', 'positioning', 'problems', 'opportunities', 'priorities') then
      raise exception 'VALIDATION: 알 수 없는 영역입니다' using errcode = '22023';
    end if;
    if coalesce(btrim(f ->> 'text'), '') = '' or length(f ->> 'text') > 500 then
      raise exception 'VALIDATION: 사실 문장은 1~500자여야 합니다' using errcode = '22023';
    end if;
    if jsonb_typeof(f -> 'sources') is distinct from 'array' or jsonb_array_length(f -> 'sources') = 0 then
      raise exception 'VALIDATION: 사실에는 출처가 하나 이상 필요합니다' using errcode = '22023';
    end if;
    for s in select y from jsonb_array_elements(f -> 'sources') y loop
      if s ->> 'kind' = 'profile' then
        if s ->> 'profileId' is distinct from p_profile_id::text or s ->> 'version' is distinct from p_profile_version::text then
          raise exception 'SOURCE_MISMATCH: 참조한 프로필 버전과 다른 프로필 출처입니다' using errcode = 'P0001';
        end if;
      elsif s ->> 'kind' = 'asset' then
        if not exists (
          select 1 from public.source_assets a
           where a.id::text = s ->> 'assetId' and a.workspace_id = p_workspace_id and a.project_id = p_project_id
        ) then
          raise exception 'SOURCE_MISMATCH: 이 프로젝트의 자료가 아닙니다' using errcode = 'P0001';
        end if;
      elsif s ->> 'kind' = 'url' then
        if not coalesce(app.source_url_ok(s ->> 'url'), false) or length(s ->> 'url') > 2000 then
          raise exception 'SOURCE_MISMATCH: 출처 주소는 http(s) 여야 합니다' using errcode = 'P0001';
        end if;
      else
        raise exception 'SOURCE_MISMATCH: 알 수 없는 출처 종류입니다' using errcode = 'P0001';
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function app.check_strategy_facts(jsonb, uuid, integer, uuid, uuid) from public, anon, authenticated;
