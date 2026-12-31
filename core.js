/* Word Jar: the rules of the app, with no screen code.
   Every word is a card. Each real use fills a third of it with colour.
     waiting  caught, but no meaning picked yet
     inplay   has a meaning, card not full yet
     owned    card full; fades after a while until you show you still know it
   These names are for the code only. The screens never show them. */
(function (root) {
  'use strict';

  const TARGET = 3;                 // uses needed to own a word
  const CHECK_DAYS = [7, 30, 90];   // when a full card fades
  const ACTIVE = 3;                 // cards Today works on at once
  const HUES = 7;                   // card colours, see styles.css
  const DEFAULTS = { remindAt: '20:30', remindOn: false };

  const pad = n => String(n).padStart(2, '0');
  const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
  const clean = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  let seq = 0;
  const newId = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);

  function newState() {
    return { version: 2, words: [], settings: Object.assign({}, DEFAULTS) };
  }

  function newWord(term, heard, now) {
    return {
      id: newId(), term: clean(term), heard: clean(heard), added: dayKey(now || new Date()),
      meaning: '', source: '', own: '', phonetic: '', plan: '',
      learned: '', target: TARGET, uses: [], checkStage: 0, checkOn: '', hue: 0
    };
  }

  function status(w) {
    if (!w.learned) return 'waiting';
    return w.uses.length >= w.target ? 'owned' : 'inplay';
  }

  function find(state, term) {
    const t = clean(term).toLowerCase();
    return state.words.find(w => w.term.toLowerCase() === t);
  }

  function addWord(state, term, heard, now) {
    if (!clean(term)) return { error: 'empty' };
    const existing = find(state, term);
    if (existing) return { word: existing, existed: true };
    const word = newWord(term, heard, now);
    const last = state.words[state.words.length - 1];
    word.hue = last ? (last.hue + 1) % HUES : 0;   // neighbours never match
    state.words.push(word);
    return { word };
  }

  // One word per line, straight from a notes app. Bullets and numbering are
  // dropped. "word - meaning" and "word: meaning" keep the note as context.
  function parseList(text) {
    return String(text).split(/\r?\n/).map(line => {
      const l = clean(line.replace(/^\s*(?:[-*•‣▪–—]|\d+[.)]|\[[ xX]?\])\s*/, ''));
      const m = l.match(/^(.{1,60}?)(?:\s+[-–—=]\s+|:\s+)(.+)$/);
      return m ? { term: clean(m[1]), heard: clean(m[2]) } : { term: l, heard: '' };
    }).filter(x => x.term);
  }

  // Text shared from another app: a short selection is the word itself, a long
  // one is the sentence it appeared in.
  function parseShared(title, text, url) {
    const raw = clean(text);
    const link = (raw.match(/https?:\/\/\S+/) || [clean(url)])[0] || '';
    const body = clean(raw.replace(/https?:\/\/\S+/g, '')).replace(/^["“”']+|["“”']+$/g, '');
    let host = '';
    try { host = new URL(link).hostname.replace(/^www\./, ''); } catch (e) { /* no link */ }
    if (body && body.length <= 40 && body.split(' ').length <= 4) {
      return { term: body, heard: clean(title) || host };
    }
    return { term: '', heard: body || clean(title) || host };
  }

  // Picking a meaning is all it takes. `own` and `plan` are only on older words.
  function learn(w, info, now) {
    w.meaning = clean(info.meaning);
    w.source = clean(info.source);
    if (info.phonetic) w.phonetic = clean(info.phonetic);
    if (!w.learned) w.learned = dayKey(now || new Date());
  }

  // A word counts once a day on its own and once more in Two in one (`duo`),
  // so three uses still take at least two days.
  const usedOn = (w, day, duo) => w.uses.some(u => u.day === day && !!u.duo === !!duo);

  // The third use is sealed with the sentence you said. Winning back a
  // forgotten word (a fourth use or later) is a single tap.
  const needsSentence = w => w.uses.length + 1 === TARGET;

  function logUse(w, sentence, now, duo) {
    now = now || new Date();
    const day = dayKey(now);
    if (!w.learned) return { error: 'meaning' };
    if (usedOn(w, day, duo)) return { error: 'day' };
    if (needsSentence(w) && !clean(sentence)) return { error: 'sentence' };
    w.uses.push(Object.assign({ day, sentence: clean(sentence), where: '' }, duo ? { duo: true } : null));
    const owned = w.uses.length >= w.target;
    if (owned) w.checkOn = dayKey(addDays(now, CHECK_DAYS[Math.min(w.checkStage, CHECK_DAYS.length - 1)]));
    return { owned };
  }

  // Two in one: one real sentence with two words. Each word fills this way once a day, so a
  // word already paired today can be the partner again but only the other one counts.
  function logPair(a, b, sentence, now) {
    now = now || new Date();
    const both = [a, b];
    if (a === b || both.some(w => status(w) !== 'inplay')) return { error: 'state' };
    const filled = both.filter(w => !usedOn(w, dayKey(now), true));
    if (!filled.length) return { error: 'day' };
    if (filled.some(needsSentence) && !clean(sentence)) return { error: 'sentence' };
    return { filled, owned: filled.filter(w => logUse(w, sentence, now, true).owned) };
  }

  function removeUse(w, index) {
    w.uses.splice(index, 1);
    if (w.uses.length < w.target) w.checkOn = '';
  }

  // Remembered: wait longer before asking again, then stop asking.
  // Forgotten: back in play, and one fresh use earns it back.
  function answerCheck(w, remembered, now) {
    now = now || new Date();
    if (remembered) {
      w.checkStage += 1;
      w.checkOn = w.checkStage < CHECK_DAYS.length ? dayKey(addDays(now, CHECK_DAYS[w.checkStage])) : '';
    } else {
      w.checkStage = 0;
      w.checkOn = '';
      w.target = w.uses.length + 1;
    }
  }

  const isFading = (w, now) => status(w) === 'owned' && !!w.checkOn && w.checkOn <= dayKey(now || new Date());

  // Every word that wants something: fading ones, ones to use, ones to meet, and those already used
  // today. Two in one, the reminders and the "?" pop-up work from this, not from the Today screen.
  // ACTIVE only holds back new words, so a long pasted list comes in a few at a time.
  function lineup(state, now) {
    now = now || new Date();
    const key = dayKey(now);
    const by = s => state.words.filter(w => status(w) === s);
    const active = by('inplay').sort((a, b) => (a.target - a.uses.length) - (b.target - b.uses.length) ||
      (a.learned < b.learned ? -1 : a.learned > b.learned ? 1 : 0));   // closest to full first, then oldest
    const fading = by('owned').filter(w => isFading(w, now));
    const fresh = active.filter(w => !usedOn(w, key));
    const rested = active.filter(w => usedOn(w, key));
    const caught = w => !w.listed && w.added === key, waiting = by('waiting');
    const just = waiting.filter(caught);
    const room = Math.max(ACTIVE - active.length, active.some(w => w.learned === key) ? 0 : 1) - just.length;
    const meet = just.concat(waiting.filter(w => !caught(w)).slice(0, Math.max(0, room)));
    return { fading, fresh, meet, rested, deck: [].concat(fading, fresh, meet, rested) };
  }

  // The Today screen: only words added today or used today, the ones still to do first.
  // Everything else waits in the collection.
  function today(state, now) {
    const key = dayKey(now || new Date());
    const list = state.words.filter(w => w.added === key || w.uses.some(u => u.day === key));
    const rank = w => status(w) === 'owned' ? 3 : usedOn(w, key) ? 2 : w.learned ? 0 : 1;
    return list.sort((a, b) => rank(a) - rank(b));
  }

  // Words that match what is typed: in the word itself first, then in its meaning.
  // `deep` also looks in where it was heard and in the owner's sentences.
  function search(words, text, deep) {
    const q = clean(text).toLowerCase(), has = list => list.some(t => String(t || '').toLowerCase().includes(q));
    if (!q) return words.slice();
    const named = words.filter(w => has([w.term]));
    return named.concat(words.filter(w => !named.includes(w) &&
      has([w.meaning, w.own].concat(deep ? [w.heard].concat(w.uses.map(u => u.sentence)) : []))));
  }

  // The words for Two in one: `free` ones fill up, `spent` ones had their pair today and can
  // only be a partner. `ready` when some pair would still count.
  function pairing(state, now) {
    const key = dayKey(now || new Date()), t = lineup(state, now), all = t.fresh.concat(t.rested);
    const free = all.filter(w => !usedOn(w, key, true)), spent = all.filter(w => !free.includes(w));
    return { free, spent, ready: free.length > 0 && all.length > 1 };
  }

  // When each feature shows up for these words, for the "?" pop-up.
  function outlook(state, now) {
    now = now || new Date();
    const key = dayKey(now), by = s => state.words.filter(w => status(w) === s), first = list => list.sort()[0] || '';
    const owned = by('owned'), going = by('inplay').concat(by('waiting'));
    // The soonest day a word can be full: once a day on its own, once more with a partner.
    const full = going.map(w => {
      const left = w.target - w.uses.length;
      const now0 = (usedOn(w, key) ? 0 : 1) + (!usedOn(w, key, true) && going.length > 1 ? 1 : 0);
      return dayKey(addDays(now, left <= now0 ? 0 : Math.ceil((left - now0) / (going.length > 1 ? 2 : 1))));
    });
    const later = owned.filter(w => w.checkOn && !isFading(w, now)).sort((a, b) => a.checkOn < b.checkOn ? -1 : 1);
    const nextFull = first(full);
    const [y, m, d] = nextFull.split('-').map(Number);
    return {
      use: lineup(state, now).fresh, usedToday: by('inplay').some(w => usedOn(w, key)),
      pair: pairing(state, now).ready ? 'now' : pairing(state, addDays(now, 1)).ready ? 'tomorrow' : '',
      owned: owned.length, nextFull,
      fading: owned.filter(w => isFading(w, now)), nextFade: later[0] || null,
      firstFade: nextFull ? dayKey(addDays(new Date(y, m - 1, d), CHECK_DAYS[0])) : ''
    };
  }

  const DARES = {
    first: ['Try it in a meeting today.', 'Drop it into a message today.', 'Use it when you explain something today.',
      'Slip it into a chat with a friend.', 'Use it in a comment or a post.', 'Work it into your next call.'],
    second: ['Two more. Try it on someone new.', 'Two more. Try it in writing this time.', 'Two more. Try it out loud this time.'],
    last: ['One more and it’s yours.', 'Last one. Make it count.', 'One good sentence and it’s yours.']
  };
  const scatter = s => { let n = 7; for (const c of s) n = (n * 31 + c.charCodeAt(0)) % 99991; return n; };

  // The same dare all day, a different one tomorrow.
  function dare(w, now) {
    const left = w.target - w.uses.length;
    const list = left <= 1 ? DARES.last : left === 2 ? DARES.second : DARES.first;
    return list[scatter(w.id + dayKey(now || new Date())) % list.length];
  }

  // What the card says about a word: older words have the owner's own wording.
  const gist = w => w.own || w.meaning;

  // "A moat is a deep ditch" would give the answer away.
  function hideWord(text, terms) {
    const roots = terms.join(' ').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(r => r.length > 2 && !/^(the|and|for)$/.test(r));
    const kin = (r, x) => r.length < 6 ? x.startsWith(r) && x.length - r.length < 4 : x.startsWith(r.slice(0, Math.max(5, r.length - 2)));
    return text.replace(/[\p{L}\p{N}]+/gu, x => roots.some(r => kin(r, x.toLowerCase())) ? '___' : x);
  }

  // Guess the meaning of a faded word: the right one and two from other words,
  // of about the same length. Null while there are too few words to choose from.
  function quiz(state, w, now) {
    const seed = w.id + dayKey(now || new Date()), right = gist(w).toLowerCase();
    const seen = new Set([right]);
    const others = state.words.filter(x => {
      const g = gist(x).toLowerCase();
      return x !== w && x.learned && g && !seen.has(g) && seen.add(g);
    }).sort((a, b) => Math.abs(gist(a).length - right.length) - Math.abs(gist(b).length - right.length)).slice(0, 8)
      .sort((a, b) => scatter(seed + a.id) - scatter(seed + b.id)).slice(0, 2);
    if (others.length < 2) return null;
    const list = others.map(x => ({ text: short(hideWord(gist(x), [x.term, w.term]), 110), right: false }));
    list.splice(scatter(seed) % 3, 0, { text: short(hideWord(gist(w), [w.term]), 110), right: true });
    return list;
  }

  function normalise(data) {
    if (!data || !Array.isArray(data.words)) throw new Error('not a Word Jar backup');
    const s = newState();
    const at = data.settings && data.settings.remindAt;
    if (/^\d\d:\d\d$/.test(at)) s.settings.remindAt = at;
    s.settings.remindOn = !!(data.settings && data.settings.remindOn === true);
    s.words = data.words.filter(w => w && clean(w.term)).map((w, i) => {
      const n = Object.assign(newWord(w.term, w.heard), w);
      n.id = /^[a-z0-9]+$/i.test(String(w.id)) ? String(w.id) : newId();
      n.term = clean(w.term);
      delete n.audio;   // older words kept a sound link
      n.uses = (Array.isArray(w.uses) ? w.uses : []).filter(u => u && u.day)
        .map(u => Object.assign({ day: String(u.day), sentence: clean(u.sentence), where: clean(u.where) }, u.duo ? { duo: true } : null));
      n.target = Math.max(1, parseInt(w.target, 10) || TARGET);
      n.checkStage = Math.max(0, parseInt(w.checkStage, 10) || 0);
      n.hue = Number.isInteger(w.hue) && w.hue >= 0 && w.hue < HUES ? w.hue : i % HUES;
      return n;
    });
    return s;
  }

  // Adds words you don't have, and keeps the copy with more uses when both do.
  function merge(state, incoming) {
    let added = 0, updated = 0;
    incoming.words.forEach(w => {
      const mine = find(state, w.term);
      if (!mine) {
        if (state.words.some(x => x.id === w.id)) w.id = newId();
        state.words.push(w); added++;
      } else if (w.uses.length > mine.uses.length || (w.learned && !mine.learned)) {
        const id = mine.id;
        Object.assign(mine, w, { id }); updated++;
      }
    });
    return { added, updated };
  }

  // The Android app's notifications: one a day, each naming a word that will be
  // on Today that day. Today itself is skipped once there is nothing left to do.
  function reminders(state, now, days) {
    now = now || new Date();
    const [h, m] = state.settings.remindAt.split(':').map(Number);
    const out = [];
    for (let i = 0; i < days; i++) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, h, m);
      if (at <= now) continue;
      const t = lineup(state, at);
      const list = t.fading.concat(t.fresh, t.meet);
      if (!list.length) {
        // Still one a day, so silence never looks like a broken reminder.
        out.push(t.rested.length ? { at, title: 'You used all your words today', body: 'Heard a new one? Catch it before you forget it.' }
          : { at, title: 'Heard a new word lately?', body: 'Catch it before you forget it.' });
        continue;
      }
      const w = list[i % list.length];
      out.push(t.fading.includes(w) ? { at, id: w.id, title: `Do you still know “${w.term}”?`, body: 'Its colour is fading.' }
        : t.meet.includes(w) ? { at, id: w.id, title: `What does “${w.term}” mean?`, body: 'You caught it. Now pick its meaning.' }
        : { at, id: w.id, title: `Did you use “${w.term}” today?`, body: dare(w, at) });
    }
    return out;
  }

  function calendarFile(time, now) {
    now = now || new Date();
    const [h, m] = time.split(':');
    const start = dayKey(now).replace(/-/g, '') + 'T' + h + m + '00';
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    // The UID keeps the app's first name, so adding the reminder again can replace
    // the one already in the calendar instead of making a second.
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Word Jar//EN', 'BEGIN:VEVENT',
      'UID:thrice-daily@thrice.local', 'DTSTAMP:' + stamp, 'DTSTART:' + start, 'DURATION:PT5M',
      'RRULE:FREQ=DAILY', 'SUMMARY:Word Jar: did you use one of your words today?',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Word Jar', 'TRIGGER:PT0M', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  }

  /* ---------- meanings, from three free sources ---------- */
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…' };
  const plain = html => clean(String(html == null ? '' : html)
    .replace(/<(style|script|math)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, d, x, n) => {
      const code = d ? +d : x ? parseInt(x, 16) : 0;
      return code ? (code < 0x110000 ? String.fromCodePoint(code) : '') : NAMED[String(n).toLowerCase()] || all;
    }));

  // A card needs a line or two, not a paragraph.
  function short(text, max) {
    max = max || 190;
    const t = clean(text);
    if (t.length <= max) return t;
    const end = t.slice(0, max).search(/[.!?] (?=[A-Z][^.]*$)/);
    if (end > 50) return t.slice(0, end + 1);
    return t.slice(0, max).replace(/[\s,;:]+\S*$/, '') + '…';
  }

  const ENOUGH = 5;    // keep looking until there are this many meanings
  const MOST = 8;      // and never offer more than this
  // "Moat: a surname" helps nobody.
  const NOISE = /\b(surname|given name)\b|^ISO 639|^alternative (letter-case|spelling|form)/i;

  // Wiktionary: { en: [{ partOfSpeech, definitions: [{ definition: html }] }] }
  function readWiktionary(json) {
    const out = [];
    ((json && json.en) || []).forEach(e => (e.definitions || [])
      .map(d => ({ text: short(plain(d.definition)), kind: clean(e.partOfSpeech).toLowerCase(), source: 'Wiktionary' }))
      .filter(m => m.text && !NOISE.test(m.text)).slice(0, 6).forEach(m => out.push(m)));
    return out;
  }

  // dictionaryapi.dev: an older copy of Wiktionary, but it has the pronunciation.
  function readDictionary(json) {
    const out = { meanings: [], phonetic: '' };
    (Array.isArray(json) ? json : []).forEach(entry => {
      out.phonetic = out.phonetic || entry.phonetic || '';
      (entry.phonetics || []).forEach(p => {
        out.phonetic = out.phonetic || p.text || '';
      });
      (entry.meanings || []).forEach(m => (m.definitions || []).slice(0, 3).forEach(d => {
        if (clean(d.definition)) out.meanings.push({ text: short(d.definition), kind: m.partOfSpeech || '', source: 'Wiktionary' });
      }));
    });
    return out;
  }

  // Search results are full of films and bands, so with `term` given only
  // titles that are really that term get through.
  function readWikipedia(json, term) {
    const pages = Object.values((json && json.query && json.query.pages) || {});
    const words = s => clean(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ');
    const same = (a, b) => a === b || (Math.min(a.length, b.length) > 4 && a.slice(0, -2) === b.slice(0, a.length - 2));
    const fits = title => {
      if (!term) return true;
      if (/\(.*(film|band|album|song|novel|series|book|game|magazine|company|character)\)/i.test(title)) return false;
      const t = words(term), p = words(title.replace(/\(.*\)/, ''));
      return p.length === t.length && t.every((x, i) => same(x, p[i]));
    };
    return pages
      .filter(p => p.extract && !(p.pageprops && 'disambiguation' in p.pageprops) && fits(p.title))
      .sort((a, b) => (a.index || 0) - (b.index || 0)).slice(0, 4)
      .map(p => ({ text: short(clean(p.extract).replace(/ \((?:UK|US|[;:,\s])*\)/g, '')), kind: p.title, source: 'Wikipedia' }));
  }

  // People look up words they met at work or online, so that sense goes first.
  const WORK = /\b(business\w*|compan(y|ies)|customers?|markets?|marketing|products?|software|comput(ers?|ing)|programming|data|networks?|startups?|financ\w+|invest\w*|organi[sz]ations?|projects?|management|performance|LLMs?)\b/i;
  function rankMeanings(dictionary, wiki) {
    const bag = s => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || [s.toLowerCase()]);
    const list = [], bags = [];
    dictionary.concat(wiki).forEach(m => {
      const b = bag(m.text);   // the same meaning in nearly the same words counts once
      const twin = bags.some(o => { const both = [...b].filter(x => o.has(x)).length; return both / (b.size + o.size - both) > 0.6; });
      if (!twin) { list.push(m); bags.push(b); }
    });
    // A title like "Serendipity (software)" is a product with that name, so it waits.
    const work = m => WORK.test(m.text) && !/\(/.test(m.kind);
    return list.filter(work).concat(list.filter(m => !work(m))).slice(0, MOST);
  }

  // Wiktionary treats Moat, moat and MOAT as different pages. Phones add the
  // capital by themselves, so only an all-capitals word is trusted as typed.
  function spellings(term) {
    const t = clean(term), low = t.toLowerCase();
    if (/^[^a-z]*[A-Z][^a-z]*[A-Z][^a-z]*$/.test(t)) return [t, low];
    const first = low.charAt(0).toUpperCase() + low.slice(1);
    return [...new Set([low, t, /^[a-z]{2,5}$/.test(low) ? low.toUpperCase() : low, first])];
  }

  const api = { TARGET, CHECK_DAYS, ACTIVE, HUES, dayKey, addDays, clean, newState, status, find, addWord, parseList, parseShared,
    learn, usedOn, needsSentence, logUse, logPair, removeUse, answerCheck, isFading, lineup, today, search, pairing, outlook, dare, gist, quiz, normalise, merge, reminders, calendarFile,
    plain, short, readWiktionary, readDictionary, readWikipedia, rankMeanings, spellings, ENOUGH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Core = api;
})(this);
