const $ = (s) => document.querySelector(s);

const form = $('#ask');
if (form) {
  const input = $('#q'), hints = $('#hints'), msg = $('#ask-msg'), button = form.querySelector('button');
  let apps = null, active = -1;
  const close = () => { hints.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
  const show = () => {
    const q = input.value.trim().toLowerCase();
    if (!apps || q.length < 2) return close();
    const hit = apps.filter(([n]) => n.toLowerCase().includes(q)).sort((a, b) => (b[0].toLowerCase().startsWith(q) - a[0].toLowerCase().startsWith(q)) || a[0].length - b[0].length).slice(0, 6);
    if (!hit.length) return close();
    active = -1;
    hints.replaceChildren(...hit.map(([name, managed], i) => {
      const li = document.createElement('li');
      li.id = `hint-${i}`; li.role = 'option'; li.dataset.name = name;
      const small = document.createElement('small');
      small.textContent = managed ? 'Composio has an app' : 'Needs your own app';
      li.append(name, small);
      return li;
    }));
    hints.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  };
  input.addEventListener('focus', async () => { apps ??= await fetch('/api/directory').then((r) => r.json()).catch(() => []); show(); });
  input.addEventListener('input', show);
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    const items = [...hints.children];
    if (e.key === 'Escape') return close();
    if (hints.hidden || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    if (e.key === 'Enter') { if (active >= 0) input.value = items[active].dataset.name; return; }
    e.preventDefault();
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items.forEach((li, i) => li.setAttribute('aria-selected', i === active));
    input.setAttribute('aria-activedescendant', items[active].id);
  });
  hints.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); input.value = li.dataset.name; close(); form.requestSubmit(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); close();
    button.disabled = true; msg.textContent = 'Looking it up';
    try {
      const r = await fetch('/api/guides', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: input.value }) });
      const j = await r.json();
      if (j.url) { location.href = j.url; return; }
      msg.textContent = j.error;
    } catch { msg.textContent = 'Couldn’t reach the site. Check your connection and try again.'; }
    button.disabled = false;
  });
  addEventListener('pageshow', () => { button.disabled = false; msg.textContent = ''; });
}

const live = $('[data-live]');
if (live) {
  const log = $('#log'), now = $('#now'), VERB = { open: 'Read', search: 'Searched', miss: 'Skipped' };
  let seen = 0, got = 0;
  const source = new EventSource(`/api/live/${live.dataset.live}`);
  source.onopen = () => { got = 0; };
  source.onmessage = (m) => {
    // A reconnect replays everything from the start, so skip what is already on the page.
    if (++got <= seen) return;
    seen = got;
    const e = JSON.parse(m.data);
    if (e.type === 'done') { source.close(); now.textContent = 'Ready. Opening it now'; location.replace(e.url); return; }
    if (e.type === 'error') {
      source.close(); now.textContent = e.text; now.classList.add('bad');
      const a = document.createElement('a'); a.href = '/'; a.textContent = 'Try another search'; now.after(a);
      return;
    }
    if (e.type === 'found') $('#live-title').textContent = e.name;
    if (['stage', 'wait'].includes(e.type)) now.textContent = e.text;
    const li = document.createElement('li');
    li.className = e.type;
    const t = document.createElement('time'); t.textContent = `${Math.floor(e.at / 60000)}:${String(Math.floor(e.at / 1000) % 60).padStart(2, '0')}`;
    const s = document.createElement('span'); s.textContent = `${VERB[e.type] ? `${VERB[e.type]} ` : ''}${e.text.replace(/^https?:\/\/(www\.)?/, '')}`;
    li.append(t, s); log.append(li);
  };
  source.onerror = () => { if (source.readyState === 2) { now.textContent = 'This run has ended. Search for the app again to find its guide.'; } };
}

for (const b of document.querySelectorAll('[data-copy-link],[data-copy]')) b.addEventListener('click', async () => {
  const label = b.textContent;
  try {
    await navigator.clipboard.writeText(b.dataset.copy ? await fetch(b.dataset.copy).then((r) => r.text()) : location.href.split('#')[0]);
    b.textContent = 'Copied';
  } catch { b.textContent = 'Couldn’t copy'; }
  setTimeout(() => { b.textContent = label; }, 1800);
});
