// Client-side site search: loads /search.json (built by scripts/build.mjs) and lists posts matching every word of ?q=.
(() => {
  const script = document.currentScript;
  const input = document.getElementById('q');
  const status = document.getElementById('search-status');
  const list = document.getElementById('search-results');
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ');
  const fmtDate = (d) => { const [y, m, dd] = d.split('-'); return `${y}년 ${+m}월 ${+dd}일`; };
  let index = null;

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };

  function render(q) {
    list.replaceChildren();
    const words = norm(q).split(' ').filter(Boolean);
    if (!words.length) { status.textContent = '찾고 싶은 말을 입력하세요.'; return; }
    const hits = index
      .map((p) => {
        const title = norm(p.t);
        const all = norm(`${p.t} ${p.d} ${p.c} ${p.b || ''} ${p.h}`).replace(/\s/g, '');
        if (!words.every((w) => all.includes(w))) return null;
        // Title matches rank first, then newer posts.
        return { p, score: words.filter((w) => title.replace(/\s/g, '').includes(w)).length };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score || b.p.date.localeCompare(a.p.date));
    status.textContent = hits.length ? `"${q}" 검색 결과 ${hits.length}건` : `"${q}"에 맞는 글이 없습니다. 다른 말로 찾아보세요.`;
    for (const { p } of hits) {
      const li = el('li', 'card');
      const a = el('a');
      a.href = p.u;
      a.append(el('h2', '', p.t));
      li.append(a, el('p', 'desc', p.d));
      const meta = el('p', 'meta');
      const time = el('time', '', fmtDate(p.date));
      time.dateTime = p.date;
      meta.append(el('span', 'cat', p.c), ' ', time);
      li.append(meta);
      list.append(li);
    }
  }

  const q = new URLSearchParams(location.search).get('q') || '';
  input.value = q;
  status.textContent = '불러오는 중…';
  fetch(script.dataset.index)
    .then((r) => r.json())
    .then((data) => { index = data; render(q); })
    .catch(() => { status.textContent = '검색 목록을 불러오지 못했습니다. 잠시 후 다시 시도하세요.'; });
  input.addEventListener('input', () => {
    if (!index) return;
    render(input.value.trim());
    history.replaceState(null, '', input.value.trim() ? `?q=${encodeURIComponent(input.value.trim())}` : location.pathname);
  });
})();
