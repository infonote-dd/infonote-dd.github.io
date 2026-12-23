// Tells Naver and other IndexNow search engines which pages just changed, so they crawl them sooner.
// Usage: node scripts/indexnow.mjs [--changed changed files...] [--dry-run]
//   --changed: submits the pages for the listed changed posts/pages (plus the home page); none listed = nothing.
//   Without --changed: submits posts whose date or updated is today (KST).
import https from 'node:https';
import path from 'node:path';
import { config, siteUrl, loadMarkdownDir, loadPosts, loadHubs } from './lib.mjs';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const files = args.filter((a) => !a.startsWith('--'));
const key = config.indexnowKey;
if (!key) { console.log('indexnowKey가 없어 건너뜁니다'); process.exit(0); }

const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const slugs = new Set(loadMarkdownDir('content/posts').map((p) => p.slug));
const pageSlugs = new Set(loadMarkdownDir('content/pages').map((p) => p.slug));
const urls = new Set();
// A hub page changes with its own text and with any post in it.
const openHubs = loadHubs(loadPosts().posts).filter((h) => h.open);
const addHubOf = (slug) => { for (const h of openHubs) if (h.posts.some((p) => p.slug === slug)) urls.add(`${siteUrl}${h.path}`); };

if (args.includes('--changed')) {
  for (const f of files) {
    const m = f.replace(/\\/g, '/').match(/^content\/(posts|pages|hubs)\/([^/]+)\.md$/);
    if (!m) continue;
    const slug = m[2];
    if (m[1] === 'posts' && slugs.has(slug)) { urls.add(`${siteUrl}/posts/${slug}/`); addHubOf(slug); }
    if (m[1] === 'hubs') for (const h of openHubs) if (h.slug === slug) urls.add(`${siteUrl}${h.path}`);
    if (m[1] === 'pages' && pageSlugs.has(slug)) urls.add(`${siteUrl}/${slug}/`);
  }
} else {
  for (const p of loadMarkdownDir('content/posts')) {
    if (p.date === today || p.updated === today) { urls.add(`${siteUrl}/posts/${p.slug}/`); addHubOf(p.slug); }
  }
}
if (urls.size === 0) { console.log('알릴 새 주소가 없습니다'); process.exit(0); }
urls.add(`${siteUrl}/`);

const host = new URL(siteUrl).host;
const body = JSON.stringify({ host, key, keyLocation: `${siteUrl}/${key}.txt`, urlList: [...urls] });
console.log(`알릴 주소 ${urls.size}개:\n- ${[...urls].join('\n- ')}`);
if (dryRun) process.exit(0);

const post = (endpoint) => new Promise((resolve) => {
  const req = https.request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) },
    timeout: 20000,
  }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => resolve(`${res.statusCode} ${text.slice(0, 200)}`.trim()));
  });
  req.on('error', (e) => resolve(`오류 ${e.message}`));
  req.on('timeout', () => req.destroy(new Error('시간 초과')));
  req.end(body);
});

// 200/202 means accepted. A failure here must not fail the deploy, so the script always exits 0.
for (const endpoint of ['https://searchadvisor.naver.com/indexnow', 'https://api.indexnow.org/indexnow']) {
  console.log(`${path.basename(new URL(endpoint).host)}: ${await post(endpoint)}`);
}
