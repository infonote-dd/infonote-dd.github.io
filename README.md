# 혜택노트

https://infonote-dd.github.io

정부지원금·세금·금융·부동산·IT·신기술 정보 블로그. Claude가 지휘자로서 Gemini(무료 등급)에 조사·노출 문구 후보를 맡기고, 매일 새 글 2편을 PR로 올려 검사를 통과하면 직접 머지해 GitHub Pages에 게시합니다.

## 명령

```
node scripts/check.mjs   # 글 규칙 점검
node scripts/build.mjs   # dist/ 빌드
node scripts/ai.mjs status   # 외부 AI별 오늘 토큰 사용량
node scripts/search-report.mjs search-data/<파일>.csv   # 월 1회 검색 성과
```

## 구조

- `content/posts/`: 글, `content/pages/`: 고정 페이지, `content/topics.md`: 쓸 주제
- `content/hubs/`: 묶음(연말정산, 휴대폰·통신 등). 글이 3편 모이면 `/topic/<slug>/` 페이지가 열립니다
- `docs/decisions/`: 설계 결정, `docs/monthly-review.md`: 월 1회 성과 점검 방법과 결정 기록
- `static/`: 사이트 맨 위에 그대로 올라가는 파일 (네이버 확인 파일, 대표 이미지)
- `assets/`: 스타일(`style.css`)과 사이트 안 검색(`search.js`). 빌드가 `search.json` 색인과 `/search/` 페이지를 만듭니다
- `assets/fonts/`: 글마다 대표 이미지(`/og/<slug>.png`, 글 제목을 넣은 공유 이미지)를 그리는 나눔고딕 Bold. SIL Open Font License 1.1(`OFL.txt`). 빌드할 때 `scripts/og.mjs`가 패키지 없이 그립니다
- `.claude/settings.json`: 글 파일을 고칠 때마다 점검을 자동 실행하는 훅
- `CLAUDE.md`: 매일 작업 순서, 지휘 구조, 분류·묶음·글 수명 규칙, 글·검색 노출 규칙
- `ai.config.json`: 역할별 담당 AI, 모델, 하루 토큰 한도. `scripts/ai.mjs`가 한도를 지키며 호출하고, 키가 없거나 한도를 넘으면 Claude가 그 역할을 대신합니다
- `site.config.json`의 `officialSources`: 카테고리별 공식 출처 도메인 (벗어나면 점검이 경고)

## 외부 AI 키

클라우드 환경의 네트워크 시크릿으로 저장합니다 (저장소나 채팅에 넣지 않습니다). Gemini: 호스트 `generativelanguage.googleapis.com`, 헤더 `x-goog-api-key`, 접두사 없음. 로컬에서는 `GEMINI_API_KEY` 환경 변수를 씁니다. 키가 없거나 한도를 넘어도 Claude가 대신하므로 작업은 멈추지 않습니다. GPT·Muse Spark는 유료라 꺼 두었습니다(`ai.config.json`).

## 매일 운영

예약 작업이 매일 오전 7시 `CLAUDE.md`의 "매일 하는 일"대로 실행되어 PR을 열고, 검사를 통과하면 직접 머지해 게시합니다. 배포가 끝나면 `scripts/indexnow.mjs`가 바뀐 글 주소를 네이버와 IndexNow 검색엔진에 자동으로 알립니다 (키 파일: `static/<indexnowKey>.txt`). 게시된 글의 사실 검증 표는 머지된 PR에서 볼 수 있습니다.
