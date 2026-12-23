// Shared helpers: config, front matter parsing, a small Markdown renderer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
export const siteUrl = config.url.replace(/\/$/, '');
export const basePath = new URL(siteUrl).pathname.replace(/\/$/, '');

export const esc = (s) => String(s ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Front matter: `key: value` lines and `key:` followed by `  - item` lists.
export function parseFrontMatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: src };
  const data = {};
  let listKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && listKey) { data[listKey].push(unquote(item[1])); continue; }
    const kv = line.match(/^([A-Za-z_]\w*):\s*(.*)$/);
    if (!kv) continue;
    const [, k, v] = kv;
    if (v === '') { data[k] = []; listKey = k; }
    else if (/^\[.*\]$/.test(v)) { data[k] = v.slice(1, -1).split(',').map((x) => unquote(x.trim())).filter(Boolean); listKey = null; }
    else { data[k] = unquote(v); listKey = null; }
  }
  return { data, body: m[2] };
}
const unquote = (s) => s.replace(/^["'](.*)["']$/, '$1');

export function loadMarkdownDir(dir) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return [];
  return fs.readdirSync(full).filter((f) => f.endsWith('.md')).map((f) => {
    const { data, body } = parseFrontMatter(fs.readFileSync(path.join(full, f), 'utf8'));
    return { file: path.join(dir, f), slug: f.replace(/\.md$/, ''), ...data, body };
  });
}

// Links written as /posts/foo/ inside content get the site's base path.
const href = (u) => (u.startsWith('/') && !u.startsWith('//') ? basePath + u : u);

function inline(s) {
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(c) - 1}\u0000`);
  s = esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => {
      const ext = /^https?:/.test(u);
      return `<a href="${esc(href(u.replace(/&amp;/g, '&')))}"${ext ? ' rel="noopener" target="_blank"' : ''}>${t}</a>`;
    });
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[i])}</code>`);
}

// A cell that is nothing but a link to one of our posts.
const POST_LINK = /^\[([^\]]+)\]\((\/posts\/[^)\s]+)\)$/;

// Tables are mostly read on phones, so two shapes get their own markup:
// - "situation | [post](/posts/...)" in every row becomes a list of large links;
// - three or more columns of long text get the class `stack`, which CSS turns into one block per row on narrow screens.
function renderTable(head, rows) {
  if (head.length === 2 && rows.length && rows.every((r) => r.length === 2 && POST_LINK.test(r[1]))) {
    return `<ul class="guide">${rows.map(([when, post]) => {
      const [, text, url] = post.match(POST_LINK);
      return `<li><a href="${esc(href(url))}"><span class="when">${inline(when)}</span><span class="to">${inline(text)}</span></a></li>`;
    }).join('')}</ul>`;
  }
  const stack = head.length >= 3 && rows.some((r) => plainText(r.join('')).length > STACK_OVER);
  const role = (name) => (stack ? ` role="${name}"` : ''); // display: block drops the built-in table roles
  const label = (i) => (stack && i ? ` data-label="${esc(plainText(head[i] || ''))}"` : '');
  return `<div class="table${stack ? ' stack' : ''}"><table${role('table')}><thead${role('rowgroup')}><tr${role('row')}>${
    head.map((c) => `<th${role('columnheader')}>${inline(c)}</th>`).join('')}</tr></thead><tbody${role('rowgroup')}>${
    rows.map((r) => `<tr${role('row')}>${r.map((c, i) => `<td${role('cell')}${label(i)}>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
const STACK_OVER = 36; // characters in one row that still fit side by side on a 360px screen

export const headingId = (text, n) => `s${n}`;

// Renders the Markdown subset the posts use. Returns html plus the h2 list for a table of contents.
export function renderMarkdown(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  const toc = [];
  let i = 0;
  let h = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = line.match(/^(#{2,4})\s+(.*)$/))) {
      const level = m[1].length;
      const id = headingId(m[2], ++h);
      if (level === 2) toc.push({ id, text: m[2] });
      out.push(`<h${level} id="${id}">${inline(m[2])}</h${level}>`);
      i++; continue;
    }
    if (/^---+$/.test(line.trim())) { out.push('<hr>'); i++; continue; }
    if (line.startsWith('>')) {
      const buf = [];
      while (i < lines.length && lines[i].startsWith('>')) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push(`<blockquote>${buf.map((b) => `<p>${inline(b)}</p>`).join('')}</blockquote>`);
      continue;
    }
    if (/^\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(rows[0]);
      const body = rows.slice(/^\|[\s:|-]+\|$/.test(rows[1] || '') ? 2 : 1);
      out.push(renderTable(head, body.map(cells)));
      continue;
    }
    if (/^(\s*)([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</${tag}>`);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{2,4}\s|>|\||\s*([-*]|\d+\.)\s|---+$)/.test(lines[i])) buf.push(lines[i++].trim());
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return { html: out.join('\n'), toc };
}

export const plainText = (md) => md
  .replace(/^#+\s+/gm, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`>|]/g, '').replace(/\s+/g, ' ').trim();

// Today's date in Korea (KST, UTC+9) as YYYY-MM-DD.
export const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

// Questions and answers under the "## 자주 묻는 질문" heading: each `### question` and the text up to the next heading.
export function extractFaq(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const start = lines.findIndex((l) => /^##\s+자주\s*묻는\s*질문/.test(l));
  if (start < 0) return [];
  const faq = [];
  let cur = null;
  for (const line of lines.slice(start + 1)) {
    if (/^##\s/.test(line)) break;
    const q = line.match(/^###\s+(.*)$/);
    if (q) { cur = { q: plainText(q[1]), a: [] }; faq.push(cur); continue; }
    if (cur) cur.a.push(line);
  }
  return faq.map(({ q, a }) => ({ q, a: plainText(a.join('\n')) })).filter((f) => f.q && f.a);
}

// Posts in content/posts. A file with `mergedInto: <slug>` is a retired post: only its address lives on, as a redirect.
export function loadPosts() {
  const all = loadMarkdownDir('content/posts');
  return { posts: all.filter((p) => !p.mergedInto), merged: all.filter((p) => p.mergedInto) };
}

// Hubs (content/hubs/<slug>.md) group posts below a category. A hub page opens once it has config.hubs.openAt posts,
// so readers and search engines never see a near-empty page.
export function loadHubs(posts) {
  return loadMarkdownDir('content/hubs').map((h) => {
    const list = posts.filter((p) => p.hub === h.slug).sort((a, b) => lastChanged(b).localeCompare(lastChanged(a)));
    return { ...h, posts: list, open: list.length >= config.hubs.openAt, path: `/topic/${h.slug}/` };
  });
}
export const lastChanged = (p) => `${p.updated || p.date}${p.slug}`;

// How often a post's facts change. Values of the `lifecycle` front matter key.
export const LIFECYCLES = { yearly: '해마다 바뀜', often: '수시로 바뀜', stable: '거의 안 바뀜' };

export const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
export const renewDates = (p) => [].concat(p.renew || []);

// The date a post has to be checked against official sources again, counted from its last check.
// yearly: the next `renew` day (MM-DD), when the new year's rules are out. Passing `expires` alone does not make it
// due: the page already shows a notice, and there is nothing to update before the new rules exist.
// often / stable: a fixed number of days, or the day after `expires` if that comes first.
export function reviewDue(p, checked = p.checked) {
  if (p.lifecycle === 'yearly') {
    const year = +checked.slice(0, 4);
    return [year, year + 1].flatMap((y) => renewDates(p).map((md) => `${y}-${md}`)).filter((d) => d > checked).sort()[0];
  }
  const due = addDays(checked, config.review.days[p.lifecycle]);
  const expiry = p.expires && p.expires >= checked ? addDays(p.expires, 1) : due;
  return expiry < due ? expiry : due;
}

// Plays the daily routine forward for a year (perDay checks a day, oldest due first) and reports how far it falls behind.
export function forecastReviews(posts, today, days = 365) {
  const queue = posts.map((p) => ({ p, due: reviewDue(p) }));
  let checks = 0;
  let maxLag = 0;
  for (let i = 0; i < days; i++) {
    const day = addDays(today, i);
    const waiting = queue.filter((q) => q.due <= day).sort((a, b) => a.due.localeCompare(b.due));
    if (waiting.length) maxLag = Math.max(maxLag, daysBetween(waiting[0].due, day));
    for (const q of waiting.slice(0, config.review.perDay)) { q.due = reviewDue({ ...q.p, expires: undefined }, day); checks++; }
  }
  return { checks, maxLag };
}

// content/topics.md: the topics listed under each `## <category>` heading, with their [묶음: <slug>] tag.
export function loadTopics() {
  const file = path.join(ROOT, 'content/topics.md');
  const topics = [];
  let section = '';
  for (const line of (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').split(/\r?\n/)) {
    const h = line.match(/^##\s+(.*)$/);
    if (h) { section = h[1].trim(); continue; }
    if (section && /^- /.test(line)) topics.push({ section, text: line.slice(2), hub: (line.match(/\[묶음:\s*([^\]]+)\]/) || [])[1]?.trim() });
  }
  return topics;
}
