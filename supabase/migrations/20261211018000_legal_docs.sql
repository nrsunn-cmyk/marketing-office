-- LEGAL-ADMIN-01: 약관·개인정보 문안을 관리자 화면에서 고치고 게시한다(주인님 승인 2026-12-11)
--   terms: 이용약관(/terms 와 고객 가입) / privacy: 고객 가입 때의 개인정보 수집·이용 동의 / policy: 개인정보 처리방침(/privacy)
-- 초안(app.legal_drafts)은 고칠 수 있고, 게시본(app.client_consent_versions)은 고치거나 지울 수 없다.
-- 문구를 바꾸면 새 판이 생기고, 앞서 동의한 기록은 그때의 판을 그대로 가리킨다.
alter table app.client_consent_versions drop constraint client_consent_versions_kind_check;
alter table app.client_consent_versions add constraint client_consent_versions_kind_check check (kind in ('terms', 'privacy', 'policy'));

create table app.legal_drafts (
  kind       text primary key check (kind in ('terms', 'privacy', 'policy')),
  title      text not null check (char_length(btrim(title)) between 1 and 100),
  body       text not null check (char_length(btrim(body)) between 1 and 20000),
  revision   integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table app.legal_drafts enable row level security;
revoke all on app.legal_drafts from public, anon, authenticated;

create function public.admin_legal_docs() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.assert_admin();
  return (
    select jsonb_agg(jsonb_build_object('kind', d.kind, 'title', d.title, 'body', d.body, 'revision', d.revision, 'updated_at', d.updated_at,
             'current', (app.client_consent_current(d.kind)).version,
             'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body, 'effective_at', v.effective_at) order by v.effective_at desc)
                                     from app.client_consent_versions v where v.kind = d.kind), '[]')) order by d.kind)
      from app.legal_drafts d);
end $$;

-- 초안 저장. 화면이 본 판(revision)과 다르면 CONFLICT. 돌려줌: 새 판
create function public.admin_save_legal_draft(p_kind text, p_title text, p_body text, p_revision integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare me uuid := app.assert_admin(); d app.legal_drafts;
begin
  select * into d from app.legal_drafts x where x.kind = p_kind for update;
  if d.kind is null then
    raise exception 'NOT_FOUND: 문서를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if d.revision is distinct from p_revision then
    raise exception 'CONFLICT: 다른 곳에서 먼저 고쳤습니다' using errcode = 'P0001';
  end if;
  if coalesce(char_length(btrim(p_title)), 0) not between 1 and 100 or coalesce(char_length(btrim(p_body)), 0) not between 1 and 20000 then
    raise exception 'VALIDATION: 제목은 100자, 내용은 20,000자 이하로 입력해 주세요' using errcode = '22023';
  end if;
  update app.legal_drafts x set title = btrim(p_title), body = btrim(p_body), revision = x.revision + 1, updated_at = now(), updated_by = me
   where x.kind = p_kind returning * into d;
  perform app.admin_log(me, 'admin_save_legal_draft', jsonb_build_object('kind', p_kind, 'revision', d.revision), 1);
  return d.revision;
end $$;

-- 저장된 초안을 새 판으로 게시한다. p_effective_at 이 비었거나 지난 시각이면 지금부터. 돌려줌: 판 이름
create function public.admin_publish_legal_doc(p_kind text, p_revision integer, p_effective_at timestamptz) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me   uuid := app.assert_admin();
  d    app.legal_drafts;
  last app.client_consent_versions;
  eff  timestamptz := greatest(coalesce(p_effective_at, now()), now());
  v    text;
begin
  select * into d from app.legal_drafts x where x.kind = p_kind for update;
  if d.kind is null then
    raise exception 'NOT_FOUND: 문서를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  if d.revision is distinct from p_revision then
    raise exception 'CONFLICT: 다른 곳에서 먼저 고쳤습니다' using errcode = 'P0001';
  end if;
  if (d.title || d.body) ~ '[【】]' then
    raise exception 'VALIDATION: 【】로 표시한 빈칸을 모두 채운 뒤 게시해 주세요' using errcode = '22023';
  end if;
  if eff > now() + interval '1 year' then
    raise exception 'VALIDATION: 시행일은 1년 안으로 정해 주세요' using errcode = '22023';
  end if;
  select * into last from app.client_consent_versions x where x.kind = p_kind order by x.effective_at desc limit 1;
  if last.title = d.title and last.body = d.body then
    raise exception 'VALIDATION: 이미 게시한 내용과 같습니다' using errcode = '22023';
  end if;
  if last.effective_at >= eff then
    raise exception 'VALIDATION: 시행일을 먼저 게시한 판보다 뒤로 정해 주세요' using errcode = '22023';
  end if;
  v := p_kind || '-' || to_char(eff at time zone 'Asia/Seoul', 'YYYYMMDD') || '-' || (select count(*) + 1 from app.client_consent_versions x where x.kind = p_kind);
  insert into app.client_consent_versions (kind, version, title, body, effective_at) values (p_kind, v, d.title, d.body, eff);
  perform app.admin_log(me, 'admin_publish_legal_doc', jsonb_build_object('kind', p_kind, 'version', v, 'effective_at', eff), 1);
  return v;
end $$;

-- 홈페이지 /terms(terms)·/privacy(policy). 게시한 판이 없으면 null
create function public.public_legal_doc(p_kind text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('version', v.version, 'title', v.title, 'body', v.body, 'effective_at', v.effective_at)
    from app.client_consent_current(p_kind) v where p_kind in ('terms', 'policy') and v.version is not null
$$;

revoke execute on function public.admin_legal_docs(), public.admin_save_legal_draft(text, text, text, integer),
  public.admin_publish_legal_doc(text, integer, timestamptz), public.public_legal_doc(text) from public, anon;
grant execute on function public.admin_legal_docs(), public.admin_save_legal_draft(text, text, text, integer),
  public.admin_publish_legal_doc(text, integer, timestamptz) to authenticated;
grant execute on function public.public_legal_doc(text) to anon, authenticated;

-- 첫 초안(게시 아님). 【】 빈칸을 관리자가 채운 뒤 게시한다
insert into app.legal_drafts (kind, title, body) values
('terms', '고객 화면 이용약관', $t$제1조 (목적)
이 약관은 【상호: 확인 필요】(이하 "나다움")가 의뢰 고객에게 제공하는 고객 화면 서비스(이하 "서비스")의 이용 조건을 정합니다.

제2조 (서비스의 내용)
① 나다움은 고객에게 다음 기능을 무료로 제공합니다.
1. 의뢰한 작업의 진행 상황과 결과물 보기
2. 결과물에 대한 확인, 수정 요청, 의견 남기기
3. 결과물의 공개 여부에 대한 동의와 철회
② 작업의 범위, 금액, 일정, 저작권 등은 이 약관이 아니라 고객과 나다움이 따로 맺는 견적·계약으로 정합니다. 내용이 다르면 그 견적·계약을 먼저 적용합니다.

제3조 (약관의 게시와 변경)
① 나다움은 이 약관을 가입 화면에 보여 줍니다. 고객이 요청하면 사본을 드립니다.
② 약관을 바꿀 때는 시행일 7일 전부터, 고객에게 불리한 변경은 30일 전부터 바뀌는 내용과 시행일을 이메일로 알리고 화면에 게시합니다.
③ 바뀐 약관에 동의하지 않는 고객은 시행일 전까지 언제든 탈퇴할 수 있습니다.

제4조 (가입)
① 서비스는 나다움이 보낸 초대 링크를 받은 만 14세 이상인 사람만 가입할 수 있습니다. 초대 링크의 기한은 7일입니다.
② 초대받은 이메일과 같은 이메일로 가입하고 메일 확인을 마쳐야 합니다.
③ 다른 이메일로 5번 시도하면 그 초대 링크는 쓸 수 없게 됩니다. 이때는 나다움에 새 링크를 요청해 주세요.

제5조 (계정 관리)
① 고객은 초대 링크와 비밀번호를 다른 사람에게 알려 주지 않아야 합니다.
② 다른 사람이 계정을 쓴 것을 알게 되면 바로 나다움에 알려 주세요.

제6조 (결과물 확인의 의미)
고객 화면에서 누르는 "확인"은 결과물을 살펴보았다는 기록이며, 계약상 검수 완료나 대금 지급 의무의 확정을 뜻하지 않습니다.

제7조 (결과물의 공개)
① 나다움은 고객이 따로 동의한 결과물만 홈페이지 등에 공개합니다. 이 약관에 동의한 것만으로는 공개에 동의한 것이 되지 않습니다.
② 공개에 동의하지 않아도 서비스 이용과 작업 의뢰에 불이익이 없습니다.
③ 고객은 언제든 공개 동의를 철회할 수 있고, 철회하면 나다움은 바로 공개를 중단합니다.

제8조 (고객이 남긴 글과 자료)
① 고객이 남긴 글과 자료의 권리는 고객에게 있으며, 나다움은 의뢰받은 작업을 위해서만 씁니다.
② 다른 사람의 권리를 침해하거나 법에 어긋나는 자료를 올려서는 안 됩니다.

제9조 (이용 제한)
① 고객이 다른 사람의 계정을 도용하거나, 서비스를 공격하거나, 법을 어긴 경우 나다움은 계정 이용을 멈출 수 있습니다.
② 이때 나다움은 이유를 알리고 고객이 의견을 말할 기회를 줍니다. 급한 경우에는 먼저 멈추고 바로 알립니다.

제10조 (서비스의 중단과 종료)
① 점검이나 장애로 서비스를 잠시 멈출 수 있으며, 예정된 점검은 미리 알립니다.
② 서비스를 끝낼 때는 30일 전에 이메일로 알리고 고객이 결과물을 받을 수 있게 합니다.

제11조 (탈퇴)
고객은 고객 화면에서 직접 탈퇴하거나 【고객 연락 이메일: 확인 필요】 또는 【대표 전화: 확인 필요】로 언제든 탈퇴를 요청할 수 있고, 나다움은 지체 없이 처리합니다. 탈퇴해도 이미 맺은 작업 계약은 그대로 유지됩니다.

제12조 (책임)
나다움의 고의 또는 과실로 고객에게 손해가 생기면 나다움이 관계 법령에 따라 배상합니다. 천재지변처럼 나다움의 잘못이 없는 이유로 생긴 장애에는 책임을 지지 않습니다.

제13조 (준거법과 분쟁)
① 이 약관은 대한민국 법을 따릅니다.
② 분쟁이 생기면 먼저 서로 협의하고, 소송은 관계 법령이 정한 법원에 냅니다.

나다움 정보
상호: 【확인 필요】 / 대표자: 【확인 필요】 / 사업자등록번호: 【확인 필요】 / 주소: 【확인 필요】 / 전화: 【확인 필요】 / 이메일: 【확인 필요】
시행일: 【확인 필요】$t$),
('privacy', '개인정보 수집·이용 동의', $t$나다움은 고객 계정을 만들고 운영하기 위해 아래와 같이 개인정보를 수집·이용합니다.

1. 수집·이용 목적
- 초대받은 고객인지 확인, 가입과 로그인
- 의뢰한 작업의 진행 상황과 결과물 보여 주기
- 고객의 확인·수정 요청·의견 처리, 공개 동의 관리
- 부정 이용 방지와 문의 응대

2. 수집 항목
- 가입할 때: 이메일, 비밀번호(알아볼 수 없게 암호화해 저장), 상담 때 적은 담당자 이름
- 이용할 때: 고객이 남긴 확인·수정 요청·의견, 공개 동의와 철회 기록
- 자동으로 생기는 것: 접속 일시, IP 주소, 브라우저 정보, 로그인 유지용 쿠키, 초대·가입 이력, 약관 동의 기록

3. 보유·이용 기간 (중요)
- 계정 정보: 탈퇴 또는 삭제 요청 때까지이며, 그 뒤 지체 없이 파기합니다.
- 의견·확인·공개 동의 기록: 【기간 결정 필요. 제안: 작업이 끝난 뒤 3년】
- 약관 동의·초대 이력(이름과 이메일 없이 식별 번호만): 【기간 결정 필요. 제안: 탈퇴 뒤 3년】
- 접속 기록: 【기간 확인 필요】
- 법에서 보존을 정한 기록은 그 기간 동안 따로 보관합니다.

4. 동의를 거부할 권리
동의하지 않을 수 있습니다. 다만 위 항목은 고객 계정에 꼭 필요해 동의하지 않으면 고객 계정을 만들 수 없습니다. 이 경우에도 접수번호와 전화번호 끝 4자리로 진행 상황을 볼 수 있습니다.

5. 개인정보 처리를 맡기는 곳과 국외 이전 (알림)
- Supabase: 데이터 보관과 로그인 처리. 보관 지역은 대한민국 서울이며 운영사는 【법인명·국가·연락처 확인 필요】입니다.
- Vercel: 웹 화면 제공. 처리 지역은 【확인 필요】이며 운영사는 【법인명·국가·연락처 확인 필요】입니다.
- Resend: 가입 확인 메일 발송(이메일 주소). 처리 국가는 【확인 필요】이며 운영사는 【법인명·국가·연락처 확인 필요】입니다.
- 국외로 옮겨지는 항목·시기·방법·보유 기간, 거부 방법과 효과: 【확인 필요】

6. 고객의 권리
고객은 언제든 자신의 개인정보를 보고, 고치고, 지우고, 처리를 멈추게 하거나 동의를 철회할 수 있습니다.
연락처: 【개인정보 담당 이름 또는 부서: 확인 필요】 / 【전화: 확인 필요】 / 【이메일: 확인 필요】
시행일: 【확인 필요】$t$),
('policy', '개인정보 처리방침', $t$【상호】(이하 「나다움」)은 개인정보를 아래와 같이 처리합니다.

## 1. 처리 목적, 항목, 보유 기간
| 구분 | 목적 | 항목 | 보유 기간 |
|---|---|---|---|
| 상담 신청 | 프로젝트 상담 확인, 견적 안내, 회신 연락 및 진행 상황 안내 | 필수: 업체명, 담당자 이름, 연락처, 요청 서비스, 요청 내용. 선택: 참고 URL, 희망 일정, 예상 예산 | 【기간 결정 필요. 지금 화면 문구는 「관리자 삭제 시까지」】 |
| 상담 신청 | 반복 제출 방지 | IP 주소를 알아볼 수 없게 바꾼 값 | 【기간 결정 필요】 |
| 진행 공유 | 진행 상황과 결과물 안내, 의견 처리 | 접수번호, 고객이 남긴 확인·수정 요청·의견 | 【기간 결정 필요. 제안: 작업이 끝난 뒤 3년】 |
| 고객 계정 | 본인 확인, 가입과 로그인 | 이메일, 비밀번호(암호화), 담당자 이름 | 탈퇴 또는 삭제 요청 때까지 |
| 고객 계정 | 동의 확인 | 약관 동의·초대·공개 동의 기록 | 【기간 결정 필요. 제안: 탈퇴 뒤 3년】 |
| 접속 | 서비스 운영과 보안 | 접속 일시, IP 주소, 브라우저 정보 | 【Supabase·Vercel 보관 기간 확인 필요】 |

법에서 보존을 정한 기록은 그 기간 동안 따로 보관합니다. 【해당하는 법과 항목 확인 필요】

## 2. 제3자 제공
고객의 동의나 법률의 근거 없이 개인정보를 다른 곳에 제공하지 않습니다. 【실제 제공이 없는지 확인 필요】

## 3. 처리 위탁과 국외 이전
| 받는 곳 | 맡기는 일 | 항목 | 국가, 연락처, 보유 기간 |
|---|---|---|---|
| Supabase 【법인명】 | 데이터 보관, 로그인 | 1항의 모든 항목 | 보관 지역 서울. 【운영사 국가·연락처】 |
| Vercel 【법인명】 | 웹 화면 제공 | 접속 기록, 전송 중인 입력 내용 | 【확인 필요】 |
| Resend 【법인명】 | 메일 발송 | 이메일 주소 | 【확인 필요】 |
| 솔라피 【법인명, 문자를 켤 때만】 | 문자 발송 | 휴대전화 번호 | 【확인 필요】 |

국외로 옮기는 근거, 시기와 방법, 거부하는 방법과 거부했을 때의 영향: 【확인 필요】

## 4. 파기
보유 기간이 끝나거나 목적을 이루면 지체 없이 파기합니다. 전자 기록은 되살릴 수 없게 지우고, 백업에 남은 것은 【백업 보관 기간 확인 필요】 안에 지워집니다.

## 5. 고객의 권리
고객과 법정대리인은 언제든 개인정보를 보고, 고치고, 지우고, 처리를 멈추게 하거나 동의를 철회할 수 있습니다. 아래 7항의 연락처로 요청하면 본인임을 확인한 뒤 처리합니다.

## 6. 쿠키와 안전 조치
- 로그인 유지를 위해 쿠키를 씁니다. 브라우저 설정에서 막을 수 있으며, 막으면 로그인할 수 없습니다. 화면 밝기 설정은 이용자의 브라우저에만 저장합니다.
- 접근 권한을 담당자로 제한하고, 전송 구간과 비밀번호를 암호화하며, 관리자의 열람을 기록합니다.

## 7. 개인정보 보호책임자
【성명 또는 부서】 / 【전화】 / 【이메일】

개인정보 침해에 대한 도움은 개인정보침해신고센터(국번 없이 118) 등에서 받을 수 있습니다. 【공개 전 기관 연락처 확인】

## 8. 시행과 변경
시행일 【확인 필요】. 내용이 바뀌면 시행 전에 홈페이지에 알립니다.$t$);
