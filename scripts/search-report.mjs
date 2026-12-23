// Monthly search review: adds up search results per hub and lists posts to retitle or merge.
// Usage: node scripts/search-report.mjs <this-month.csv...> [--prev <last-month.csv...>]
// Input: any CSV with a page address, impressions and clicks column (Search Console "pages" export, or a table copied
// from a screenshot). Keep the files in search-data/: the repository is public, so the numbers are not committed.
import fs from 'node:fs';
import { config, loadPosts, loadHubs, kstToday, daysBetween } from './lib.mjs';

const args = process.argv.slice(2);
const split = args.indexOf('--prev');
const files = split < 0 ? args : args.slice(0, split);
const prevFiles = split < 0 ? [] : args.slice(split + 1);
if (!files.length) { console.error('사용법: node scripts/search-report.mjs <이번 달 CSV...> [--prev <지난달 CSV...>]'); process.exit(1); }

const { posts, merged } = loadPosts();
const hubs = loadHubs(posts);
const rules = config.searchReview;
const today = kstToday();
const mergedInto = new Map(merged.map((p) => [p.slug, p.mergedInto]));

const parseLine = (line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, -1).map((m) => m[1].replace(/^"|"$/g, '').replace(/""/g, '"').trim());
const number = (s) => Number(String(s || '').replace(/[^\d.]/g, '')) || 0;

// Adds impressions and clicks per path. Column order and language differ by source, so columns are found by name.
function read(list) {
  const byPath = new Map();
  for (const file of list) {
    const [head, ...rows] = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim()).map(parseLine);
    const col = (re) => head.findIndex((h) => re.test(h) && !/ctr|률|rate/i.test(h));
    const [page, imp, clk] = [col(/페이지|주소|url|page/i), col(/노출|impression/i), col(/클릭|click/i)];
    if (page < 0 || imp < 0 || clk < 0) { console.error(`${file}: 페이지, 노출, 클릭 열을 찾지 못했습니다 (첫 줄: ${head.join(', ')})`); process.exit(1); }
    for (const r of rows) {
      let path = r[page].replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '');
      const slug = path.match(/^\/posts\/([^/]+)/)?.[1];
      if (slug) path = `/posts/${mergedInto.get(slug) || slug}/`;
      const sum = byPath.get(path) || { imp: 0, clk: 0 };
      byPath.set(path, { imp: sum.imp + number(r[imp]), clk: sum.clk + number(r[clk]) });
    }
  }
  return byPath;
}

const now = read(files);
const prev = prevFiles.length ? read(prevFiles) : null;
const of = (map, p) => map.get(`/posts/${p.slug}/`) || { imp: 0, clk: 0 };
const total = (map, list) => list.reduce((s, p) => ({ imp: s.imp + of(map, p).imp, clk: s.clk + of(map, p).clk }), { imp: 0, clk: 0 });
const ctr = ({ imp, clk }) => (imp ? `${((clk / imp) * 100).toFixed(1)}%` : '-');
const age = (p) => daysBetween(p.date, today);

const all = total(now, posts);
const enough = all.imp >= rules.minTotalImpressions;
const average = all.imp / posts.length;

// Posts outside a hub are grouped by category, so nothing drops out of the table.
const groups = [
  ...hubs.filter((h) => h.posts.length).map((h) => ({ name: h.name, posts: h.posts })),
  ...Object.keys(config.categories).map((c) => ({ name: `${c} (묶음 없음)`, posts: posts.filter((p) => p.category === c && !p.hub) })).filter((g) => g.posts.length),
].map((g) => ({ ...g, now: total(now, g.posts), prev: prev && total(prev, g.posts) }))
  .sort((a, b) => b.now.imp / b.posts.length - a.now.imp / a.posts.length);

const verdict = (g) => {
  if (!enough) return '자료 부족';
  if (g.posts.every((p) => age(p) < rules.newPostDays)) return '지켜봄 (새 글)';
  const perPost = g.now.imp / g.posts.length;
  return perPost >= average && (!g.prev || g.now.imp >= g.prev.imp) ? '늘리기 후보' : '유지';
};

console.log(`# 검색 성과 (${today} 계산)\n\n글 ${posts.length}편, 노출 ${all.imp}, 클릭 ${all.clk}, 클릭률 ${ctr(all)}`);
if (!enough) console.log(`\n노출이 ${rules.minTotalImpressions}번보다 적어 늘릴 묶음과 합칠 글은 고르지 않습니다.`);
console.log(`\n| 묶음 | 글 | 노출 |${prev ? ' 지난달 노출 |' : ''} 글당 노출 | 클릭 | 클릭률 | 판단 |\n|---|---|---|${prev ? '---|' : ''}---|---|---|---|`);
for (const g of groups) {
  console.log(`| ${g.name} | ${g.posts.length} | ${g.now.imp} |${prev ? ` ${g.prev.imp} |` : ''} ${Math.round(g.now.imp / g.posts.length)} | ${g.now.clk} | ${ctr(g.now)} | ${verdict(g)} |`);
}

const list = (title, items) => console.log(`\n## ${title}\n${items.length ? items.map((x) => `- ${x}`).join('\n') : '- 없음'}`);
list('제목·설명을 고칠 글 (많이 보이는데 누르지 않음)', posts
  .filter((p) => of(now, p).imp >= rules.titleMinImpressions && of(now, p).clk / of(now, p).imp < rules.titleMaxCtr)
  .map((p) => `${p.slug}: 노출 ${of(now, p).imp}, 클릭률 ${ctr(of(now, p))}`));
list(`합칠지 볼 글 (게시 ${rules.mergeAfterDays}일이 지났는데 노출 ${rules.mergeMaxImpressions}번 미만)`, !enough ? [] : groups
  .filter((g) => g.posts.length > 1)
  .flatMap((g) => g.posts.filter((p) => age(p) >= rules.mergeAfterDays && of(now, p).imp < rules.mergeMaxImpressions)
    .map((p) => `${p.slug} (${g.name}): 노출 ${of(now, p).imp}`)));

const known = new Set([...posts.map((p) => `/posts/${p.slug}/`)]);
const other = [...now].filter(([path]) => !known.has(path));
list('글이 아닌 페이지', other.map(([path, v]) => `${path}: 노출 ${v.imp}, 클릭 ${v.clk}`));
