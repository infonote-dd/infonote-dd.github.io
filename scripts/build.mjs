// Builds the static site into dist/: pages, category lists, search index, sitemap, RSS, robots.txt.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config, siteUrl, basePath, esc, loadMarkdownDir, renderMarkdown, plainText, kstToday, extractFaq } from './lib.mjs';
import { renderOgImage } from './og.mjs';

const DIST = path.join(ROOT, 'dist');
fs.rmSync(DIST, { recursive: true, force: true });

// Korean date: posts dated today go live and expiry notices appear on time (the deploy workflow rebuilds daily at 00:05 KST).
const today = kstToday();
const posts = loadMarkdownDir('content/posts')
  .filter((p) => p.date <= today)
  .sort((a, b) => (b.date + b.slug).localeCompare(a.date + a.slug));
const pages = loadMarkdownDir('content/pages');
const catSlug = (c) => config.categories[c] || 'etc';
const link = (p) => `${basePath}${p}`;
const abs = (p) => `${siteUrl}${p}`;

function write(rel, content) {
  const file = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const fmtDate = (d) => { const [y, m, dd] = d.split('-'); return `${y}년 ${+m}월 ${+dd}일`; };

function layout({ title, description, urlPath, body, type = 'website', jsonLd = [], noindex = false, image = '/og-image.png', category = '' }) {
  const fullTitle = urlPath === '/' ? `${config.name} - ${config.tagline}` : `${title} | ${config.name}`;
  const v = config.verification || {};
  return `<!DOCTYPE html>
<html lang="${config.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${abs(urlPath)}">
${noindex ? '<meta name="robots" content="noindex">' : ''}
${v.google ? `<meta name="google-site-verification" content="${esc(v.google)}">` : ''}
${v.naver ? `<meta name="naver-site-verification" content="${esc(v.naver)}">` : ''}
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="${esc(config.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${abs(urlPath)}">
<meta property="og:locale" content="ko_KR">
<meta property="og:image" content="${abs(image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="alternate" type="application/rss+xml" title="${esc(config.name)}" href="${link('/rss.xml')}">
<link rel="stylesheet" href="${link('/style.css')}">
${config.adsenseClient ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${esc(config.adsenseClient)}" crossorigin="anonymous"></script>` : ''}
${jsonLd.map((j) => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join('\n')}
</head>
<body>
<header class="site-header"><div class="wrap">
<a class="logo" href="${link('/')}">${esc(config.name)}</a>
<nav>${Object.entries(config.categories).map(([n, s]) => `<a href="${link(`/category/${s}/`)}"${n === category || urlPath === `/category/${s}/` ? ' aria-current="page"' : ''}>${esc(n)}</a>`).join('')}</nav>
<form class="site-search" action="${link('/search/')}" method="get" role="search"><input type="search" name="q" placeholder="글 검색" aria-label="글 검색"></form>
</div></header>
<main class="wrap">
${body}
</main>
<footer class="site-footer"><div class="wrap">
<p>${esc(config.name)} · 모든 글은 공식 자료를 근거로 작성하며, 신청 전에는 반드시 해당 기관 공지를 확인하세요.</p>
<p><a href="${link('/about/')}">소개</a> · <a href="${link('/privacy/')}">개인정보처리방침</a> · <a href="${link('/rss.xml')}">RSS</a></p>
</div></footer>
</body>
</html>
`;
}

const card = (p) => `<li class="card">
<a href="${link(`/posts/${p.slug}/`)}"><h2>${esc(p.title)}</h2></a>
<p>${esc(p.description)}</p>
<p class="meta"><span class="cat">${esc(p.category)}</span> <time datetime="${p.date}">${fmtDate(p.date)}</time></p>
</li>`;

const breadcrumb = (items) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(p) })),
});

// Posts
for (const p of posts) {
  const { html, toc } = renderMarkdown(p.body);
  const urlPath = `/posts/${p.slug}/`;
  const modified = p.updated || p.date;
  const expired = p.expires && p.expires < today;
  const faq = extractFaq(p.body);
  const related = posts.filter((q) => q.slug !== p.slug && q.category === p.category).slice(0, 4);
  const sources = (p.sources || []).map((s) => {
    const [name, url] = s.split('|').map((x) => x.trim());
    return url ? `<li><a href="${esc(url)}" rel="noopener" target="_blank">${esc(name)}</a></li>` : `<li>${esc(name)}</li>`;
  }).join('');
  const body = `<article class="post">
<p class="crumbs"><a href="${link('/')}">홈</a> › <a href="${link(`/category/${catSlug(p.category)}/`)}">${esc(p.category)}</a></p>
<h1>${esc(p.title)}</h1>
<p class="meta"><time datetime="${p.date}">${fmtDate(p.date)}</time>${p.updated ? ` · 수정 ${fmtDate(p.updated)}` : ''}${p.checked ? ` · 공식 자료 확인 ${fmtDate(p.checked)}` : ''}</p>
<p class="lead">${esc(p.description)}</p>
${expired ? `<p class="expired"><strong>안내</strong> 이 글은 ${fmtDate(p.expires)}까지의 정보를 기준으로 작성했습니다. 신청 기간이 끝났거나 내용이 바뀌었을 수 있으니${sources ? ' <a href="#sources">아래 공식 자료</a>에서' : ' 해당 기관 공지에서'} 최신 내용을 꼭 확인하세요.</p>` : ''}
${toc.length > 2 ? `<nav class="toc"><strong>목차</strong><ol>${toc.map((t) => `<li><a href="#${t.id}">${esc(t.text.replace(/\*\*/g, ''))}</a></li>`).join('')}</ol></nav>` : ''}
${html}
${sources ? `<section class="sources" id="sources"><h2>참고한 공식 자료</h2><ul>${sources}</ul></section>` : ''}
<p class="notice">이 글은 작성일 기준 공개된 자료를 정리한 것입니다. 제도는 바뀔 수 있으니 신청 전 해당 기관의 최신 공지를 꼭 확인하세요.</p>
<p class="origin">이 글의 원본: ${esc(config.name)} 「${esc(p.title)}」 <a href="${abs(urlPath)}">${abs(urlPath)}</a></p>
</article>
${related.length ? `<section class="related"><h2>함께 보면 좋은 글</h2><ul class="cards">${related.map(card).join('')}</ul></section>` : ''}`;
  const image = `/og/${p.slug}.png`;
  write(image.slice(1), renderOgImage({ title: p.title, category: p.category, siteName: config.name, siteHost: new URL(siteUrl).host }));
  write(`posts/${p.slug}/index.html`, layout({
    title: p.title, description: p.description, urlPath, body, type: 'article', image, category: p.category,
    jsonLd: [{
      '@context': 'https://schema.org', '@type': 'Article', headline: p.title, description: p.description,
      datePublished: p.date, dateModified: modified, inLanguage: 'ko-KR', mainEntityOfPage: abs(urlPath), image: abs(image),
      author: { '@type': 'Organization', name: config.author }, publisher: { '@type': 'Organization', name: config.name },
      wordCount: plainText(p.body).length,
    }, breadcrumb([['홈', '/'], [p.category, `/category/${catSlug(p.category)}/`], [p.title, urlPath]]),
    ...(faq.length ? [{
      '@context': 'https://schema.org', '@type': 'FAQPage',
      mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
    }] : [])],
  }));
}

// Home
write('index.html', layout({
  title: config.name, description: config.tagline, urlPath: '/',
  body: `<section class="hero"><h1>${esc(config.name)}</h1><p>${esc(config.tagline)}</p></section>
<ul class="cards">${posts.map(card).join('')}</ul>`,
  jsonLd: [{ '@context': 'https://schema.org', '@type': 'WebSite', name: config.name, url: abs('/'), inLanguage: 'ko-KR' }],
}));

// Categories
for (const [name, slug] of Object.entries(config.categories)) {
  const list = posts.filter((p) => p.category === name);
  const urlPath = `/category/${slug}/`;
  write(`category/${slug}/index.html`, layout({
    title: `${name} 글 모음`, description: `${name} 관련 글 ${list.length}편을 최신순으로 모았습니다.`, urlPath,
    noindex: list.length === 0,
    body: `<h1>${esc(name)}</h1><ul class="cards">${list.map(card).join('') || '<li>아직 글이 없습니다.</li>'}</ul>`,
    jsonLd: [breadcrumb([['홈', '/'], [name, urlPath]])],
  }));
}

// Static pages (about, privacy, ...)
for (const p of pages) {
  write(`${p.slug}/index.html`, layout({
    title: p.title, description: p.description, urlPath: `/${p.slug}/`,
    body: `<article class="post"><h1>${esc(p.title)}</h1>${renderMarkdown(p.body).html}</article>`,
  }));
}

// Site search: a small index (title, description, category, headings) read by /search.js in the browser.
write('search.json', JSON.stringify(posts.map((p) => ({
  t: p.title, d: p.description, c: p.category, date: p.date, u: link(`/posts/${p.slug}/`),
  h: [...p.body.matchAll(/^#{2,3}\s+(.*)$/gm)].map((m) => plainText(m[1])).join(' '),
}))));
write('search/index.html', layout({
  title: '글 검색', description: `${config.name}의 글을 검색합니다.`, urlPath: '/search/', noindex: true,
  body: `<h1>글 검색</h1>
<form class="search-page" action="${link('/search/')}" method="get" role="search"><input id="q" type="search" name="q" placeholder="예: 근로장려금, 연말정산" aria-label="검색어"><button type="submit">검색</button></form>
<p id="search-status" class="meta" aria-live="polite"></p>
<ul id="search-results" class="cards"></ul>
<noscript><p>검색은 자바스크립트가 켜져 있어야 동작합니다. <a href="${link('/')}">전체 글 보기</a></p></noscript>
<script src="${link('/search.js')}" data-index="${link('/search.json')}" defer></script>`,
}));

write('404.html', layout({
  title: '페이지를 찾을 수 없습니다', description: '요청한 페이지가 없습니다.', urlPath: '/404.html', noindex: true,
  body: `<h1>페이지를 찾을 수 없습니다</h1><p><a href="${link('/')}">홈으로 가기</a></p>`,
}));

// Sitemap, RSS, robots
const urls = [
  ['/', posts[0]?.date || today],
  ...posts.map((p) => [`/posts/${p.slug}/`, p.updated || p.date]),
  ...Object.entries(config.categories)
    .filter(([n]) => posts.some((p) => p.category === n))
    .map(([n, s]) => [`/category/${s}/`, posts.find((p) => p.category === n).date]),
  ...pages.map((p) => [`/${p.slug}/`, p.updated || p.date || today]),
];
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, d]) => `<url><loc>${abs(u)}</loc><lastmod>${d}</lastmod></url>`).join('\n')}
</urlset>
`);
write('rss.xml', `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${esc(config.name)}</title><link>${abs('/')}</link><description>${esc(config.tagline)}</description><language>ko</language>
${posts.slice(0, 30).map((p) => `<item><title>${esc(p.title)}</title><link>${abs(`/posts/${p.slug}/`)}</link><guid>${abs(`/posts/${p.slug}/`)}</guid><pubDate>${new Date(`${p.date}T09:00:00+09:00`).toUTCString()}</pubDate><description>${esc(p.description)}</description></item>`).join('\n')}
</channel></rss>
`);
write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${abs('/sitemap.xml')}\n`);
fs.copyFileSync(path.join(ROOT, 'assets/style.css'), path.join(DIST, 'style.css'));
fs.copyFileSync(path.join(ROOT, 'assets/search.js'), path.join(DIST, 'search.js'));
// static/ holds files served as-is at the site root (search engine verification files, ads.txt, ...).
if (fs.existsSync(path.join(ROOT, 'static'))) fs.cpSync(path.join(ROOT, 'static'), DIST, { recursive: true });
if (config.adsenseClient) write('ads.txt', `google.com, ${config.adsenseClient.replace('ca-', '')}, DIRECT, f08c47fec0942fa0\n`);

console.log(`Built ${posts.length} posts, ${pages.length} pages into dist/`);
