// Checks every post for the rules in CLAUDE.md. Errors fail the run; warnings are listed for the daily review.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config, loadMarkdownDir, plainText, kstToday } from './lib.mjs';

const posts = loadMarkdownDir('content/posts');
const errors = [];
const warnings = [];
const err = (p, m) => errors.push(`${p.file}: ${m}`);
const warn = (p, m) => warnings.push(`${p.file}: ${m}`);
const today = kstToday();
const daysAgo = (d) => Math.floor((Date.parse(today) - Date.parse(d)) / 86400000);
const slugs = new Set(posts.map((p) => p.slug));
const titles = new Map();

for (const p of posts) {
  for (const k of ['title', 'description', 'date', 'category', 'checked']) if (!p[k]) err(p, `front matter에 ${k}가 없습니다`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)) err(p, '파일 이름은 영문 소문자, 숫자, 하이픈만 씁니다');
  if (p.date && !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) err(p, 'date는 YYYY-MM-DD 형식이어야 합니다');
  if (p.category && !config.categories[p.category]) err(p, `없는 카테고리: ${p.category}`);
  if (p.title && (p.title.length < 12 || p.title.length > 45)) warn(p, `제목 ${p.title.length}자 (권장 12~45자)`);
  if (p.description && (p.description.length < 60 || p.description.length > 160)) warn(p, `설명 ${p.description.length}자 (권장 60~160자)`);
  if (!Array.isArray(p.sources) || p.sources.length === 0) err(p, '공식 출처(sources)가 하나 이상 있어야 합니다');
  else for (const s of p.sources) if (!/\|\s*https?:\/\//.test(s)) err(p, `출처 형식은 "이름 | URL": ${s}`);
  if (Array.isArray(p.sources) && config.officialSources) {
    const allowed = [...(config.officialSources['*'] || []), ...(config.officialSources[p.category] || [])];
    for (const s of p.sources) {
      const host = (s.match(/https?:\/\/([^/\s]+)/) || [])[1]?.toLowerCase();
      if (host && !allowed.some((d) => host === d || host.endsWith(`.${d}`))) warn(p, `공식 출처 목록(site.config.json officialSources)에 없는 출처: ${host} → 공식 출처로 바꾸거나 목록에 추가`);
    }
  }

  const text = plainText(p.body);
  if (text.length < 1500) err(p, `본문이 너무 짧습니다 (${text.length}자, 최소 1500자)`);
  const h2 = (p.body.match(/^## /gm) || []).length;
  if (h2 < 3) warn(p, `소제목(##)이 ${h2}개 (권장 3개 이상)`);
  if (/^# /m.test(p.body)) err(p, '본문에 # 제목을 쓰지 않습니다 (title이 h1이 됩니다)');
  if (/TODO|TBD|\?\?\?|lorem/i.test(p.body)) err(p, '미완성 표시(TODO 등)가 남아 있습니다');

  for (const [, u] of p.body.matchAll(/\]\((\/posts\/([^/)]+)\/?)\)/g)) {
    const target = u.split('/')[2];
    if (!slugs.has(target)) err(p, `없는 글로 가는 링크: ${u}`);
  }

  if (p.title) {
    const key = p.title.replace(/\s+/g, '');
    if (titles.has(key)) err(p, `제목이 ${titles.get(key)}와 같습니다`);
    titles.set(key, p.file);
  }
  if (p.checked && daysAgo(p.checked) > 120) warn(p, `공식 자료 확인 후 ${daysAgo(p.checked)}일 지남 → 다시 확인 필요`);
  if (p.expires && p.expires < today) warn(p, `expires(${p.expires})가 지났습니다 → 내용 갱신 또는 안내 문구 수정 필요`);
}

// Internal links: every post should link out to another post and be linked from one.
if (posts.length > 1) {
  const linksTo = new Map(posts.map((p) => [p.slug, new Set(
    [...p.body.matchAll(/\]\(\/posts\/([^/)]+)\/?\)/g)].map((m) => m[1]).filter((s) => s !== p.slug),
  )]));
  for (const p of posts) {
    if (linksTo.get(p.slug).size === 0) warn(p, '다른 글로 가는 링크가 없습니다 → 관련 글 링크 추가');
    if (![...linksTo.values()].some((set) => set.has(p.slug))) warn(p, '다른 글에서 이 글로 오는 링크가 없습니다 → 관련 글 본문에 링크 추가');
  }
}

if (!fs.existsSync(path.join(ROOT, 'static/og-image.png'))) errors.push('static/og-image.png(대표 이미지)가 없습니다');
if (!fs.existsSync(path.join(ROOT, 'assets/fonts/NanumGothicBold.ttf'))) errors.push('assets/fonts/NanumGothicBold.ttf(글마다 대표 이미지용 글꼴)가 없습니다');

for (const f of ['content/pages/about.md', 'content/pages/privacy.md']) {
  if (!fs.existsSync(path.join(ROOT, f))) errors.push(`${f}가 없습니다`);
}

console.log(`글 ${posts.length}편 점검`);
if (warnings.length) console.log(`\n경고 ${warnings.length}건\n- ${warnings.join('\n- ')}`);
if (errors.length) { console.log(`\n오류 ${errors.length}건\n- ${errors.join('\n- ')}`); process.exit(1); }
console.log('\n오류 없음');
