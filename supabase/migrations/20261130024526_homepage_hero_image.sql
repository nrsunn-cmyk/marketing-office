-- 홈페이지 대표 이미지 한 장의 교체와 복원을 원자적으로 처리한다.
create table app.homepage_hero_image (
  id boolean primary key default true check (id),
  revision integer not null default 0,
  mime_type text,
  body bytea,
  check ((mime_type is null) = (body is null))
);
revoke all on app.homepage_hero_image from public, anon, authenticated;
insert into app.homepage_hero_image default values;

-- 공개 홈페이지에 이미 표시되는 이미지와 표시 상태만 읽는다.
create function public.homepage_hero_image(p_include_body boolean default false)
returns table(revision integer, mime_type text, image_base64 text)
language sql stable security definer set search_path = '' as $$
  select h.revision, h.mime_type, case when p_include_body then encode(h.body, 'base64') end
  from app.homepage_hero_image h where h.id
$$;
revoke execute on function public.homepage_hero_image(boolean) from public;
grant execute on function public.homepage_hero_image(boolean) to anon, authenticated;

create function public.admin_set_homepage_hero_image(
  p_expected_revision integer, p_mime_type text default null, p_image_base64 text default null
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := app.assert_admin();
  image bytea;
begin
  if p_expected_revision is null or p_expected_revision < 0
     or (p_mime_type is null) <> (p_image_base64 is null) then
    raise exception 'VALIDATION: 잘못된 이미지 요청입니다' using errcode = '22023';
  end if;

  if p_image_base64 is not null then
    if length(p_image_base64) > 2796204 then
      raise exception 'VALIDATION: 이미지는 2MB 이하여야 합니다' using errcode = '22023';
    end if;
    image := decode(p_image_base64, 'base64');
    if octet_length(image) > 2097152 or not (case p_mime_type
      when 'image/jpeg' then substring(image from 1 for 3) = decode('ffd8ff', 'hex')
      when 'image/png' then substring(image from 1 for 8) = decode('89504e470d0a1a0a', 'hex')
      when 'image/webp' then substring(image from 1 for 4) = decode('52494646', 'hex')
                            and substring(image from 9 for 4) = decode('57454250', 'hex')
      else false end) then
      raise exception 'VALIDATION: 2MB 이하 JPG·PNG·WEBP 이미지를 선택해 주세요' using errcode = '22023';
    end if;
  end if;

  update app.homepage_hero_image
  set body = image, mime_type = p_mime_type, revision = revision + 1
  where id and revision = p_expected_revision;
  if not found then
    return false;
  end if;

  perform app.admin_log(actor, 'admin_set_homepage_hero_image',
    jsonb_build_object('action', case when image is null then 'restore' else 'replace' end), 1);
  return true;
end
$$;
revoke execute on function public.admin_set_homepage_hero_image(integer, text, text) from public, anon;
grant execute on function public.admin_set_homepage_hero_image(integer, text, text) to authenticated;
