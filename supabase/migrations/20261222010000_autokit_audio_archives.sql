-- 음악·음성 보고서 보관함. 원본 음원은 저장하지 않는다.
create table public.autokit_audio_archives (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  mode text not null check (mode in ('music', 'speech')),
  title text not null check (char_length(btrim(title)) between 1 and 250),
  duration text not null default '',
  genre_or_lang text not null default '',
  bpm_or_meta text not null default '',
  summary text not null default '',
  prompt_text text not null default '',
  result_json jsonb not null check (
    jsonb_typeof(result_json) = 'object'
    and (result_json ->> 'mode') is not distinct from mode
    and jsonb_typeof(result_json -> 'data') is not distinct from 'object'
    and octet_length(result_json::text) <= 1048576
  ),
  created_at timestamptz not null default now(),
  constraint autokit_audio_archives_request unique (user_id, request_id),
  constraint autokit_audio_archives_preview_size check (
    char_length(duration) <= 200 and char_length(genre_or_lang) <= 200
    and char_length(bpm_or_meta) <= 200 and char_length(summary) <= 4000
    and octet_length(prompt_text) <= 1048576
  )
);

create index autokit_audio_archives_owner_latest
  on public.autokit_audio_archives (user_id, created_at desc, id desc);

alter table public.autokit_audio_archives enable row level security;
create policy autokit_audio_archives_own on public.autokit_audio_archives
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.admin_whoami()))
  with check (user_id = (select auth.uid()) and (select public.admin_whoami()));

revoke all on public.autokit_audio_archives from public, anon, authenticated;
grant select, insert, delete on public.autokit_audio_archives to authenticated;

-- 검색어를 와일드카드 없이 부분 문자열로 비교하고 목록에서 전체 결과를 제외한다.
create function public.autokit_list_audio_archives(p_mode text, p_query text)
returns table (
  id uuid, mode text, title text, duration text, genre_or_lang text,
  bpm_or_meta text, summary text, prompt_text text, created_at timestamptz
)
language sql stable security invoker set search_path = '' as $$
  select a.id, a.mode, a.title, a.duration, a.genre_or_lang,
         a.bpm_or_meta, a.summary, left(a.prompt_text, 240), a.created_at
    from public.autokit_audio_archives a
   where a.user_id = (select auth.uid())
     and (p_mode is null or a.mode = p_mode)
     and length(p_query) <= 120
     and (
       p_query = ''
       or strpos(lower(a.title), lower(p_query)) > 0
       or strpos(lower(a.genre_or_lang), lower(p_query)) > 0
       or strpos(lower(a.summary), lower(p_query)) > 0
       or strpos(lower(a.prompt_text), lower(p_query)) > 0
     )
$$;
revoke all on function public.autokit_list_audio_archives(text, text) from public, anon, authenticated;
grant execute on function public.autokit_list_audio_archives(text, text) to authenticated;
