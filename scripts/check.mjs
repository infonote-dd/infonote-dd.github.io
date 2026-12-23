// Checks every post for the rules in CLAUDE.md. Errors fail the run; warnings are listed for the daily review.
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, config, loadPosts, loadHubs, loadTopics, plainText, kstToday, LIFECYCLES, renewDates, reviewDue, daysBetween, forecastReviews,
} from './lib.mjs';

const { posts, merged } = loadPosts();
const hubs = loadHubs(posts);
const topics = loadTopics();
const errors = [];
const warnings = [];
const err = (p, m) => errors.push(`${p.file}: ${m}`);
const warn = (p, m) => warnings.push(`${p.file}: ${m}`);
const today = kstToday();
const slugs = new Set(posts.map((p) => p.slug));
const titles = new Map();
const yearly = new Map();
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
const postLinks = (body) => [...body.matchAll(/\]\(\/posts\/([^/)#]+)\/?(?:#[^)]*)?\)/g)].map((m) => m[1]);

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

  for (const target of postLinks(p.body)) if (!slugs.has(target)) err(p, `없는 글로 가는 링크: /posts/${target}/`);

  if (p.hub) {
    const hub = hubs.find((h) => h.slug === p.hub);
    if (!hub) err(p, `없는 묶음: ${p.hub} (content/hubs/${p.hub}.md를 만들거나 hub를 고칩니다)`);
    else if (hub.category !== p.category) err(p, `묶음 ${hub.name}은 ${hub.category} 카테고리입니다 (이 글은 ${p.category})`);
  }

  if (!LIFECYCLES[p.lifecycle]) err(p, `lifecycle은 ${Object.keys(LIFECYCLES).join(', ')} 중 하나여야 합니다`);
  if (p.lifecycle === 'yearly') {
    const renew = renewDates(p);
    if (!renew.length || !renew.every((d) => isDate(`2028-${d}`))) err(p, 'yearly 글에는 renew(새 기준이 나오는 날, MM-DD)가 있어야 합니다');
    // A new year's version belongs in the same file: same slug or title apart from the year means a rewrite.
    const keys = [p.slug.replace(/-?20\d{2}/g, ''), (p.title || '').replace(/20\d{2}년?/g, '').replace(/\s+/g, '')];
    const same = keys.map((k) => yearly.get(k)).find(Boolean);
    if (same) err(p, `${same}와 연도만 다릅니다 → 새로 쓰지 말고 그 글을 고칩니다`);
    for (const k of keys) yearly.set(k, p.file);
  } else if (p.renew) warn(p, 'renew는 yearly 글에만 씁니다');
  if (p.date >= config.noYearInSlugFrom && /20\d{2}/.test(p.slug)) err(p, '파일 이름에 연도를 넣지 않습니다 (내년에도 같은 주소에서 고쳐 씁니다)');

  if (p.title) {
    const key = p.title.replace(/\s+/g, '');
    if (titles.has(key)) err(p, `제목이 ${titles.get(key)}와 같습니다`);
    titles.set(key, p.file);
  }
  if (p.checked && !isDate(p.checked)) err(p, 'checked는 YYYY-MM-DD 형식이어야 합니다');
  if (p.expires && p.expires < p.checked) warn(p, `expires(${p.expires})가 checked보다 앞섭니다 → 새 날짜로 바꾸거나 지웁니다`);
}

// Retired posts: only the redirect target matters.
for (const p of merged) if (!slugs.has(p.mergedInto)) err(p, `mergedInto가 가리키는 글이 없습니다: ${p.mergedInto}`);

for (const h of hubs) {
  for (const k of ['name', 'title', 'description', 'category']) if (!h[k]) err(h, `front matter에 ${k}가 없습니다`);
  if (h.category && !config.categories[h.category]) err(h, `없는 카테고리: ${h.category}`);
  if (h.description && (h.description.length < 60 || h.description.length > 160)) warn(h, `설명 ${h.description.length}자 (권장 60~160자)`);
  if (h.open && plainText(h.body).length < 200) err(h, `글이 ${h.posts.length}편이라 묶음 페이지가 열립니다 → 안내 본문을 200자 이상 씁니다`);
  if (/\d\s*(원|만|억|%|년|월|일)/.test(plainText(h.body))) err(h, '묶음 안내에는 금액, 비율, 날짜를 쓰지 않습니다 (해마다 바뀌는 숫자는 글에만 둡니다)');
  for (const target of postLinks(h.body)) if (!slugs.has(target)) err(h, `없는 글로 가는 링크: /posts/${target}/`);
  const planned = topics.filter((t) => t.hub === h.slug).length;
  if (h.posts.length + planned < config.hubs.openAt) warn(h, `글 ${h.posts.length}편과 쓸 주제 ${planned}개뿐이라 묶음 페이지가 열리지 못합니다 → topics.md에 주제를 더하거나 묶음을 없앱니다`);
}
for (const t of topics) if (t.hub && !hubs.some((h) => h.slug === t.hub)) errors.push(`content/topics.md: 없는 묶음 ${t.hub}: ${t.text}`);

// Opening a category: official sources first, enough topics to fill it, and one at a time.
const { established, minTopics } = config.categoryPolicy;
const opening = Object.keys(config.categories).filter((c) => !established.includes(c));
if (opening.length > 1) errors.push(`site.config.json: 새 분류는 한 번에 하나만 엽니다 (지금 ${opening.join(', ')})`);
for (const c of opening) {
  const written = posts.filter((p) => p.category === c).length;
  const planned = topics.filter((t) => t.section === c).length;
  if (!config.officialSources?.[c]?.length) errors.push(`site.config.json: 새 분류 ${c}의 공식 출처(officialSources)가 없습니다`);
  if (written + planned < minTopics) errors.push(`content/topics.md: 새 분류 ${c}: 쓴 글과 쓸 주제를 합쳐 ${minTopics}개 이상이어야 합니다 (지금 ${written + planned}개)`);
  if (written >= minTopics) warnings.push(`site.config.json: ${c} 글이 ${written}편입니다 → categoryPolicy.established로 옮기면 다음 분류를 열 수 있습니다`);
}

// Internal links: every post should link out to another post and be linked from one.
if (posts.length > 1) {
  const linksTo = new Map(posts.map((p) => [p.slug, new Set(postLinks(p.body).filter((s) => s !== p.slug))]));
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

console.log(`글 ${posts.length}편, 묶음 ${hubs.length}개(열림 ${hubs.filter((h) => h.open).length}개) 점검`);
const reviewable = posts.filter((p) => isDate(p.checked) && LIFECYCLES[p.lifecycle] && (p.lifecycle !== 'yearly' || renewDates(p).length));
const { checks, maxLag } = forecastReviews(reviewable, today);
if (maxLag > config.review.maxLagDays) {
  warnings.push(`재확인이 앞으로 1년 안에 최대 ${maxLag}일 밀립니다 (하루 ${config.review.perDay}편 기준) → 새 글을 줄이거나 하루 재확인 편수를 늘릴지 운영자에게 묻습니다`);
}
if (warnings.length) console.log(`\n경고 ${warnings.length}건\n- ${warnings.join('\n- ')}`);
if (errors.length) { console.log(`\n오류 ${errors.length}건\n- ${errors.join('\n- ')}`); process.exit(1); }
const due = reviewable.map((p) => ({ p, date: reviewDue(p) })).filter((d) => d.date <= today).sort((a, b) => a.date.localeCompare(b.date));
if (due.length) {
  console.log(`\n다시 확인할 글 ${due.length}편 (오래된 것부터, 하루 ${config.review.perDay}편까지)\n- ${due
    .map(({ p, date }) => `${p.file}: ${date}부터 (${LIFECYCLES[p.lifecycle]}, 마지막 확인 ${p.checked})`).join('\n- ')}`);
}
const count = (l) => posts.filter((p) => p.lifecycle === l).length;
console.log(`\n글 수명: ${Object.entries(LIFECYCLES).map(([k, v]) => `${v} ${count(k)}편`).join(', ')}. 앞으로 1년 재확인 ${checks}번, 가장 밀릴 때 ${maxLag}일`);
console.log('\n오류 없음');
