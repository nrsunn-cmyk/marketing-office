-- ADM-B2-PURGE-01: 정지 계정 데이터 영구 삭제(계정은 익명 처리) · 숨긴 파일 영구 삭제
-- 주인님 결정(2026-12-01): ① 정지 30일 뒤에만 ② 계정은 익명화(삭제 대신, 감사 기록 보존) ③ 삭제 전 견적·거래 기록 내보내기 ④ AGY 1안 화면
-- 설계: Plan/Claude-Backend-20261201/ADM-B2-DELETE-DESIGN.md, AGY Design/admin-delete-2step-20261201/ADM-B2-DELETE-CONCEPT1-HANDOFF.md
--
-- 원칙
--   1) 대상 = 그 계정이 주인인 업무실의 데이터 전부(workspace_id 칸이 있는 public·app 표 전체를 실행 때 찾아낸다 — 새 표도 자동 포함).
--      남기는 것: 업무실 줄 자체(이름만 「삭제된 업무실」로) — 감사 기록(audit_events)이 업무실을 가리키고 감사 기록은 불변이라서.
--   2) 불변 표(추가만 허용, app.reject_mutation)는 영구 삭제 때만 지울 수 있게 예외를 둔다:
--      그 트랜잭션에만 쓰는 무작위 토큰을 관리자만 읽는 표(app.account_purge_tokens)에 넣고, 트리거는 「설정 app.purge_token 이 그 토큰과 같고,
--      지우는 행의 업무실이 그 토큰의 업무실」일 때만 통과시킨다. 일반 사용자는 토큰을 알 수 없다(표 권한 0).
--   3) 표끼리 서로 가리키는 곳(결과물 ↔ 결과물 판)이 있어 한 SQL 문장(데이터 변경 CTE)으로 함께 지운다 — 「지우기 막음」 외래 키는 문장 끝에 검사된다.
--   4) 저장소 파일(source-assets·design-assets·video-files 의 「업무실id/…」)은 지울 파일 목록에 넣고 서버가 지운 뒤 확인한다.
--   5) 로그인 계정 익명화(이메일 바꾸기·영구 정지)는 Auth 관리 API 라서 운영 스크립트(scripts/ops)로 한다(앱 규칙 C05 안).
--   6) 미리 보기 → 지문(행 수 묶음 해시) → 실행 때 지문이 같아야(그사이 데이터가 바뀌면 거절). 모든 RPC 관리자만, 열람 기록에는 개수만.

-- ─────────────────────────────────────────────
-- 1) 표
-- ─────────────────────────────────────────────
create table app.account_purge_tokens (
  workspace_id uuid primary key,
  token        text not null,
  created_at   timestamptz not null default now()
);
create table app.account_purges (
  user_id      uuid primary key references auth.users (id),
  workspace_id uuid,
  reason       text not null check (char_length(reason) between 1 and 200),
  counts       jsonb not null,
  purged_by    uuid not null references auth.users (id),
  purged_at    timestamptz not null default now()
);
create table app.purge_storage_trash (
  bucket     text not null check (bucket in ('source-assets', 'design-assets', 'video-files')),
  key        text not null check (char_length(key) <= 500),
  created_at timestamptz not null default now(),
  primary key (bucket, key)
);
do $$
declare t text;
begin
  foreach t in array array['account_purge_tokens', 'account_purges', 'purge_storage_trash'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
  end loop;
end $$;

-- 지금 트랜잭션이 이 업무실의 영구 삭제 중인지(토큰 일치). 트리거가 부른다(호출자 권한으로는 토큰 표를 못 읽으므로 정의자)
create or replace function app.purge_allowed(p_ws uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_ws is not null and exists (
    select 1 from app.account_purge_tokens t
     where t.workspace_id = p_ws and t.token = nullif(current_setting('app.purge_token', true), ''))
$$;
revoke execute on function app.purge_allowed(uuid) from public, anon, authenticated;

-- 불변 표 트리거: 영구 삭제 중인 업무실의 행 삭제만 예외
create or replace function app.reject_mutation() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and (to_jsonb(old) ? 'workspace_id') and app.purge_allowed((to_jsonb(old) ->> 'workspace_id')::uuid) then
    return old;
  end if;
  raise exception 'IMMUTABLE_ROW: % 는 수정·삭제할 수 없습니다', tg_table_name
    using errcode = 'P0001';
end $$;

-- 검수 항목: 닫힌 회차 항목도 영구 삭제 때는 지운다
create or replace function app.qa_items_open() returns trigger
language plpgsql set search_path = '' as $$
declare
  rid uuid := case when tg_op = 'DELETE' then old.review_id else new.review_id end;
begin
  if tg_op = 'DELETE' and app.purge_allowed(old.workspace_id) then
    return old;
  end if;
  if tg_op = 'UPDATE' and new.review_id is distinct from old.review_id then
    raise exception 'FROZEN_COLUMN: 검수 항목의 회차는 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.qa_reviews r where r.id = rid and r.status in ('drafting', 'fix_requested') and r.archived_at is null) then
    raise exception 'FROZEN_COLUMN: 닫히거나 보관한 검수 회차의 항목은 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function app.qa_items_open() from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 2) 도우미
-- ─────────────────────────────────────────────
-- 지울 표: workspace_id 칸이 있는 public·app 표(업무실 줄·감사 기록·이 기능의 기록 표 제외)
create or replace function app.purge_tables() returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(format('%I.%I', c.table_schema, c.table_name) order by c.table_schema, c.table_name), '{}')
    from information_schema.columns c
    join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
   where c.column_name = 'workspace_id' and c.table_schema in ('public', 'app')
     and (c.table_schema, c.table_name) not in (('public', 'workspaces'), ('public', 'audit_events'), ('app', 'account_purges'), ('app', 'account_purge_tokens'))
$$;
revoke execute on function app.purge_tables() from public, anon, authenticated;

-- 표별 행 수
create or replace function app.purge_counts(p_ws uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  t text;
  n bigint;
  out jsonb := '{}'::jsonb;
begin
  foreach t in array app.purge_tables() loop
    execute format('select count(*) from %s where workspace_id = $1', t) into n using p_ws;
    if n > 0 then out := out || jsonb_build_object(t, n); end if;
  end loop;
  return out;
end $$;
revoke execute on function app.purge_counts(uuid) from public, anon, authenticated;

-- 정지 계정 상태 묶음(미리 보기·실행 공용)
create or replace function app.purge_target(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  em text;
  ws uuid;
  s  app.account_suspensions;
  days int;
begin
  select u.email into em from auth.users u where u.id = p_user;
  if em is null then
    raise exception 'NOT_FOUND: 계정을 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  select w.id into ws from public.workspaces w where w.owner_user_id = p_user;
  select * into s from app.account_suspensions x where x.user_id = p_user;
  days := case when s.user_id is null then null else floor(extract(epoch from now() - s.suspended_at) / 86400)::int end;
  return jsonb_build_object(
    'user_id', p_user, 'email', em, 'workspace_id', ws,
    'is_admin', exists (select 1 from app.admins a where a.user_id = p_user),
    'suspended', s.user_id is not null, 'suspended_at', s.suspended_at, 'days_suspended', days,
    'eligible_on', case when s.user_id is null then null else ((s.suspended_at at time zone 'Asia/Seoul') + interval '30 days')::date end,
    'retention_met', s.user_id is not null and s.suspended_at <= now() - interval '30 days',
    'purged_at', (select p.purged_at from app.account_purges p where p.user_id = p_user));
end $$;
revoke execute on function app.purge_target(uuid) from public, anon, authenticated;

-- ─────────────────────────────────────────────
-- 3) 계정 데이터 영구 삭제
-- ─────────────────────────────────────────────
create or replace function public.admin_preview_account_purge(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := app.assert_admin();
  tg     jsonb := app.purge_target(p_user);
  ws     uuid := (tg ->> 'workspace_id')::uuid;
  counts jsonb := case when ws is null then '{}'::jsonb else app.purge_counts(ws) end;
  files  jsonb;
  total  bigint;
begin
  select jsonb_build_object('count', count(*), 'bytes', coalesce(sum((o.metadata ->> 'size')::bigint), 0)) into files
    from storage.objects o
   where ws is not null and o.bucket_id in ('source-assets', 'design-assets', 'video-files') and starts_with(o.name, ws::text || '/');
  select coalesce(sum(v::bigint), 0) into total from jsonb_each_text(counts) as e(k, v);
  perform app.admin_log(me, 'admin_preview_account_purge', jsonb_build_object('user_id', p_user, 'rows', total), 1);
  return tg || jsonb_build_object(
    'is_self', p_user = me,
    'tables', counts,
    'rows_total', total,
    'projects', coalesce((counts ->> 'public.projects')::int, 0),
    'clients', coalesce((counts ->> 'public.clients')::int, 0),
    'files', files,
    'audit_kept', (select count(*) from public.audit_events a where ws is not null and a.workspace_id = ws),
    'records', jsonb_build_object(
      'quotes', coalesce((counts ->> 'public.quotes')::int, 0),
      'quote_versions', coalesce((counts ->> 'public.quote_versions')::int, 0),
      'delivery_records', coalesce((counts ->> 'public.delivery_records')::int, 0)),
    'fingerprint', md5(counts::text || coalesce(files::text, '')));
end $$;
revoke execute on function public.admin_preview_account_purge(uuid) from public, anon;
grant execute on function public.admin_preview_account_purge(uuid) to authenticated;

-- 법정 보관용 내보내기 묶음(견적·판·항목·납품 기록·고객·프로젝트). 서버가 CSV·PDF 로 바꾼다. 열람 기록 1줄
create or replace function public.admin_export_account_records(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  ws uuid;
  r  jsonb;
begin
  select w.id into ws from public.workspaces w where w.owner_user_id = p_user;
  if ws is null then
    return jsonb_build_object('workspace_id', null, 'quotes', '[]'::jsonb, 'quote_versions', '[]'::jsonb, 'quote_items', '[]'::jsonb,
                              'delivery_records', '[]'::jsonb, 'clients', '[]'::jsonb, 'projects', '[]'::jsonb, 'quote_documents', '[]'::jsonb);
  end if;
  r := jsonb_build_object(
    'workspace_id', ws,
    'workspace_name', (select w.name from public.workspaces w where w.id = ws),
    'quotes', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) from public.quotes x where x.workspace_id = ws),
    'quote_versions', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) from public.quote_versions x where x.workspace_id = ws),
    'quote_items', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) from public.quote_items x where x.workspace_id = ws),
    'delivery_records', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) from public.delivery_records x where x.workspace_id = ws),
    'clients', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'industry', x.industry) order by x.created_at), '[]'::jsonb) from public.clients x where x.workspace_id = ws),
    'projects', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'client_id', x.client_id, 'title', x.title, 'status', x.status, 'created_at', x.created_at) order by x.created_at), '[]'::jsonb) from public.projects x where x.workspace_id = ws),
    -- PDF 용: 견적 판마다 견적 번호·프로젝트 이름·항목(서버가 견적서 쪽으로 그린다)
    'quote_documents', (select coalesce(jsonb_agg(jsonb_build_object(
        'version', to_jsonb(v), 'quote_number', q.quote_number, 'project_title', p.title,
        'items', (select coalesce(jsonb_agg(to_jsonb(i) order by i.position), '[]'::jsonb) from public.quote_items i where i.quote_version_id = v.id))
        order by v.id), '[]'::jsonb)
      from public.quote_versions v
      join public.quotes q on q.id = v.quote_id
      left join public.artifacts a on a.id = v.artifact_id
      left join public.projects p on p.id = a.project_id
     where v.workspace_id = ws));
  perform app.admin_log(me, 'admin_export_account_records', jsonb_build_object('user_id', p_user,
    'quotes', jsonb_array_length(r -> 'quotes'), 'quote_versions', jsonb_array_length(r -> 'quote_versions'), 'delivery_records', jsonb_array_length(r -> 'delivery_records')), 1);
  return r;
end $$;
revoke execute on function public.admin_export_account_records(uuid) from public, anon;
grant execute on function public.admin_export_account_records(uuid) to authenticated;

-- 실행. p_exported: 화면의 「내보내기·별도 보관을 마쳤습니다」 체크(거래 기록 0건이면 서버가 true 로 보냄)
create or replace function public.admin_purge_account_workspace(
  p_user uuid, p_confirm_email text, p_reason text, p_fingerprint text, p_exported boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me     uuid := app.assert_admin();
  tg     jsonb := app.purge_target(p_user);
  ws     uuid := (tg ->> 'workspace_id')::uuid;
  rsn    text := nullif(btrim(coalesce(p_reason, '')), '');
  counts jsonb;
  files  jsonb;
  fp     text;
  tok    text := encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text || gen_random_uuid()::text, 'UTF8')), 'hex');
  tabs   text[];
  sql    text := '';
  i      int := 0;
  t      text;
  done   jsonb;
  nfiles int;
begin
  if p_user = me then
    raise exception 'VALIDATION: 자기 계정은 삭제할 수 없습니다' using errcode = '22023';
  end if;
  if (tg ->> 'is_admin')::boolean then
    raise exception 'VALIDATION: 관리자 계정은 삭제할 수 없습니다. 먼저 관리자 명단에서 빼 주세요' using errcode = '22023';
  end if;
  if not (tg ->> 'suspended')::boolean then
    raise exception 'VALIDATION: 이용 정지한 계정만 영구 삭제할 수 있습니다' using errcode = '22023';
  end if;
  if not (tg ->> 'retention_met')::boolean then
    raise exception 'VALIDATION: 이용 정지 후 30일이 지나야 영구 삭제할 수 있습니다(삭제 가능일 %)', tg ->> 'eligible_on' using errcode = '22023';
  end if;
  if tg ->> 'purged_at' is not null then
    raise exception 'VALIDATION: 이미 영구 삭제한 계정입니다' using errcode = '22023';
  end if;
  if lower(btrim(coalesce(p_confirm_email, ''))) <> lower(tg ->> 'email') then
    raise exception 'VALIDATION: confirm: 확인 문구가 대상 이메일과 같지 않습니다' using errcode = '22023';
  end if;
  if rsn is null or char_length(rsn) > 200 then
    raise exception 'VALIDATION: reason: 삭제 사유를 200자 이내로 적어 주세요' using errcode = '22023';
  end if;
  if p_exported is not true then
    raise exception 'VALIDATION: exported: 견적·거래 기록 내보내기와 별도 보관을 먼저 마쳐 주세요' using errcode = '22023';
  end if;

  counts := case when ws is null then '{}'::jsonb else app.purge_counts(ws) end;
  select jsonb_build_object('count', count(*), 'bytes', coalesce(sum((o.metadata ->> 'size')::bigint), 0)) into files
    from storage.objects o
   where ws is not null and o.bucket_id in ('source-assets', 'design-assets', 'video-files') and starts_with(o.name, ws::text || '/');
  fp := md5(counts::text || coalesce(files::text, ''));
  if p_fingerprint is distinct from fp then
    raise exception 'CONFLICT: 미리 보기 뒤 데이터가 바뀌었습니다. 미리 보기를 다시 열어 확인한 뒤 실행해 주세요' using errcode = 'P0001';
  end if;

  if ws is not null then
    -- 저장소 파일은 지울 파일 목록으로(서버가 저장소에서 지운 뒤 확인)
    insert into app.purge_storage_trash (bucket, key)
    select o.bucket_id, o.name from storage.objects o
     where o.bucket_id in ('source-assets', 'design-assets', 'video-files') and starts_with(o.name, ws::text || '/')
    on conflict do nothing;
    get diagnostics nfiles = row_count;

    -- 이 트랜잭션에서만 쓰는 토큰으로 불변 표 삭제를 허락
    insert into app.account_purge_tokens (workspace_id, token) values (ws, tok)
    on conflict (workspace_id) do update set token = excluded.token, created_at = now();
    perform set_config('app.purge_token', tok, true);

    -- 모든 업무실 표를 한 문장으로(서로 가리키는 표가 있어도 문장 끝에 외래 키 검사)
    tabs := app.purge_tables();
    foreach t in array tabs loop
      i := i + 1;
      sql := sql || case when i = 1 then 'with ' else ', ' end || format('d%s as (delete from %s where workspace_id = $1 returning 1)', i, t);
    end loop;
    -- 표가 많아 jsonb_build_object 인자 한도(100)를 넘지 않게 표마다 작은 묶음을 || 로 잇는다
    sql := sql || ' select ' || (
      select string_agg(format('jsonb_build_object(%L, (select count(*) from d%s))', tabs[k], k), ' || ') from generate_series(1, array_length(tabs, 1)) as k);
    execute sql into done using ws;

    delete from app.account_purge_tokens x where x.workspace_id = ws;
    perform set_config('app.purge_token', '', true);
    update public.workspaces w set name = '삭제된 업무실', updated_at = now() where w.id = ws;
  end if;

  insert into app.account_purges (user_id, workspace_id, reason, counts, purged_by)
  values (p_user, ws, rsn, coalesce(counts, '{}'::jsonb) || jsonb_build_object('files', files), me);
  perform app.admin_log(me, 'admin_purge_account_workspace', jsonb_build_object(
    'user_id', p_user, 'workspace_id', ws, 'rows', (select coalesce(sum(v::bigint), 0) from jsonb_each_text(coalesce(counts, '{}'::jsonb)) as e(k, v)),
    'files', nfiles, 'reason_length', char_length(rsn)), 1);
  return jsonb_build_object('user_id', p_user, 'workspace_id', ws, 'deleted', coalesce(done, '{}'::jsonb), 'files_queued', coalesce(nfiles, 0),
                            'anonymize_next', true);
end $$;
revoke execute on function public.admin_purge_account_workspace(uuid, text, text, text, boolean) from public, anon;
grant execute on function public.admin_purge_account_workspace(uuid, text, text, text, boolean) to authenticated;

-- 저장소 정리(서버가 지운 뒤 확인). 4개 버킷 관리자 삭제 정책(client-progress 는 005000 에 이미 있음)
create or replace function public.admin_list_purge_storage_trash(p_limit integer default 100) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin();
begin
  return (select coalesce(jsonb_agg(jsonb_build_object('bucket', x.bucket, 'key', x.key) order by x.created_at), '[]'::jsonb)
            from (select * from app.purge_storage_trash t order by t.created_at limit least(500, greatest(1, coalesce(p_limit, 100)))) x);
end $$;
revoke execute on function public.admin_list_purge_storage_trash(integer) from public, anon;
grant execute on function public.admin_list_purge_storage_trash(integer) to authenticated;

create or replace function public.admin_confirm_purge_storage_trash(p_items jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  n  int;
begin
  delete from app.purge_storage_trash t
   using jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as r(bucket text, key text)
   where t.bucket = r.bucket and t.key = r.key
     and not exists (select 1 from storage.objects o where o.bucket_id = t.bucket and o.name = t.key);
  get diagnostics n = row_count;
  perform app.admin_log(me, 'admin_confirm_purge_storage_trash', jsonb_build_object('confirmed', n), n);
  return n;
end $$;
revoke execute on function public.admin_confirm_purge_storage_trash(jsonb) from public, anon;
grant execute on function public.admin_confirm_purge_storage_trash(jsonb) to authenticated;

-- 관리자는 「지울 파일 목록에 오른 파일」만 보고 지울 수 있다(고객 파일 전체 읽기 권한을 주지 않는다).
-- 저장소 삭제는 읽기 정책으로도 보여야 지워지므로 읽기·삭제 정책을 같은 조건으로 둔다
create or replace function app.purge_trash_has(p_bucket text, p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin() and exists (select 1 from app.purge_storage_trash t where t.bucket = p_bucket and t.key = p_name)
$$;
revoke execute on function app.purge_trash_has(text, text) from public, anon;
grant execute on function app.purge_trash_has(text, text) to authenticated;

create policy purge_objects_admin_select on storage.objects
  for select to authenticated
  using (bucket_id in ('source-assets', 'design-assets', 'video-files') and app.purge_trash_has(bucket_id, name));
create policy purge_objects_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id in ('source-assets', 'design-assets', 'video-files') and app.purge_trash_has(bucket_id, name));

-- ─────────────────────────────────────────────
-- 4) 숨긴 파일 영구 삭제(신청 프로젝트 자료함의 숨긴 자료)
-- ─────────────────────────────────────────────
create or replace function public.admin_preview_hidden_item_purge(p_item_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := app.assert_admin();
  it app.request_project_items;
begin
  select * into it from app.request_project_items i where i.id = p_item_id;
  if not found then
    raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  perform app.admin_log(me, 'admin_preview_hidden_item_purge', jsonb_build_object('item_id', p_item_id), 1);
  return jsonb_build_object(
    'id', it.id, 'title', it.title, 'hidden', it.hidden_at is not null, 'hidden_at', it.hidden_at,
    'file_name', it.file_name, 'file_bytes', it.file_bytes, 'has_file', it.file_key is not null,
    'attached_updates', (select count(*) from app.request_project_updates u where p_item_id = any (u.item_ids)),
    'audit_kept', (select count(*) from public.admin_access_log l where l.params ->> 'item_id' = p_item_id::text));
end $$;
revoke execute on function public.admin_preview_hidden_item_purge(uuid) from public, anon;
grant execute on function public.admin_preview_hidden_item_purge(uuid) to authenticated;

create or replace function public.admin_purge_hidden_item(p_item_id uuid, p_confirm text, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me  uuid := app.assert_admin();
  it  app.request_project_items;
  rsn text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into it from app.request_project_items i where i.id = p_item_id for update;
  if not found then
    raise exception 'NOT_FOUND: 자료를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if it.hidden_at is null then
    raise exception 'VALIDATION: 먼저 숨김 처리한 자료만 영구 삭제할 수 있습니다' using errcode = '22023';
  end if;
  if btrim(coalesce(p_confirm, '')) <> '영구 삭제' then
    raise exception 'VALIDATION: confirm: 확인을 위해 「영구 삭제」라고 입력해 주세요' using errcode = '22023';
  end if;
  if rsn is null or char_length(rsn) > 200 then
    raise exception 'VALIDATION: reason: 삭제 사유를 200자 이내로 적어 주세요' using errcode = '22023';
  end if;
  update app.request_project_updates u set item_ids = array_remove(u.item_ids, p_item_id), updated_at = now() where p_item_id = any (u.item_ids);
  delete from app.request_project_items i where i.id = p_item_id; -- 파일은 트리거가 지울 파일 목록(request_project_file_trash)에 넣는다
  perform app.admin_log(me, 'admin_purge_hidden_item', jsonb_build_object('item_id', p_item_id, 'project_id', it.project_id, 'had_file', it.file_key is not null, 'reason_length', char_length(rsn)), 1);
  return jsonb_build_object('id', p_item_id, 'deleted', true, 'file_queued', it.file_key is not null);
end $$;
revoke execute on function public.admin_purge_hidden_item(uuid, text, text) from public, anon;
grant execute on function public.admin_purge_hidden_item(uuid, text, text) to authenticated;

-- ─────────────────────────────────────────────
-- 5) 운영 스크립트 확인용(scripts/anonymize-account.mts, 관리자 키 = service_role 만)
--    영구 삭제를 마친 계정인지와 원래 이메일(가입 허용 목록에서 뺄 때 씀)을 돌려준다
-- ─────────────────────────────────────────────
create or replace function public.ops_account_purge_status(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'purged_at', (select p.purged_at from app.account_purges p where p.user_id = p_user),
    'email', (select u.email from auth.users u where u.id = p_user),
    'is_admin', exists (select 1 from app.admins a where a.user_id = p_user))
$$;
revoke execute on function public.ops_account_purge_status(uuid) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.ops_account_purge_status(uuid) to service_role;
  end if;
end $$;
