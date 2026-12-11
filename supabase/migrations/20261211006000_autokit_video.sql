-- AUTOKIT-RESTORE-01: 영상 분석 — 작업 프로젝트(30일 보관)와 프롬프트 보관함. 관리자 본인 것만.
create table public.autokit_svs_saved_prompts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null default '제목 없는 프롬프트',
  idea_title text not null default '',
  hook       text not null default '',
  keyword    text not null default '',
  bgm_prompt jsonb,
  prompts    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index autokit_svs_saved_prompts_user_created on public.autokit_svs_saved_prompts (user_id, created_at desc);

create table public.autokit_svs_projects (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null default '제목 없는 프로젝트',
  keyword    text not null default '',
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index autokit_svs_projects_user_updated on public.autokit_svs_projects (user_id, updated_at desc);

alter table public.autokit_svs_saved_prompts enable row level security;
alter table public.autokit_svs_projects enable row level security;
create policy autokit_svs_saved_prompts_own on public.autokit_svs_saved_prompts for all to authenticated
  using (user_id = (select auth.uid()) and (select public.admin_whoami()))
  with check (user_id = (select auth.uid()) and (select public.admin_whoami()));
create policy autokit_svs_projects_own on public.autokit_svs_projects for all to authenticated
  using (user_id = (select auth.uid()) and (select public.admin_whoami()))
  with check (user_id = (select auth.uid()) and (select public.admin_whoami()));
revoke all on public.autokit_svs_saved_prompts, public.autokit_svs_projects from public, anon, authenticated;
grant select, insert, update, delete on public.autokit_svs_saved_prompts, public.autokit_svs_projects to authenticated;
