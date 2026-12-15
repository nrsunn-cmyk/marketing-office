-- AUTOKIT-CARDNEWS-03: 카드뉴스 스튜디오 「이 카드뉴스의 게시 기록」·「이미 게시했습니다」 경고(원본 cns_insta_posts.project_id) 복원.
-- 앱 인스타 글(autokit_insta_posts)에 어느 카드뉴스 프로젝트에서 올렸는지 잇는 칸을 더한다.
-- (번호, 주인) 복합 외래키라 본인 프로젝트에만 이을 수 있다(외래키 확인은 RLS를 거치지 않으므로 주인까지 함께 맞춘다).
-- 프로젝트를 지우면 글은 남고 연결 칸만 비운다(user_id 는 그대로 둔다, PG15+ 열 지정 set null).

alter table public.autokit_cardnews_projects
  add constraint autokit_cardnews_projects_id_user unique (id, user_id);

alter table public.autokit_insta_posts
  add column cardnews_project_id uuid,
  add constraint autokit_insta_posts_cardnews_project
    foreign key (cardnews_project_id, user_id) references public.autokit_cardnews_projects (id, user_id)
    on delete set null (cardnews_project_id);

create index autokit_insta_posts_cardnews_project on public.autokit_insta_posts (cardnews_project_id, created_at desc)
  where cardnews_project_id is not null;
