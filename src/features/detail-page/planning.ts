export const sections = [
  "01.인트로", "02.수치 강조", "03.특장점", "04.원료 소개", "05.사용법",
  "06.고객 리뷰", "07.차별화 비교", "08.상품 구성", "09.브랜드 스토리", "10.FAQ",
  "11.갤러리", "12.이벤트 안내", "13.인증서", "14.할인", "15.배송",
];

export const skills = [
  ["핵심 강점", "제품 특징을 고객 혜택으로 바꿔 중요도와 입증 가능성 순으로 3~5개를 골라 주세요. 순위, USP, 특징, 혜택, 확보한 근거와 필요한 근거를 표로 정리하고 첫 화면 제목과 보조 문구, 증명 장면을 제안하세요."],
  ["타깃", "기존 타깃이 있으면 적합성을 먼저 진단하세요. 누가 어떤 순간에 어떤 문제를 해결하려는지, 구매 기준과 장벽, 포지셔닝 한 줄, 키워드 3~5개와 첫 화면 문구를 제안하세요. 인구통계 추정은 가설로 표시하세요."],
  ["페이지 구조", "구매 흐름에 맞게 후보 중 최소 7개를 선택해 원래 번호와 이름을 유지하고 순서, 기획 의도와 이유를 적으세요. 확인받은 뒤에만 각 섹션의 가제, 본문 뼈대, 필요한 사진과 근거를 작성하세요."],
  ["브랜딩", "고객 고민과 USP를 연결하는 브랜드 캐릭터와 비유, 핵심 어조 하나와 보조 키워드 둘, 금지 표현, 개선 전후 문구를 제안하세요. 신념, 해결 방식, 체감 경험을 연결해 캐치프레이즈를 쓰세요."],
  ["이미지 기획", "고정할 외형, 재질, 색, 패키지를 먼저 확인하세요. 확정한 섹션별로 목표, 본품 필요성, 사진 유형, 기획 의도, 피사체와 동작, 배경, 앵글, 조명, 제작 방법을 제안하세요. 실물 재현은 촬영이나 합성을 우선하고 근거 없는 도표와 글자 배치는 제외하세요. 한 번에 1개, 3개, 전체 중 분량을 확인하세요."],
  ["컬러", "제품과 고객 상황에 맞는 콘셉트명, 감성 키워드 3개와 이유를 제안하고 확인받으세요. 확정 후 메인, 보조, 포인트, 배경의 HEX, 선택 이유, 위치를 표로 쓰고 명도와 대비를 검토하세요. 승인된 색만 요청 시 시각화하세요."],
  ["리뷰 분석", "유효 리뷰에서 만족과 불만을 각각 최대 3개 주제로 분류하세요. 주제별로 언급한 리뷰 수, 유효 수 대비 비율, 실제 인용을 적으세요. 한 리뷰의 동일 주제는 한 번만 세며 주제 간 중복을 알리세요. 자사 강점 또는 경쟁사와의 차이를 근거 범위에서 제안하세요."],
  ["페이지 피드백", "대상 페이지의 문제, 해결, 근거, 혜택, 구매 행동 순서를 검토하세요. 자사면 수정 우선순위와 문구 전후를, 경쟁사면 관찰한 설득 장치와 차별화 방법을 제안하세요. 관찰과 예상 효과를 구분하고 캡처가 없는 화면은 미확인으로 표시하세요."],
  ["카피 작성", "확정 순서대로 각 섹션에 표 하나씩 작성하세요. 01~10은 제공한 시트명, 열 순서, 빈칸을 지키고 11~15는 별도 텍스트로 작성하세요. 첫 화면에 핵심 혜택을 배치하고 리뷰는 자사 원문만 인용하세요. 미확인 가격, 수치, 할인, 인증, FAQ 답변은 비워 두고 확인 목록을 표 밖에 작성하세요."],
  ["Midjourney", "사용처, 피사체와 분위기를 확인한 뒤 v7용 영문 이미지 프롬프트 3~5개를 각각 코드 블록과 한국어 뜻으로 제안하세요. 동작, 배경, 앵글, 렌즈와 조명을 달리하고 모델 파라미터는 생략하세요. 이미지 생성은 하지 마세요."],
  ["Nano Banana", "생성 또는 편집, 기본 또는 Pro 모델을 확인하세요. 편집 시 첨부 순서대로 image 1부터 역할을 명시하고 고정 요소를 유지하세요. 기본은 키워드 중심, Pro는 변경점과 조명, 구도를 문장으로 적어 영문 프롬프트 1~3안과 한국어 뜻을 주세요. 이미지 생성은 하지 마세요."],
] as const;

export function countReviews(text: string) {
  const lines = text ? text.split(/\r?\n/).map(line => line.trim()) : [];
  const nonempty = lines.filter(Boolean);
  const reviews = [...new Set(nonempty)];
  return { reviews, total: lines.length, empty: lines.length - nonempty.length, duplicates: nonempty.length - reviews.length };
}

export const sheets = [
  ["01_인트로", "Title Subtitle Point01 Point02 Point03", 1],
  ["02_수치 강조", "Title01 Title02 Point01 Point02 Point03", 2],
  ["03_특장점", "Title01 Title02 Subtitle01 Subtitle02 Subtitle03 Copy01", 2],
  ["04_원료 재료", "Title01 Title02 Point01 Point02 Point03 Point04 Copy01", 2],
  ["05_사용법", "Title01 Title02 Step01 Step02 Step03 Step04 Copy01", 2],
  ["06_고객리뷰", "Title01 Title02 Review Copy", 4],
  ["07_차별화 비교", "Title01 Title02 Before01 After01 Before02 After02 Before03 After03 Copy01", 1],
  ["08_상품구성", "Title01 Title02 Package01 Price01 Package02 Price02 Package03 Price03", 2],
  ["09_브랜드 스토리", "Title01 Title02 Copy01", 1],
  ["10_FAQ", "Title01 Title02 Question01 Question02 Question03 Question04", 2],
] as const;

export function prepareCopy(selected: number[], product: string, strengths: string[], reviews: string[]) {
  return selected.filter(index => index >= 0 && index < sheets.length).map(index => {
    const [name, columns, count] = sheets[index];
    const headers = columns.split(" ");
    const rows = Array.from({ length: count }, () => headers.map(() => ""));
    if (index === 0) {
      rows[0][0] = product;
      for (const [i, point] of strengths.slice(0, 3).entries()) {
        rows[0][2 + i] = point.split("|", 1)[0].trim();
      }
    }
    if (index === 2) {
      rows[0][0] = "제품 특장점";
      strengths.slice(0, 3).forEach((point, i) => {
        const separator = point.indexOf("|");
        if (separator < 0) {
          rows[[...point].length > 10 ? 1 : 0][2 + i] = point;
        } else {
          rows[0][2 + i] = point.slice(0, separator).trim();
          rows[1][2 + i] = point.slice(separator + 1).trim();
        }
      });
    }
    if (index === 5) reviews.slice(0, count).forEach((review, i) => { rows[i][2] = review; });
    return { name, headers, rows };
  });
}

export type CopySheet = ReturnType<typeof prepareCopy>[number];
