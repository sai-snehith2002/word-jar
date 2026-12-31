/* Word Jar: the screens. All rules live in core.js. */
(function () {
  'use strict';
  const C = window.Core;
  const Phone = window.Phone;   // null in a browser, see phone.js
  const KEY = 'word-jar';
  const OLD_KEY = 'thrice';   // the app's first name; words saved then still count
  const page = document.getElementById('page');
  const toastBox = document.getElementById('toast');

  /* ---------- saving ---------- */
  let state = load();
  function load() {
    let raw = null;
    try {
      raw = localStorage.getItem(KEY);
      if (!raw) {
        raw = localStorage.getItem(OLD_KEY);
        if (raw) localStorage.setItem(KEY, raw);
      }
    } catch (e) { if (!raw) return C.newState(); }
    if (!raw) return C.newState();
    try { return C.normalise(JSON.parse(raw)); } catch (e) {
      // Never overwrite something we could not read: set it aside first.
      try { localStorage.setItem(KEY + '-unreadable', raw); } catch (e2) { /* full */ }
      return C.newState();
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); planReminders(); return true; } catch (e) {
      toast('This browser would not save that. Download a backup from Settings.'); return false;
    }
  }
  // Notifications name real words, so they are planned again after every change.
  let planTimer;
  function planReminders() {
    if (!Phone) return;
    clearTimeout(planTimer);
    planTimer = setTimeout(() => {
      Phone.plan(state.settings.remindOn ? C.reminders(state, new Date(), Phone.SLOTS) : [])
        .catch(e => console.warn('reminders', e));
    }, 400);
  }
  // A time that has just passed means tomorrow, so say which day it will be.
  function sayNextReminder() {
    const next = Phone && state.settings.remindOn && C.reminders(state, new Date(), 2)[0];
    if (next) toast(`Next reminder: ${niceDay(C.dayKey(next.at)).toLowerCase()} at ${next.at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}.`);
  }
  // Another tab changed the words: pick up its version, but not mid-sentence.
  window.addEventListener('storage', e => {
    if (e.key !== KEY) return;
    state = load();
    if (!document.activeElement || !document.activeElement.matches('input, textarea')) render();
  });

  /* ---------- small helpers ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one) => `${n} ${n === 1 ? one : one + 's'}`;
  const word = id => state.words.find(w => w.id === id);
  const go = hash => { if (location.hash === hash) render(); else location.hash = hash; };
  const buzz = pattern => { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* not allowed */ } };
  const webSearch = w => `https://www.google.com/search?q=${encodeURIComponent(w.term + ' meaning')}`;
  function niceDay(key) {
    const now = new Date();
    if (key === C.dayKey(now)) return 'Today';
    if (key === C.dayKey(C.addDays(now, -1))) return 'Yesterday';
    if (key === C.dayKey(C.addDays(now, 1))) return 'Tomorrow';
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: y === now.getFullYear() ? undefined : 'numeric' });
  }
  const ICONS = {
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    two: '<circle cx="9" cy="12" r="5.6"/><circle cx="15" cy="12" r="5.6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    prev: '<path d="M19 12H5M11 6l-6 6 6 6"/>'
  };
  const icon = n => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

  let toastTimer, toastDo = null, toastAt = 0;
  function toast(text, label, fn) {
    toastBox.innerHTML = `<span>${esc(text)}</span>` + (label ? `<button type="button">${esc(label)}</button>` : '');
    toastDo = fn || null;
    toastAt = Date.now();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, 7000);
  }
  // Moving on clears a message, unless that same tap is what showed it.
  const staleToast = () => { if (Date.now() - toastAt > 400) hideToast(); };
  function hideToast() { toastBox.innerHTML = ''; toastDo = null; }
  toastBox.addEventListener('click', e => {
    if (!e.target.closest('button')) return;
    const fn = toastDo;
    hideToast();
    if (fn) fn();
  });
  // One tap does things, so one tap must undo them.
  function undoTo(before, index) {
    return () => {
      const at = state.words.findIndex(w => w.id === before.id);
      if (at >= 0) state.words[at] = before; else state.words.splice(index || 0, 0, before);
      save(); render();
    };
  }
  const copy = w => JSON.parse(JSON.stringify(w));

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  /* ---------- finding meanings ---------- */
  const looks = {};   // by word id, so swiping back does not ask again
  async function get(url, wait) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), wait || 8000);
    try {
      const r = await fetch(url, { signal: ctl.signal });
      if (r.status === 404) return null;   // reached it, no such word
      if (!r.ok) throw new Error(r.status);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  async function lookUp(w) {
    if (looks[w.id]) return;
    const look = looks[w.id] = { loading: true, failed: false, list: [], at: 0 };
    const WIKI = 'https://en.wikipedia.org/w/api.php?action=query&prop=extracts%7Cpageprops&ppprop=disambiguation&exintro=1&explaintext=1&exsentences=2&exlimit=8&format=json&origin=*';
    const tries = C.spellings(w.term);
    let trouble = false;
    const quiet = p => p.catch(() => { trouble = true; return null; });

    const wiktionary = (async () => {
      const found = [];
      for (const t of tries) {
        const page = await quiet(get(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(t.replace(/ /g, '_'))}`));
        found.push(...C.readWiktionary(page));
        if (found.length >= C.ENOUGH) break;
      }
      return found;
    })();
    // Also carries the pronunciation. It can be slow, so the card never waits for it.
    const older = get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w.term)}`).then(C.readDictionary);
    older.then(d => {
      look.phonetic = d.phonetic;
      const now = word(w.id);
      if (now && now.learned && !now.phonetic && d.phonetic) { now.phonetic = C.clean(d.phonetic); save(); }
    }).catch(() => {});

    const [words, titles] = await Promise.all([wiktionary,
      quiet(get(`${WIKI}&redirects=1&titles=${tries.map(encodeURIComponent).join('%7C')}`))]);
    look.list = C.rankMeanings(words, C.readWikipedia(titles));
    // Too few: ask the other places too. If they have no more, one or two is fine.
    if (look.list.length < C.ENOUGH) {
      const [d, found] = await Promise.all([words.length ? null : quiet(older),
        quiet(get(`${WIKI}&generator=search&gsrlimit=8&gsrsearch=${encodeURIComponent(w.term)}`))]);
      look.list = C.rankMeanings(words.concat(d ? d.meanings : []), C.readWikipedia(titles).concat(C.readWikipedia(found, w.term)));
    }
    look.loading = false;
    look.failed = !look.list.length && trouble;
    // Redraw only if that word is on screen and nobody is typing over it.
    const box = page.querySelector(`.card[data-id="${w.id}"][data-mode="meet"]`);
    if (box && !box.querySelector('textarea')) redrawCard(w.id);
  }

  /* ---------- the card ---------- */
  let typing = '';     // word id whose meaning is being typed by hand
  let sealing = '';    // word id whose third sentence is being written
  let editing = '';    // word id whose meaning is being changed
  let pour = [];       // { id, from }: colour to pour in on the next draw

  function mode(w) {
    if (!w.learned || editing === w.id) return 'meet';
    if (C.isFading(w)) return 'fade';
    if (C.status(w) === 'owned') return 'full';
    if (C.usedOn(w, C.dayKey(new Date()))) return 'rest';
    return sealing === w.id && C.needsSentence(w) ? 'seal' : 'use';
  }
  const level = w => !w.learned ? 0 : Math.min(100, Math.round(w.uses.length / w.target * 100));
  const fill = lvl => `<div class="fill ${lvl ? '' : 'none'}" style="--lvl:${lvl}" aria-hidden="true"><svg viewBox="0 0 800 16" preserveAspectRatio="none"><path d="M0 8Q50 0 100 8T200 8T300 8T400 8T500 8T600 8T700 8T800 8V16H0Z"/></svg></div>`;
  const btn = (act, w, label, cls) => `<button type="button" class="btn ${cls || ''}" data-do="${act}" data-id="${w.id}">${label}</button>`;
  const link = (act, w, label) => `<button type="button" class="link" data-do="${act}" data-id="${w.id}">${label}</button>`;

  function meetBody(w) {
    const look = looks[w.id] || { loading: true, list: [] };
    if (typing === w.id) {
      return `<form data-form="meaning" data-id="${w.id}"><label class="field"><span>What does it mean?</span>
        <textarea name="meaning" maxlength="300" rows="3">${esc(w.meaning)}</textarea></label><p class="err" role="alert"></p>
        <div class="acts"><button class="btn">Save meaning</button>${btn('type-off', w, 'Back', 'quiet')}</div></form>`;
    }
    const noted = w.heard ? `<p class="small">You noted: ${esc(w.heard)}</p>` : '';
    const web = `<a class="link" href="${esc(webSearch(w))}" target="_blank" rel="noopener">Search the web</a>`;
    const cancel = editing === w.id ? link('edit-off', w, 'Keep what I have') : '';
    if (look.loading) return `<p class="gist">Looking it up…</p>${noted}<div class="acts end"><div class="links">${link('type', w, 'Type my own')}${cancel}</div></div>`;
    if (!look.list.length) {
      return `<p class="gist">${look.failed ? 'Couldn’t reach the dictionary. The word is saved, so come back to it any time.' : 'No meaning found for this one.'}</p>${noted}
        <div class="acts end">${look.failed ? btn('retry', w, 'Try again') : `<a class="btn" href="${esc(webSearch(w))}" target="_blank" rel="noopener">Search the web</a>`}
        ${btn('type', w, 'Type my own', 'quiet')}<div class="links">${!w.learned && !look.failed ? link('respell', w, 'Fix the spelling') : ''}${cancel}</div></div>`;
    }
    const m = look.list[look.at];
    return `<div aria-live="polite"><p class="gist">${esc(m.text)}</p><p class="small">${esc(m.kind)}${m.kind ? ', ' : ''}${esc(m.source)}</p></div>${noted}
      <div class="acts end">${btn('pick', w, 'That’s the one')}
      ${look.list.length > 1 ? btn('next-meaning', w, `Next meaning <span class="of">${look.at + 1} of ${look.list.length}</span>`, 'quiet') : ''}
      <div class="links">${link('type', w, 'Type my own')}${web}${cancel}</div></div>`;
  }
  const lastSaid = w => (w.uses.filter(u => u.sentence).pop() || {}).sentence || '';
  const quote = w => lastSaid(w) ? `<p class="mine">“${esc(lastSaid(w))}”</p>` : '';
  let guess = { id: '', list: [] };   // the choices on screen, so a tap is judged by what was shown
  function cardBody(w, m, onToday) {
    const gist = `<p class="gist">${esc(C.gist(w))}</p>`;
    if (m === 'meet') return meetBody(w);
    if (m === 'fade') {
      const list = C.quiz(state, w);
      if (list) {
        guess = { id: w.id, list };
        return `<p class="gist">This one is fading. What does it mean?</p><div class="acts end">
          ${list.map((o, i) => `<button type="button" class="choice" data-do="guess" data-id="${w.id}" data-i="${i}">${esc(o.text)}</button>`).join('')}
          <div class="links">${link('forgot', w, 'I don’t remember')}</div></div>`;
      }
    }
    if (m === 'fade') return `<p class="gist">This one is fading. Do you still know what it means?</p>
      <div class="acts end">${btn('still', w, 'I still know it')}${btn('forgot', w, 'I forgot', 'quiet')}</div>`;
    if (m === 'full') return `${gist}${quote(w)}<div class="acts end"><p class="dare">This word is yours.</p>
      ${onToday ? '<a class="btn" href="#/words">See it in your jar</a>' : ''}${btn('share', w, 'Share this card', onToday ? 'quiet' : '')}</div>`;
    if (m === 'rest') return `${gist}<div class="acts end"><p class="dare">${canPair(w) ? 'Counted today. Two in one can fill it once more.' : 'Counted today. Use it again tomorrow.'}</p></div>`;
    if (m === 'seal') return `<form data-form="seal" data-id="${w.id}"><label class="field"><span>What did you say?</span>
      <textarea name="sentence" class="mine" maxlength="400" rows="2" placeholder="Roughly is fine"></textarea></label><p class="err" role="alert"></p>
      <div class="acts"><button class="btn">Make it mine</button>${btn('seal-off', w, 'Not yet', 'quiet')}</div></form>`;
    return `${gist}<div class="acts end"><p class="dare">${esc(C.dare(w))}</p>${btn('used', w, 'I used it')}</div>`;
  }
  // The level a card shows first: the old one while new colour is about to pour in.
  const shownLevel = w => { const p = pour.find(x => x.id === w.id); return p ? p.from : level(w); };
  function card(w, onToday) {
    const m = mode(w), lvl = level(w);
    const count = m === 'meet' || m === 'full' || m === 'fade' ? '' : `<p class="count">${w.uses.length} of ${w.target}</p>`;
    return `<article class="card h${w.hue} ${m === 'fade' ? 'faded' : ''}" data-id="${w.id}" data-mode="${m}" data-fill="${w.id}" data-lvl="${lvl}" data-today="${onToday ? 1 : ''}" tabindex="-1" aria-label="${esc(w.term)}">
      ${fill(shownLevel(w))}<div class="in">${count}
      <h1 class="term ${w.term.length > 22 ? 'xlong' : w.term.length > 11 ? 'long' : ''}">${esc(w.term)}</h1>
      ${m !== 'meet' && w.phonetic ? `<p class="small">${esc(w.phonetic)}</p>` : ''}
      ${cardBody(w, m, onToday)}</div></article>`;
  }
  function afterDraw() {
    page.querySelectorAll('.card[data-mode="meet"]').forEach(el => { const w = word(el.dataset.id); if (w) lookUp(w); });
    const pours = pour;
    pour = [];
    pours.forEach(({ id }) => {
      const el = page.querySelector(`[data-fill="${id}"]`);
      if (!el) return;
      const f = el.querySelector(':scope > .fill');
      f.getBoundingClientRect();   // settle the old level first, so it moves
      f.classList.remove('none');
      f.classList.add('pouring');
      f.style.setProperty('--lvl', el.dataset.lvl);
      const whole = el.closest('.card');
      if (whole.dataset.mode === 'full') whole.classList.add('won');
    });
  }

  /* ---------- two in one ---------- */
  // Its own page, opened from Today and from Collection: pick any two words, and they become one card.
  const PAIR = 'pair';
  let duo = [];             // ids picked so far, at most two
  let paired = null;        // ids just counted together: their card stays until you move on
  let cameFrom = '#/';
  let filled = [];          // which of those really filled up
  const canPair = w => { const p = C.pairing(state); return p.ready && p.free.includes(w); };
  const names = list => list.map(w => `“${w.term}”`).join(' and ');
  // Never picks for the owner, even when only two words are left.
  const chosen = () => { const { free, spent } = C.pairing(state); return duo.map(word).filter(w => free.includes(w) || spent.includes(w)); };
  function pairLink() {
    const { pair } = C.outlook(state);
    return state.words.length ? `<a class="two-link" href="#/pair"><span class="pip" aria-hidden="true">${icon('two')}</span><b>Two in one</b>
      <span>${pair === 'now' ? 'Pick two words' : pair ? 'Back tomorrow' : 'Needs two words'}</span></a>` : '';
  }
  const chip = (w, on, spent, blocked) => `<button type="button" class="chip h${w.hue} ${spent ? 'spent' : ''} ${blocked ? 'blocked' : ''}" data-do="pick-pair" data-id="${w.id}" aria-pressed="${on}" ${blocked ? 'aria-disabled="true"' : ''}>${esc(w.term)}${spent ? ' <small>Paired today</small>' : ''}</button>`;
  // Every word being filled up that matches what is typed. Words already paired today come last.
  // They fade only when picking one would leave nothing to fill.
  function pairMatches() {
    const q = C.clean(find).toLowerCase();
    const { free, spent, ready } = C.pairing(state);
    const found = C.search(free.concat(spent).filter(w => !duo.includes(w.id)), find);
    const blocked = !ready || (duo.length === 1 && spent.includes(word(duo[0])));
    if (found.length) return `<div class="chips">${found.map(w => chip(w, false, spent.includes(w), blocked && spent.includes(w))).join('')}</div>`;
    if (!q) return '';
    const other = state.words.find(w => w.term.toLowerCase().includes(q));
    const why = other && (duo.includes(other.id) ? 'is already picked' : !other.learned ? 'has no meaning yet' : 'is already full');
    return `<p class="hint">${other ? `“${esc(other.term)}” ${why}.` : 'No word matches that.'}</p>`;
  }
  // The words are always here, under the search row. With two picked, their card comes first,
  // so it stays in view however long the list is. While searching, the matches take its place.
  function viewPair() {
    const { free, spent, ready } = C.pairing(state), justDone = paired ? paired.map(word).filter(Boolean) : [];
    const done = justDone.length === 2, words = done ? justDone : chosen(), two = words.length === 2, searching = !!C.clean(find);
    const back = `<a class="back" href="${cameFrom}">${icon('prev')} ${cameFrom === '#/words' ? 'Collection' : 'Today'}</a>`;
    if (!two && free.length + spent.length < 2) {
      return back + '<div class="empty"><h1>Two in one</h1><p>Say two of your words in one sentence and both fill up. You need two words with a meaning first.</p></div>';
    }
    const picked = !done && words.length ? `<div class="chips">${words.map(w => chip(w, true, spent.includes(w))).join('')}</div>` : '';
    const card = two ? `<div class="deck solo">${pairCard({ id: PAIR, words, done })}</div>` : '';
    // Writing the sentence: only the card, so the keyboard leaves room for the box and its button.
    if (two && sealing === PAIR) return `${back}<h1>Your two words</h1>${picked}${card}`;
    if (searching) return `${back}<h1>${two ? 'Choose another word' : words.length ? 'And the second word?' : 'Which two did you use together?'}</h1>${picked}<div id="pair-list">${pairMatches()}</div>`;
    const title = done ? (ready ? 'Used two more together?' : 'Your words') : two ? 'Or choose another word'
      : !ready ? 'Back tomorrow' : words.length ? 'And the second word?' : 'Which two did you use together?';
    const say = !free.length ? 'All your words had their pair today. They can pair again tomorrow.'
      : !ready ? 'Catch another word to pair with this one.'
      : two && !done ? '' : words.length === 1 && spent.includes(words[0]) ? 'Pick one that was not paired today, so it can fill up.'
      : free.length === 1 && !done ? `Only ${esc(names(free))} still fills up today. Pair it with any word.` : '';
    const note = say ? `<p class="hint">${say}</p>` : '';
    return `${back}${two && !done ? '<h1>Your two words</h1>' : ''}${two ? picked + card : ''}
      ${two ? `<h2 class="again">${title}</h2>` : `<h1>${title}</h1>`}${note}${two ? '' : picked}
      <div id="pair-list">${pairMatches()}</div>`;
  }
  function pairBody(p) {
    if (p.done) {
      const owned = p.words.filter(w => C.status(w) === 'owned'), up = p.words.filter(w => filled.includes(w.id));
      return `<div class="acts end"><p class="dare">${owned.length === 2 ? 'Both words are yours.' : owned.length ? `“${esc(owned[0].term)}” is yours.` : up.length === 2 ? 'Both counted. They can fill up this way again tomorrow.' : `${esc(names(up))} filled up.`}</p>
        ${owned.length ? `<a class="btn" href="#/words">See ${owned.length === 2 ? 'them' : 'it'} in your jar</a>` : ''}</div>`;
    }
    const free = p.words.filter(w => C.pairing(state).free.includes(w));
    if (sealing === PAIR) return `<form data-form="seal-pair"><label class="field"><span>What did you say?</span>
      <textarea name="sentence" class="mine" maxlength="400" rows="2" placeholder="Roughly is fine"></textarea></label><p class="err" role="alert"></p>
      <div class="acts"><button class="btn">${free.length === 2 ? 'Count both' : 'Count it'}</button>${btn('pair-off', p, 'Not yet', 'quiet')}</div></form>`;
    return `<div class="acts end"><p class="dare">${free.length === 2 ? 'Say both in one sentence and both cards fill up.' : `Only ${esc(names(free))} fills up. The other was already paired today.`}</p>${btn('used-pair', p, 'I used both')}</div>`;
  }
  function pairCard(p) {
    const [a, b] = p.words;
    const head = w => `<div class="duo"><h2 class="term ${/\S{12}/.test(w.term) || w.term.length > 22 ? 'xlong' : ''}">${esc(w.term)}</h2><span>${Math.min(w.uses.length, w.target)} of ${w.target}</span></div>
      <p class="gist">${esc(C.gist(w))}</p>`;
    const half = (w, inside) => `<div class="half h${w.hue}" data-fill="${w.id}" data-lvl="${level(w)}">${fill(shownLevel(w))}<div class="in">${inside}</div></div>`;
    return `<article class="card pair h${b.hue}" data-id="${PAIR}" data-mode="${p.done && p.words.some(w => C.status(w) === 'owned') ? 'full' : 'pair'}" tabindex="-1" aria-label="Two in one: ${esc(a.term)} and ${esc(b.term)}">
      ${half(a, `<p class="count">Two in one</p>${head(a)}`)}<span class="plus" aria-hidden="true">${icon('plus')}</span>${half(b, head(b) + pairBody(p))}</article>`;
  }
  function countPair(sentence) {
    const words = chosen();
    if (words.length < 2) return { error: 'state' };
    const old = words.map(copy), from = words.map(level);
    const r = C.logPair(words[0], words[1], sentence);
    if (r.error) return r;
    sealing = '';
    filled = r.filled.map(w => w.id);
    pour = words.map((w, i) => ({ id: w.id, from: from[i] })).filter(x => filled.includes(x.id));
    paired = words.map(w => w.id);
    duo = [];
    r.owned.forEach(w => falling.add(w.id));
    save(); buzz(r.owned.length ? [20, 50, 40] : 15);
    render(); window.scrollTo(0, 0);
    focusCard();
    toast(r.owned.length === 2 ? 'Both words are yours.' : r.owned.length ? `“${r.owned[0].term}” is yours.` : r.filled.length === 2 ? 'Both counted.' : `Counted for ${names(r.filled)}.`, 'Undo',
      () => {
        paired = null;
        duo = old.map(w => w.id);   // back to the same two, still picked
        state.words = state.words.map(w => old.find(o => o.id === w.id) || w);
        save(); render();
      });
    return r;
  }
  const focusCard = () => { const el = page.querySelector('.card'); if (el) el.focus({ preventScroll: true }); };
  function redrawCard(id, focus) {
    const el = page.querySelector(`.card[data-id="${id}"]`), w = word(id);
    if (!el || !w) { render(); return; }
    el.outerHTML = card(w, !!el.dataset.today);
    afterDraw();
    const now = page.querySelector(`.card[data-id="${id}"]`);
    const box = now.querySelector('textarea');
    if (box) box.focus(); else if (focus) now.focus({ preventScroll: true });
  }

  // The keyboard just opened: keep the box and its button both in view.
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      const f = document.activeElement && document.activeElement.closest('.card form');
      if (f) f.scrollIntoView({ block: 'end' });
    });
  }

  /* ---------- today ---------- */
  let current = '';                      // the card on top
  let draft = { term: '', heard: '' };   // survives redraws; may come from a share
  function deck() {
    const list = C.today(state);
    const w = current && word(current);
    // A word just caught or just finished stays on top until you move on.
    if (w && !list.includes(w)) list.unshift(w);
    return list;
  }
  // Searching on Today looks only through the words that are on Today.
  function foundToday() {
    const found = C.search(deck(), find, true);
    if (found.length) return `<h1 class="sr">Found on Today</h1><div class="tiles">${found.map(w => tile(w, true)).join('')}</div>`;
    const more = C.search(state.words, find, true).length;
    return `<p class="hint">${more ? `Not on Today, but ${more === 1 ? 'one word' : `${more} words`} in your collection ${more === 1 ? 'matches' : 'match'}.` : 'No word matches that.'}</p>
      ${more ? '<div class="acts"><button type="button" class="btn quiet" data-do="find-all">Search Collection</button></div>' : ''}`;
  }
  function viewToday() {
    if (C.clean(find)) return foundToday();
    const list = deck();
    const w = list.find(x => x.id === current) || list[0];
    current = w ? w.id : '';
    let h = `<form data-form="catch" class="catch" autocomplete="off">
      <label><span class="sr">New word</span><input name="term" value="${esc(draft.term)}" placeholder="Heard a new word?" autocapitalize="none" enterkeyhint="go" maxlength="80"></label>
      <button class="round solid" aria-label="Catch this word">${icon('plus')}</button></form>
      ${draft.heard ? `<p class="from">From: ${esc(draft.heard.slice(0, 160))}</p>` : ''}`;
    if (!state.words.length) {
      return h + `<div class="deck"><article class="card h0">${fill(67)}<div class="in"><p class="count">2 of 3</p>
        <h1 class="term">serendipity</h1><p class="gist">Finding something good by happy accident.</p>
        <div class="acts end"><p class="dare">Catch a word. Tap its meaning. Each time you use it in real life, its card fills up. Three uses and it’s yours.</p>
        <a class="btn" href="#/more">Paste a list from your notes</a></div></div></article></div>`;
    }
    if (!w) return h + `<div class="deck"><div class="empty"><h1>Nothing yet today</h1><p>Catch a new word above, or use one from your collection. It shows up here.</p><a class="btn" href="#/words">Open Collection</a></div></div>${pairLink()}`;
    const at = list.indexOf(w), next = i => list[(at + i) % list.length];
    const done = mode(list[0]) === 'rest';
    h += done ? '<p class="done">Done for today. Listen out for a new one.</p>' : '';
    h += `<div class="deck ${list.length > 1 ? 'many' : ''}">
      ${list.length > 2 ? `<div class="peek two h${next(2).hue}"></div>` : ''}${list.length > 1 ? `<div class="peek h${next(1).hue}"></div>` : ''}
      ${card(w, true)}</div>`;
    if (list.length > 1) {
      h += `<div class="move"><button type="button" class="round" data-do="turn" data-by="-1" aria-label="Previous card">${icon('prev')}</button>
        <div class="dots" role="img" aria-label="Card ${at + 1} of ${list.length}">${list.length < 11 ? list.map((x, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('') : `${at + 1} / ${list.length}`}</div>
        <button type="button" class="round" data-do="turn" data-by="1" aria-label="Next card">${icon('next')}</button></div>`;
    }
    return h + pairLink();
  }
  function turn(by) {
    const before = deck(), at = before.findIndex(w => w.id === current);
    const to = before[(at + by + before.length) % before.length];
    current = to ? to.id : '';
    sealing = typing = '';
    staleToast();
    render();
    const el = page.querySelector('.card');
    if (el) { el.classList.add(by > 0 ? 'in-right' : 'in-left'); el.focus({ preventScroll: true }); }
  }

  // Swipe: the card follows the finger, then the next one comes in.
  let drag = null;
  page.addEventListener('pointerdown', e => {
    const el = e.target.closest('.deck.many .card');
    if (el && e.isPrimary && e.button === 0 && !e.target.closest('textarea, input')) drag = { el, x: e.clientX, y: e.clientY, on: false, dx: 0 };
  });
  page.addEventListener('pointermove', e => {
    if (!drag) return;
    drag.dx = e.clientX - drag.x;
    if (!drag.on) {
      if (Math.abs(drag.dx) < 12 || Math.abs(drag.dx) < Math.abs(e.clientY - drag.y)) return;
      drag.on = true;
      drag.el.classList.add('dragging');
      try { drag.el.setPointerCapture(e.pointerId); } catch (x) { /* gone */ }
    }
    drag.el.style.transform = `translateX(${drag.dx}px) rotate(${drag.dx / 40}deg)`;
  });
  let swiped = 0;
  const drop = e => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.on) return;
    swiped = Date.now();
    d.el.classList.remove('dragging');
    if (e.type === 'pointerup' && Math.abs(d.dx) > 70) turn(d.dx < 0 ? 1 : -1);
    else d.el.style.transform = '';
  };
  page.addEventListener('pointerup', drop);
  page.addEventListener('pointercancel', drop);
  // Holding a card or tab would pick up its link and show an https address under the finger.
  document.addEventListener('dragstart', e => { if (e.target.closest && e.target.closest('a')) e.preventDefault(); });

  /* ---------- collection ---------- */
  // On Today a tile brings that word's card to the top; in the collection it opens the word.
  const tile = (w, onToday) => `<${onToday ? `button type="button" data-do="show" data-id="${w.id}"` : `a href="#/word/${w.id}"`} class="tile h${w.hue} ${!w.learned ? 'blank' : C.isFading(w) ? 'faded' : ''}">
    ${fill(level(w))}<span class="${/\S{12}/.test(w.term) ? 'long' : ''}">${esc(w.term)}</span>${C.isFading(w) ? '<small>Fading</small>' : w.learned && C.status(w) !== 'owned' ? `<small>${w.uses.length} of ${w.target}</small>` : ''}</${onToday ? 'button' : 'a'}>`;
  function groups() {
    const list = C.search(state.words, find, true);
    const last = w => w.uses.length ? w.uses[w.uses.length - 1].day : '';
    const by = s => list.filter(w => C.status(w) === s);
    const owned = by('owned').sort((a, b) => C.isFading(b) - C.isFading(a) || (last(a) < last(b) ? 1 : last(a) > last(b) ? -1 : 0));
    const part = (title, words) => words.length ? `${title ? `<h2>${title}</h2>` : ''}<div class="tiles">${words.map(w => tile(w)).join('')}</div>` : '';
    const h = part('', owned) + part('Filling up', by('inplay').sort((a, b) => level(b) - level(a))) + part('No meaning yet', by('waiting'));
    return h || `<p class="hint">${C.clean(find) ? 'No word matches that.' : 'Nothing here yet. Catch a word on Today.'}</p>`;
  }
  const falling = new Set();   // words finished since the jar was last on screen
  let poured = false;          // the whole jar pours in once per visit
  function drawJar() {
    const box = document.getElementById('jar');
    if (!box) return;
    const owned = state.words.filter(w => C.status(w) === 'owned');
    const drop = new Set(poured ? falling : owned.map(w => w.id));
    window.Jar.mount(box, owned.map(w => ({ id: w.id, term: w.term, hue: w.hue, faded: C.isFading(w) })), drop,
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    poured = true;
    falling.clear();
  }
  const GLASS = 'M86 34C86 62 20 58 20 104V284A62 62 0 0 0 82 346H258A62 62 0 0 0 320 284V104C320 58 254 62 254 34';
  const jar = n => `<div class="jar" id="jar" role="group" aria-label="Jar with ${plural(n, 'word')}">
    <svg viewBox="0 0 340 360" aria-hidden="true"><path class="glass" d="${GLASS}Z"/><path class="shine" d="M42 124V256"/></svg><div class="balls"></div>
    <svg class="front" viewBox="0 0 340 360" aria-hidden="true"><path class="edge" d="${GLASS}"/><rect class="rim" x="70" y="14" width="200" height="20" rx="10"/></svg></div>`;
  function viewWords() {
    if (C.clean(find)) return `<h1 class="sr">Found in your collection</h1><div id="groups">${groups()}</div>`;
    const n = state.words.filter(w => C.status(w) === 'owned').length;
    return `<h1>${n ? `${plural(n, 'word')} ${n === 1 ? 'is' : 'are'} yours` : 'Your first full card lands here'}</h1>
      ${pairLink()}
      ${jar(n)}
      <div id="groups">${groups()}</div>`;
  }

  /* ---------- one word ---------- */
  function viewWord(w) {
    const uses = w.uses.map((u, i) => `<li>${u.sentence ? `<p class="mine">${esc(u.sentence)}</p>` : ''}
      <div class="use"><span class="soft">${u.sentence ? '' : 'Used '}${esc(u.sentence ? niceDay(u.day) : niceDay(u.day).replace(/^(To|Yes)/, x => x.toLowerCase()))}${u.duo ? ', two in one' : ''}${u.where ? `, ${esc(u.where.toLowerCase().replace('linkedin', 'LinkedIn'))}` : ''}</span>
      <button type="button" class="link" data-do="remove-use" data-id="${w.id}" data-i="${i}" aria-label="Remove use ${i + 1}">Remove</button></div></li>`).join('');
    return `<a class="back" href="#/words">${icon('prev')} Collection</a><div class="deck solo">${card(w, false)}</div>
      <div class="about">${w.own && w.learned && mode(w) !== 'fade' ? `<p>${esc(w.meaning)}</p>` : ''}
      ${w.heard && w.learned ? `<p class="soft">First heard: ${esc(w.heard)}</p>` : ''}
      ${uses ? `<h2>When you used it</h2><ul>${uses}</ul>` : ''}
      <div class="links">${w.learned && editing !== w.id && mode(w) !== 'fade' ? link('edit', w, 'Change the meaning') : ''}${link('delete', w, 'Delete word')}</div></div>`;
  }

  /* ---------- settings ---------- */
  function viewMore() {
    return `<h1>Settings</h1>
      <section><h2>Paste a list</h2><p class="soft">One word per line, straight from your notes app.</p>
        <form data-form="paste"><label class="field"><span class="sr">Words, one per line</span>
        <textarea name="list" rows="5" placeholder="idempotent&#10;moat: heard on a podcast&#10;north star metric"></textarea></label>
        <p class="err" role="alert"></p><div class="acts"><button class="btn">Add these words</button></div></form></section>
      ${Phone ? `<section><h2>Daily reminder</h2><p class="soft">A notification with one of your words, so you remember to use it.</p>
        <label class="check"><input type="checkbox" id="remind-on" ${state.settings.remindOn ? 'checked' : ''}><span>Remind me every day</span></label>
        <label class="field short"><span class="sr">Remind me at</span><input type="time" id="remind-at" value="${esc(state.settings.remindAt)}" required></label></section>` : `
      <section><h2>Daily reminder</h2><p class="soft">Your calendar app will remind you every day at this time to use one of your words. Tap the button, open the file it downloads, then save the event.</p>
        <form data-form="remind"><label class="field short"><span class="sr">Remind me at</span><input type="time" name="at" value="${esc(state.settings.remindAt)}" required></label>
        <div class="acts"><button class="btn quiet">Add a daily reminder to my calendar</button></div></form></section>`}
      <section><h2>Backup</h2><p class="soft">${Phone ? 'Your words live only on this phone. Uninstalling the app deletes them, so save a copy now and then, for example to Drive.' : 'Your words live only in this browser. Clearing its data deletes them, so download a copy now and then.'}</p>
        <div class="acts"><button type="button" class="btn quiet" data-do="export">${Phone ? 'Save a backup' : 'Download backup'}</button>
        <label class="btn quiet">Restore backup<input id="import" type="file" accept=".json,application/json" class="sr"></label></div></section>
      <p class="soft credit">Meanings come from <a href="https://en.wiktionary.org" target="_blank" rel="noopener">Wiktionary</a> and <a href="https://en.wikipedia.org" target="_blank" rel="noopener">Wikipedia</a>, shared under CC BY-SA.</p>`;
  }

  /* ---------- how it works ---------- */
  const guideBox = document.getElementById('guide');
  // Each feature: its name, when it shows up for these words, whether that is now, and what it does.
  function features() {
    const o = C.outlook(state), name = w => `“${w.term}”`;
    const on = key => niceDay(key).replace(/^To/, 'to');
    const soonest = key => key ? `Soonest: ${on(key)}` : 'Catch a word first';
    const [h, m] = state.settings.remindAt.split(':');
    const clock = new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return [
      ['Fill a card', o.use.length ? `Ready now: ${o.use.slice(0, 3).map(name).join(', ')}${o.use.length > 3 ? ` and ${o.use.length - 3} more` : ''}` : o.usedToday ? 'Done for today. Again tomorrow' : state.words.some(w => !w.learned) ? 'Pick a meaning first' : 'Catch a word first', o.use.length,
        'Use a word in real life, then tap “I used it”. That counts once a day, and Two in one can add one more. The third use makes the word yours. Today shows the words you added or used today. All the others are in Collection.'],
      ['Two in one', o.pair === 'now' ? 'Ready now' : o.pair ? 'Back tomorrow' : 'Needs two words with a meaning', o.pair === 'now',
        'Say two of your words in one sentence and both fill up, even if you already used them today. Each word fills up this way once a day. After that it can still be the partner of another word. Open it from Today or Collection and pick the two.'],
      ['Search', state.words.length ? 'Any time' : 'Catch a word first', state.words.length,
        'Type in the row at the top. On Today it looks through the words on Today. In Collection it looks through every word you have. In Two in one it finds the words you can pair.'],
      ['Your jar', o.owned ? `${plural(o.owned, 'word')} in it` : soonest(o.nextFull), o.owned,
        'Each finished word drops into the jar in Collection. Tap a ball to open its word. Tap the glass to shake it.'],
      ['Share a card', o.owned ? 'Ready now' : soonest(o.nextFull), o.owned,
        'Send a finished word as a picture. Open the word in Collection and tap “Share this card”.'],
      ['Guess the meaning', o.fading.length ? `Ready now: ${o.fading.map(name).join(', ')}` : o.nextFade ? `${name(o.nextFade)}: ${on(o.nextFade.checkOn)}` : soonest(o.firstFade), o.fading.length,
        'A finished word fades after 7, 30 and 90 days. Open it in Collection and pick its meaning from three to bring the colour back. Until you have learned three words, it just asks if you still know it.'],
      Phone ? ['Daily reminder', state.settings.remindOn ? `On: every day at ${clock}` : 'Off. Turn it on in Settings', state.settings.remindOn,
        'One notification a day, at the time you set, with one of your words.']
        : ['Daily reminder', 'Set it up in Settings', false, 'Your own calendar reminds you every day to use a word.']
    ].concat(Phone ? [['Add from other apps', 'Any time', true, 'Select a word in another app, such as Chrome, and choose “Add to Word Jar”. Share works too.']] : []);
  }
  function openGuide() {
    hideToast();
    guideBox.innerHTML = `<header><h2 id="guide-title">How it works</h2><button type="button" class="round" aria-label="Close" autofocus>${icon('close')}</button></header>
      <ul>${features().map(([title, when, now, text], i) => `<li class="h${i % C.HUES}"><h3>${title}</h3><span class="when ${now ? 'now' : ''}">${esc(when)}</span><p>${text}</p></li>`).join('')}</ul>`;
    guideBox.showModal();
  }
  const closeGuide = () => { const was = guideBox.open; if (was) guideBox.close(); return was; };
  // The phone's Back button asks this first: true means something was closed, so stay on this screen.
  window.closeGuide = () => {
    if (closeGuide()) return true;
    // From a word that was opened out of the matches, Back returns to those matches.
    if (!find || finder.hidden || location.hash.startsWith('#/word/')) return false;
    find = ''; finder.querySelector('input').blur(); render();
    return true;
  };
  document.getElementById('help').addEventListener('click', openGuide);
  guideBox.addEventListener('click', e => { if (e.target === guideBox || e.target.closest('button')) closeGuide(); });

  /* ---------- search ---------- */
  // One row under the top bar for the whole app. The screen below decides what it looks through.
  const finder = document.querySelector('.finder'), findBox = document.getElementById('find'), findClear = document.getElementById('find-clear');
  let find = '';
  let keepFind = false;   // moving to the collection because of a search, so do not empty it
  const isWords = hash => /^#\/words?(\/|$)/.test(hash);
  function drawFinder(view) {
    // Nothing to search in Settings, and while a Two in one sentence is being written it would be in the way.
    finder.hidden = !state.words.length || view === 'more' || (view === 'two' && !document.getElementById('pair-list'));
    finder.classList.toggle('wide', view === 'words');
    const what = view === 'today' ? 'Search Today' : view === 'two' ? 'Search words to pair' : 'Search your collection';
    findBox.placeholder = what; findBox.setAttribute('aria-label', what);
    if (findBox.value !== find) findBox.value = find;
    findClear.hidden = !find;
  }
  document.querySelector('.top').addEventListener('click', e => {
    const a = e.target.closest('a');
    if (a && find && a.hash === (location.hash || '#/')) { find = ''; render(); }   // the tab you are already on
  });
  function findInCollection() { keepFind = true; go('#/words'); }
  findBox.addEventListener('input', () => {
    find = findBox.value;
    // One word is open: the matches belong on the collection screen.
    if (location.hash.startsWith('#/word/')) { if (find) findInCollection(); else findClear.hidden = true; return; }
    paired = null;
    render();
  });
  findClear.addEventListener('click', () => { find = ''; render(); findBox.focus({ preventScroll: true }); });
  findBox.addEventListener('keydown', e => {
    if (e.key === 'Escape' && find) { e.preventDefault(); find = ''; render(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();   // or the same key press would also tap the word that gets the focus
    const hits = C.clean(find) ? [...page.querySelectorAll('.tile, #pair-list .chip:not(.blocked)')] : [];
    // In Two in one Enter picks the first match. Elsewhere it opens a single match, or puts the keyboard away.
    if (hits.length && (hits.length === 1 || hits[0].matches('.chip'))) hits[0].click(); else findBox.blur();
  });

  /* ---------- routing ---------- */
  function render() {
    closeGuide();
    const [, name, arg] = (location.hash || '#/').split('/');
    const w = arg && word(arg);
    let tab = 'today', view = 'today';
    if (name === 'words') { tab = view = 'words'; page.innerHTML = viewWords(); }
    else if (name === 'more') { tab = view = 'more'; page.innerHTML = viewMore(); }
    else if (name === 'pair') { tab = cameFrom === '#/words' ? 'words' : 'today'; view = 'two'; page.innerHTML = viewPair(); }
    else if (name === 'word' && w) { tab = 'words'; view = 'word'; page.innerHTML = viewWord(w); }
    else page.innerHTML = viewToday();
    if (view === 'today' || view === 'words') cameFrom = view === 'words' ? '#/words' : '#/';
    page.className = view;
    document.querySelectorAll('[data-tab]').forEach(a => {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    drawFinder(view);
    document.title = w ? `${w.term} – Word Jar` : 'Word Jar';
    afterDraw();
    drawJar();
  }
  window.addEventListener('hashchange', e => {
    current = sealing = typing = editing = '';
    paired = null; duo = [];
    // Opening a match and coming back finds the same results. Any other move starts fresh.
    if (!keepFind && !(isWords(new URL(e.oldURL).hash) && isWords(location.hash))) find = '';
    const stay = keepFind && document.activeElement === findBox;
    keepFind = false;
    staleToast();
    render(); window.scrollTo(0, 0);
    if (!stay) page.focus({ preventScroll: true });
  });
  // Left open overnight: yesterday's cards should be ready again.
  let drawnOn = C.dayKey(new Date());
  document.addEventListener('visibilitychange', () => {
    const today = C.dayKey(new Date());
    if (document.hidden || drawnOn === today) return;
    drawnOn = today; current = ''; paired = null; duo = []; render();
  });

  /* ---------- actions ---------- */
  function catchWord(term, heard) {
    // A respelled word replaces the misspelled one only now, so it cannot get lost.
    const old = draft.fixing && C.clean(term) && word(draft.fixing);
    if (old && !old.learned) { state.words = state.words.filter(x => x !== old); save(); }
    const r = C.addWord(state, term, heard);
    if (r.error) return false;
    draft = { term: '', heard: '' };
    if (r.existed) { go(`#/word/${r.word.id}`); toast('You already caught this one.'); return true; }
    save();
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    current = r.word.id;
    sealing = typing = '';
    render();
    return true;
  }
  function setMeaning(w, meaning, source) {
    const look = looks[w.id] || {}, isNew = !w.learned;
    C.learn(w, { meaning, source, phonetic: look.phonetic });
    if (!isNew) w.own = '';   // the new meaning replaces the old wording on the card
    typing = editing = '';
    save(); buzz(10);
    if (isNew && !location.hash.startsWith('#/word/')) redrawCard(w.id, true); else render();
    if (!isNew) toast('Meaning changed.');
    if (isNew) toast('Saved. Now go and use it.');
  }
  // The picture shows only what the card itself shows.
  let sharing = false;   // a second tap while the menu is opening does nothing
  async function shareCard(w, el) {
    if (sharing) return;
    sharing = true;
    const css = getComputedStyle(el), colour = n => css.getPropertyValue(n).trim();
    const name = `${w.term.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'word'}-word-jar.png`;
    try {
      const blob = await window.Picture.card({ term: w.term, phonetic: w.phonetic, meaning: C.gist(w), sentence: lastSaid(w),
        uses: w.uses.length, pale: colour('--pale'), full: colour('--full'), deep: colour('--deep') });
      if (Phone) { await Phone.sendPicture(name, blob); return; }
      const file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
      download(name, blob, 'image/png');
      toast('Picture saved to your downloads.');
    } catch (x) {
      if (!/abort|cancel/i.test(`${x && x.name} ${x && x.message}`)) toast('Could not make the picture. Try again.');
    } finally { sharing = false; }
  }
  function countUse(w, sentence) {
    const before = copy(w), from = level(w);
    const r = C.logUse(w, sentence);
    if (r.error) return r;
    sealing = '';
    pour = [{ id: w.id, from }];
    if (r.owned) falling.add(w.id);
    save(); buzz(r.owned ? [20, 50, 40] : 15);
    render();
    const el = page.querySelector(`.card[data-id="${w.id}"]`);
    if (el) el.focus({ preventScroll: true });
    toast(r.owned ? `“${w.term}” is yours.` : 'Counted.', 'Undo', undoTo(before));
    return r;
  }

  page.addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, v = Object.fromEntries(new FormData(f)), err = f.querySelector('.err');
    const w = f.dataset.id && word(f.dataset.id);
    const kind = f.dataset.form;
    if (kind === 'catch') {
      if (!catchWord(v.term, draft.heard)) { f.elements.term.focus(); return; }
      const el = page.querySelector('.card');
      if (el) el.focus({ preventScroll: true });   // also puts the phone keyboard away
    }
    if (kind === 'meaning' && w) {
      if (!C.clean(v.meaning)) { err.textContent = 'Type a meaning first.'; f.elements.meaning.focus(); return; }
      setMeaning(w, v.meaning, '');
    }
    if (kind === 'seal' && w) {
      const r = countUse(w, v.sentence);
      if (r.error === 'sentence') { err.textContent = 'Write what you said, even roughly.'; f.elements.sentence.focus(); }
      else if (r.error) { sealing = ''; render(); }
    }
    if (kind === 'seal-pair') {
      const r = countPair(v.sentence);
      if (r.error === 'sentence') { err.textContent = 'Write what you said, even roughly.'; f.elements.sentence.focus(); }
      else if (r.error) { sealing = ''; render(); }
    }
    if (kind === 'paste') {
      const items = C.parseList(v.list);
      if (!items.length) { err.textContent = 'Paste at least one word.'; return; }
      let added = 0;
      // `listed`: reminders bring these up a few at a time, unlike a word caught on its own.
      items.forEach(i => { const r = C.addWord(state, i.term.slice(0, 80), i.heard); if (!r.existed) { r.word.listed = true; added++; } });
      save(); render();
      const skipped = items.length - added;
      toast(`Added ${plural(added, 'word')}.${skipped ? ` ${skipped} already there.` : ''}`, 'Go to Today', () => go('#/'));
    }
    if (kind === 'remind') {
      state.settings.remindAt = v.at; save();
      download('word-jar-reminder.ics', C.calendarFile(v.at), 'text/calendar');
      toast('Now open the downloaded file and save the event.');
    }
  });

  page.addEventListener('click', e => {
    if (Date.now() - swiped < 300) { e.preventDefault(); return; }   // the end of a swipe is not a tap
    const b = e.target.closest('[data-do]');
    if (!b) return;
    const w = word(b.dataset.id), act = b.dataset.do;
    if (act === 'turn') { turn(+b.dataset.by); return; }
    if (act === 'find-all') { findInCollection(); return; }
    if (act === 'used-pair') {
      if (chosen().some(w => canPair(w) && C.needsSentence(w))) { sealing = PAIR; render(); page.querySelector('.pair textarea').focus(); }
      else if (countPair('').error) render();
      return;
    }
    if (act === 'pick-pair') {
      const id = b.dataset.id, searched = !!find;
      if (b.classList.contains('blocked')) { toast(duo.length ? 'Both were already paired today. Pick one that was not.' : `“${w.term}” was already paired today. It can fill up this way again tomorrow.`); return; }
      paired = null; sealing = find = '';
      const spent = x => C.pairing(state).spent.some(y => y.id === x);
      // A third word takes the second one's place, unless that would leave nothing to fill.
      if (duo.includes(id)) duo = duo.filter(x => x !== id);
      else duo = (duo.length === 2 && spent(id) && spent(duo[0]) ? duo.slice(1) : duo.slice(0, 1)).concat(id);
      staleToast(); render(); window.scrollTo(0, 0);
      // Found by typing: keep the keyboard up for the second word.
      const el = page.querySelector(`.chip[data-id="${id}"]`);
      if (searched && duo.length < 2) findBox.focus({ preventScroll: true });
      else if (el) el.focus({ preventScroll: true }); else focusCard();
      return;
    }
    if (act === 'pair-off') { sealing = ''; render(); focusCard(); return; }
    if (act === 'export') {
      const name = `word-jar-backup-${C.dayKey(new Date())}.json`, text = JSON.stringify(state, null, 2);
      if (!Phone) download(name, text, 'application/json');
      else Phone.sendFile(name, text).catch(x => { if (!/cancel/i.test(x && x.message)) toast('Could not save the backup. Try again.'); });
      return;
    }
    if (!w) { render(); return; }
    if (act === 'show') { find = ''; current = w.id; sealing = typing = ''; render(); window.scrollTo(0, 0); focusCard(); return; }
    const look = looks[w.id];
    if (act === 'pick' && look && look.list[look.at]) setMeaning(w, look.list[look.at].text, look.list[look.at].source);
    if (act === 'next-meaning' && look) {
      look.at = (look.at + 1) % look.list.length; redrawCard(w.id);
      page.querySelector('[data-do="next-meaning"]').focus({ preventScroll: true });
    }
    if (act === 'type') { typing = w.id; redrawCard(w.id); }
    if (act === 'type-off') { typing = ''; redrawCard(w.id, true); }
    if (act === 'retry') { delete looks[w.id]; redrawCard(w.id, true); }
    if (act === 'respell') {
      draft = { term: w.term, heard: w.heard, fixing: w.id }; current = '';
      go('#/');
      setTimeout(() => { const i = page.querySelector('[name=term]'); if (i) i.focus(); });
    }
    if (act === 'edit') { editing = w.id; delete looks[w.id]; render(); window.scrollTo(0, 0); }
    if (act === 'edit-off') { editing = typing = ''; render(); }
    if (act === 'used') {
      if (C.needsSentence(w)) { sealing = w.id; redrawCard(w.id); }
      else if (countUse(w, '').error) render();
    }
    if (act === 'seal-off') { sealing = ''; redrawCard(w.id, true); }
    const guessed = act === 'guess' && guess.id === w.id && guess.list[+b.dataset.i];
    if (act === 'still' || act === 'forgot' || guessed) {
      const before = copy(w), knew = act === 'still' || !!(guessed && guessed.right);
      C.answerCheck(w, knew); save(); buzz(15);
      if (location.hash.startsWith('#/word/')) render(); else redrawCard(w.id, true);
      if (guessed && knew) toast('That’s it. Full colour again.');
      else toast(knew ? 'Full colour again.' : `${guessed ? 'Not quite. ' : ''}Use it once more to win it back.`,
        knew ? 'Wait, I forgot' : 'Undo', knew ? () => { const now = word(w.id); if (now) { C.answerCheck(now, false); save(); render(); } } : undoTo(before));
    }
    if (act === 'share') shareCard(w, b.closest('.card'));
    if (act === 'remove-use') { const before = copy(w); C.removeUse(w, +b.dataset.i); save(); render(); toast('Use removed.', 'Undo', undoTo(before)); }
    if (act === 'delete') {
      const at = state.words.indexOf(w);
      state.words.splice(at, 1); save(); go('#/words');
      toast(`Deleted “${w.term}”.`, 'Undo', undoTo(w, at));
    }
  });

  page.addEventListener('input', e => {
    const t = e.target;
    const err = t.form && t.form.querySelector('.err');
    if (err) err.textContent = '';
    if (t.name === 'term') draft.term = t.value;
  });

  page.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'remind-at' && t.value) { state.settings.remindAt = t.value; save(); sayNextReminder(); }
    if (t.id === 'remind-on') {
      const ok = !t.checked || await Phone.allowed().catch(() => false);
      if (!ok) { t.checked = false; toast('Notifications are off for Word Jar. Allow them in your phone’s settings.'); }
      state.settings.remindOn = t.checked; save();
      if (ok) sayNextReminder();
    }
    if (t.id !== 'import' || !t.files[0]) return;
    try {
      const r = C.merge(state, C.normalise(JSON.parse(await t.files[0].text())));
      save(); render(); toast(`Restored. ${r.added} added, ${r.updated} updated.`, 'See words', () => go('#/words'));
    } catch (x) { toast('That file is not a Word Jar backup. Choose the .json file you saved here.'); t.value = ''; }
  });

  /* ---------- start ---------- */
  // Text shared to the installed app from LinkedIn, Chrome and so on. A single
  // word is caught at once; a longer passage waits for you to type the word.
  function openShared(title, text, url) {
    draft = C.parseShared(title, text, url);
    history.replaceState(null, '', location.pathname + '#/');
    current = sealing = typing = editing = find = '';
    if (!draft.term || !catchWord(draft.term, draft.heard)) render();
    if (draft.heard && !draft.term) page.querySelector('[name=term]').focus();
  }
  const shared = new URLSearchParams(location.search);
  if (shared.has('text') || shared.has('title') || shared.has('url')) openShared(shared.get('title'), shared.get('text'), shared.get('url'));
  else render();
  if (Phone) {
    Phone.onShared(s => openShared(s.title, s.text, ''));
    Phone.onReminderTap(id => { find = ''; go(word(id) ? `#/word/${id}` : '#/'); });
    planReminders();
  } else if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
