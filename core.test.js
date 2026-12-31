// Run with: node --test
const test = require('node:test');
const assert = require('node:assert');
const C = require('./core.js');
const Jar = require('./jar.js');

const D = n => new Date(2027, 0, n, 10);
const learned = (s, term, day) => {
  const { word } = C.addWord(s, term, '', D(day));
  C.learn(word, { meaning: 'm' }, D(day));
  return word;
};
const fill = (w, days) => days.map(n => C.logUse(w, 'x', D(n)));

test('a card fills over three uses, and only the third needs a sentence', () => {
  const s = C.newState();
  const { word } = C.addWord(s, ' Idempotent ', 'standup', D(1));
  assert.equal(C.status(word), 'waiting');
  assert.equal(C.logUse(word, 'x', D(1)).error, 'meaning');
  C.learn(word, { meaning: 'm' }, D(1));
  assert.equal(C.status(word), 'inplay');
  assert.equal(C.logUse(word, '', D(1)).owned, false);
  assert.equal(C.logUse(word, '', D(2)).owned, false);
  assert.equal(C.logUse(word, '  ', D(3)).error, 'sentence');
  assert.equal(word.uses.length, 2);
  assert.equal(C.logUse(word, 'x', D(3)).owned, true);
  assert.equal(C.status(word), 'owned');
  assert.equal(word.checkOn, '2027-01-10');
});

test('one use per day counts', () => {
  const w = learned(C.newState(), 'moat', 1);
  C.logUse(w, '', D(1));
  assert.equal(C.logUse(w, '', D(1)).error, 'day');
  C.removeUse(w, 0);
  assert.equal(C.logUse(w, '', D(1)).error, undefined);
});

test('duplicates are caught whatever the case', () => {
  const s = C.newState();
  C.addWord(s, 'Moat');
  assert.equal(C.addWord(s, 'moat ').existed, true);
  assert.equal(s.words.length, 1);
});

test('full cards fade later each time, and a miss needs one fresh use', () => {
  const s = C.newState();
  const w = learned(s, 'moat', 1);
  fill(w, [1, 2, 3]);
  assert.equal(C.isFading(w, D(9)), false);
  assert.equal(C.isFading(w, D(10)), true);
  assert.equal(C.lineup(s, D(10)).deck[0], w);
  C.answerCheck(w, true, D(10));
  assert.equal(w.checkOn, '2027-02-09');
  C.answerCheck(w, false, D(11));
  assert.equal(C.status(w), 'inplay');
  assert.equal(C.isFading(w, D(11)), false);
  assert.equal(C.logUse(w, '', D(11)).owned, true);
});

test('every word being filled up is in line, and used ones go last', () => {
  const s = C.newState();
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((t, i) => learned(s, t, i + 1));
  assert.deepEqual(C.lineup(s, D(5)).deck, [a, b, c, d]);
  C.logUse(b, '', D(5));
  assert.deepEqual(C.lineup(s, D(5)).deck, [a, c, d, b], 'used today goes last');
  assert.deepEqual(C.lineup(s, D(6)).deck, [b, a, c, d], 'closest to full goes first');
  // Three words used today, then a fourth is learned: it must not be skipped.
  [a, c, d].forEach(w => C.logUse(w, '', D(5)));
  const { word: e } = C.addWord(s, 'at harness', '', D(5));
  assert.equal(C.lineup(s, D(5)).deck[0], e, 'just caught, no meaning yet');
  C.learn(e, { meaning: 'typed by hand' }, D(5));
  assert.deepEqual(C.lineup(s, D(5)).fresh, [e]);
  assert.match(C.reminders(s, D(5), 1)[0].title, /at harness/);
});

test('today shows only words added or used today', () => {
  const s = C.newState();
  const [old, used, last] = ['old', 'used', 'last'].map(t => learned(s, t, 1));
  C.addWord(s, 'no meaning', '', D(1));
  assert.deepEqual(C.today(s, D(5)), [], 'nothing done yet today');
  C.logUse(used, '', D(5));
  C.logUse(last, '', D(3)); C.logUse(last, '', D(4)); C.logUse(last, 'the last one', D(5));
  const fresh = C.addWord(s, 'fresh', '', D(5)).word;
  assert.deepEqual(C.today(s, D(5)), [fresh, used, last], 'a word finished today stays too');
  C.logPair(old, used, '', D(5));
  assert.deepEqual(C.today(s, D(5)), [old, fresh, used, last], 'a Two in one use counts, and old can still be used alone');
  C.removeUse(old, 0);
  assert.ok(!C.today(s, D(5)).includes(old));
  assert.deepEqual(C.today(s, D(6)), [], 'a new day starts empty');
  assert.equal(C.pairing(s, D(6)).free.length, 2, 'and Two in one still has every word');
});
test('a pasted list comes in a few at a time, but never stops', () => {
  const s = C.newState();
  const a = learned(s, 'a', 1);
  ['p', 'q', 'r'].forEach(t => { C.addWord(s, t, '', D(1)).word.listed = true; });
  const names = n => C.lineup(s, D(n)).deck.map(w => w.term).join('');
  assert.equal(names(1), 'apq');
  assert.equal(C.lineup(s, D(1)).fresh[0], a);
  ['b', 'c'].forEach(t => learned(s, t, 1));
  assert.equal(names(1), 'abc', 'enough for today');
  assert.equal(names(2), 'abcp', 'one more the next day');
  C.addWord(s, 'z', '', D(2));
  assert.equal(names(2), 'abcz', 'a word caught by hand always shows');
});

test('the dare holds all day and matches how full the card is', () => {
  const w = learned(C.newState(), 'moat', 1);
  assert.equal(C.dare(w, D(1)), C.dare(w, D(1)));
  C.logUse(w, '', D(1));
  assert.match(C.dare(w, D(2)), /^Two more/);
});

test('search finds the word itself first, then its meaning, then what was said', () => {
  const s = C.newState();
  const add = (term, meaning) => { const { word } = C.addWord(s, term, '', D(1)); C.learn(word, { meaning }, D(1)); return word; };
  const moat = add('Moat', 'what protects a business'), biz = add('business case', 'a reason to spend'), churn = add('churn', 'customers leaving');
  C.logUse(churn, 'Our business has churn', D(2));
  assert.deepEqual(C.search(s.words, ' BUSINESS ', true), [biz, moat, churn]);
  assert.deepEqual(C.search(s.words, 'business'), [biz, moat], 'sentences only when asked');
  assert.deepEqual(C.search(s.words, 'zzz', true), []);
  assert.deepEqual(C.search(s.words, '  '), s.words);
});

test('any two words can pair while one of them has not paired today', () => {
  const s = C.newState();
  const add = term => { const { word } = C.addWord(s, term, '', D(1)); C.learn(word, { meaning: 'm ' + term }, D(1)); return word; };
  const [a, b, c] = ['a', 'b', 'c'].map(add);
  C.addWord(s, 'unlearned', '', D(1));
  assert.deepEqual(C.pairing(s, D(5)), { free: [a, b, c], spent: [], ready: true }, 'only learned words');
  [a, b, c].forEach(w => C.logUse(w, '', D(5)));
  assert.equal(C.pairing(s, D(5)).free.length, 3, 'words already used today can still pair up');
  C.logPair(a, c, '', D(5));
  assert.deepEqual(C.pairing(s, D(5)), { free: [b], spent: [a, c], ready: true });
  assert.equal(C.logPair(a, c, 'x', D(5)).error, 'day', 'neither would fill up');
  assert.deepEqual(C.logPair(a, b, '', D(5)), { filled: [b], owned: [] }, 'a waits for its sentence, b does not need one');
  assert.deepEqual([a, b, c].map(w => w.uses.length), [2, 2, 2], 'a did not count twice');
  assert.equal(C.pairing(s, D(5)).ready, false);
  assert.equal(C.pairing(s, D(6)).free.length, 3);
  C.logUse(a, 'said a', D(6));
  assert.equal(C.pairing(s, D(6)).free.includes(a), false, 'a finished word has nothing left to fill');
});

test('two in one counts for both words or for neither', () => {
  const s = C.newState();
  const add = term => { const { word } = C.addWord(s, term, '', D(1)); C.learn(word, { meaning: 'm' }, D(1)); return word; };
  const a = add('a'), b = add('b');
  assert.deepEqual(C.logPair(a, b, '', D(2)), { filled: [a, b], owned: [] });
  assert.deepEqual([a.uses.length, b.uses.length], [1, 1]);
  assert.equal(C.logPair(a, b, '', D(2)).error, 'day');
  assert.deepEqual([a.uses.length, b.uses.length], [1, 1], 'one pair a day');
  assert.deepEqual(C.logUse(a, '', D(2)), { owned: false }, 'and once on its own the same day');
  assert.equal(C.logUse(a, 'x', D(2)).error, 'day');
  assert.deepEqual(C.normalise(JSON.parse(JSON.stringify(s))), s, 'a backup keeps which uses were pairs');
  assert.equal(C.logPair(a, b, '  ', D(4)).error, 'sentence', 'a third use needs the sentence');
  assert.deepEqual([a.uses.length, b.uses.length], [2, 1]);
  assert.deepEqual(C.logPair(a, b, 'a with b', D(4)).owned, [a]);
  assert.deepEqual([a, b].map(w => w.uses[w.uses.length - 1].sentence), ['a with b', 'a with b']);
  assert.equal(C.logPair(a, b, 'x', D(5)).error, 'state', 'a finished word is not in play');
  assert.equal(C.logPair(b, b, 'x', D(5)).error, 'state');
});

test('the outlook says when each feature will show up', () => {
  const s = C.newState();
  let o = C.outlook(s, D(1));
  assert.deepEqual([o.use, o.pair, o.owned, o.nextFull, o.firstFade, o.nextFade], [[], '', 0, '', '', null]);
  const { word: a } = C.addWord(s, 'a', '', D(1));
  assert.equal(C.outlook(s, D(1)).nextFull, C.dayKey(D(3)), 'three uses on three days');
  C.learn(a, { meaning: 'ma' }, D(1));
  assert.equal(C.outlook(s, D(1)).nextFull, C.dayKey(D(3)));
  C.logUse(a, '', D(1));
  o = C.outlook(s, D(1));
  assert.deepEqual([o.nextFull, o.firstFade, o.usedToday, o.use], [C.dayKey(D(3)), C.dayKey(D(10)), true, []]);
  assert.equal(C.outlook(s, D(5)).nextFull, C.dayKey(D(6)), 'a skipped day moves it');
  const { word: b } = C.addWord(s, 'b', '', D(5));
  C.learn(b, { meaning: 'mb' }, D(5));
  assert.equal(C.outlook(s, D(5)).pair, 'now');
  assert.equal(C.outlook(s, D(5)).nextFull, C.dayKey(D(5)), 'one use alone and one with b fill a today');
  C.logUse(a, '', D(5)); C.logUse(b, '', D(5));
  assert.equal(C.outlook(s, D(5)).pair, 'now', 'both used today, and still ready');
  C.removeUse(a, 1);
  C.logPair(a, b, '', D(5));
  assert.equal(C.outlook(s, D(5)).pair, 'tomorrow');
  assert.equal(C.outlook(s, D(5)).nextFull, C.dayKey(D(5)), 'a can still be used on its own');
  C.logUse(a, 'said a', D(7));
  o = C.outlook(s, D(7));
  assert.deepEqual([o.owned, o.nextFade, o.fading, o.pair], [1, a, [], '']);
  assert.deepEqual(C.outlook(s, D(14)).fading, [a]);
  // What it promises is what happens.
  assert.equal(C.dayKey(D(14)), a.checkOn);
});

test('there is one reminder every day, and it names a word when one is left', () => {
  const s = C.newState();
  const w = learned(s, 'moat', 1);
  const list = C.reminders(s, D(1), 3);          // D is 10:00, reminders are at 20:30
  assert.equal(list.length, 3);
  assert.match(list[0].title, /moat/);
  assert.equal(list[0].id, w.id, 'a tap opens that word');
  assert.deepEqual([list[0].at.getDate(), list[0].at.getHours(), list[0].at.getMinutes()], [1, 20, 30]);
  C.logUse(w, '', D(1));
  const after = C.reminders(s, D(1), 3);
  assert.equal(after.length, 3, 'a day with every word used is not silent');
  assert.match(after[0].title, /used all your words/);
  assert.match(after[1].title, /moat/);
  s.settings.remindAt = '09:00';
  assert.equal(C.reminders(s, D(5), 3)[0].at.getDate(), 6, 'the time has passed today');
  fill(w, [2, 3]);
  assert.match(C.reminders(s, D(10), 2)[0].title, /still know/);
  assert.match(C.reminders(C.newState(), D(5), 2)[0].title, /new word/);
});

test('guessing offers one right meaning and two others, without naming the word', () => {
  const s = C.newState();
  const add = (term, meaning) => { const { word } = C.addWord(s, term, '', D(1)); C.learn(word, { meaning }, D(1)); return word; };
  const moat = add('moat', 'A moat is a deep ditch. Moats protect castles.');
  assert.equal(C.quiz(s, moat, D(1)), null, 'too few words');
  add('churn', 'Customers leaving a company.');
  add('copy', 'Customers leaving a company.');
  assert.equal(C.quiz(s, moat, D(1)), null, 'the same meaning twice is no choice');
  add('serendipity', 'Serendipity is a happy accident; a serendipitous find.');
  const list = C.quiz(s, moat, D(1));
  assert.equal(list.length, 3);
  assert.deepEqual(list.filter(x => x.right).map(x => x.text), ['A ___ is a deep ditch. ___ protect castles.']);
  assert.ok(list.some(x => x.text === '___ is a happy accident; a ___ find.'));
  assert.deepEqual(C.quiz(s, moat, D(1)), list, 'redrawing does not reshuffle');
  const spots = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => C.quiz(s, moat, D(n)).findIndex(x => x.right)));
  assert.ok(spots.size > 1, 'the right one moves around');
});

test('balls settle inside the jar without overlapping, few or many', () => {
  [1, 7, 40, 80, 150].forEach(n => {
    const r = Jar.radius(n), balls = Array.from({ length: n }, () => ({ r }));
    balls.forEach(Jar.above);
    Jar.settle(balls);
    balls.forEach(b => {
      assert.ok(b.x >= Jar.LEFT + r - 1 && b.x <= Jar.RIGHT - r + 1 && b.y <= Jar.FLOOR - r + 1, `${n}: outside`);
      assert.ok(b.y > 20, `${n}: stuck at the top (${b.y})`);
    });
    let worst = 0;
    balls.forEach((a, i) => balls.slice(i + 1).forEach(b => { worst = Math.max(worst, 2 * r - Math.hypot(a.x - b.x, a.y - b.y)); }));
    assert.ok(worst < r * 0.3, `${n}: overlap ${worst.toFixed(1)} of ${r.toFixed(1)}`);
  });
});

test('a pasted notes list is cleaned up', () => {
  assert.deepEqual(C.parseList('- idempotent\n2. moat: heard on a podcast\n\n• north star metric\nclean-up - tidy'), [
    { term: 'idempotent', heard: '' }, { term: 'moat', heard: 'heard on a podcast' },
    { term: 'north star metric', heard: '' }, { term: 'clean-up', heard: 'tidy' }]);
});

test('shared text: short is the word, long is the context', () => {
  assert.deepEqual(C.parseShared('', '"idempotent"\n https://www.linkedin.com/x', ''), { term: 'idempotent', heard: 'linkedin.com' });
  const long = C.parseShared('', 'We need every retry to be idempotent before launch', '');
  assert.equal(long.term, '');
  assert.match(long.heard, /retry/);
});

test('backup survives a round trip and merges without loss', () => {
  const s = C.newState();
  const w = learned(s, 'moat', 1);
  C.logUse(w, '', D(1));
  const back = C.normalise(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(back, s, 'a use without a sentence is kept');
  const other = C.newState();
  C.addWord(other, 'Moat'); C.addWord(other, 'churn');
  assert.deepEqual(C.merge(other, back), { added: 0, updated: 1 });
  assert.equal(other.words.length, 2);
  assert.throws(() => C.normalise({ hello: 1 }));
});

test('words saved by the first version carry over', () => {
  const s = C.normalise({ version: 1, settings: { limit: 5, oncePerDay: false, remindAt: '07:15' }, words: [
    { id: 'a1', term: 'churn', heard: 'LinkedIn', added: '2027-01-01', meaning: 'm', own: 'people leaving', plan: 'At work',
      learned: '2027-01-02', target: 3, uses: [{ day: '2027-01-03', sentence: 'Our churn is high', where: 'At work' }], checkStage: 0, checkOn: '' },
    { id: 'a2', term: 'moat' }] });
  assert.deepEqual(s.settings, { remindAt: '07:15', remindOn: false });
  assert.equal(s.words[0].own, 'people leaving');
  assert.deepEqual(s.words[0].uses, [{ day: '2027-01-03', sentence: 'Our churn is high', where: 'At work' }]);
  assert.deepEqual(s.words.map(w => w.hue), [0, 1]);
  assert.deepEqual(s.words.map(C.status), ['inplay', 'waiting']);
});

test('Wiktionary markup becomes plain text and empty lines go', () => {
  const list = C.readWiktionary({ en: [{ partOfSpeech: 'Noun', definitions: [
    { definition: '' }, { definition: '<style>.a{b:c}</style>A <a href="x">deep</a> ditch &amp; wall&#46;' }] }] });
  assert.deepEqual(list, [{ text: 'A deep ditch & wall.', kind: 'noun', source: 'Wiktionary' }]);
  assert.deepEqual(C.readWiktionary(null), []);
});

test('the work meaning comes first', () => {
  const m = text => ({ text, kind: 'noun', source: 'Wiktionary' });
  assert.deepEqual(C.rankMeanings([m('A deep ditch.'), m('What protects a business.')], [m('A deep ditch.')]).map(x => x.text),
    ['What protects a business.', 'A deep ditch.']);
});

test('unrelated Wikipedia results are dropped', () => {
  const titles = (term, ...t) => C.readWikipedia({ query: { pages: Object.fromEntries(t.map((title, index) =>
    [index, { title, index, extract: 'About ' + title }])) } }, term).map(m => m.kind);
  assert.deepEqual(titles('north star metric', 'TVF Pitchers', 'Metric (band)', 'Metric prefix'), []);
  assert.deepEqual(titles('idempotent', 'Idempotence', 'Idempotent matrix'), ['Idempotence']);
  assert.deepEqual(titles('serendipity', 'Serendipity', 'Serendipity (film)', 'Serendipity 3'), ['Serendipity']);
});

test('long meanings are cut at a sentence or a word', () => {
  const first = 'This opening sentence is comfortably longer than fifty letters. ';
  assert.equal(C.short(first + 'Second part goes on '.repeat(12)), first.trim());
  const cut = C.short('word '.repeat(80));
  assert.ok(cut.length <= 191 && cut.endsWith('word…'));
});

test('spellings to try', () => {
  assert.equal(C.spellings('Moat')[0], 'moat', 'a phone adds the capital, so it is not trusted');
  assert.deepEqual(C.spellings('Moat'), ['moat', 'Moat', 'MOAT']);
  assert.deepEqual(C.spellings('RAG'), ['RAG', 'rag']);
  assert.deepEqual(C.spellings('kpi'), ['kpi', 'KPI', 'Kpi']);
  assert.deepEqual(C.spellings('Idempotent'), ['idempotent', 'Idempotent']);
});

test('a product with the same name does not jump the queue', () => {
  const list = C.rankMeanings([{ text: 'A happy accident.', kind: 'noun', source: 'Wiktionary' }],
    [{ text: 'Serendipity is blog software.', kind: 'Serendipity (software)', source: 'Wikipedia' }]);
  assert.equal(list[0].text, 'A happy accident.');
  assert.equal(list.length, 2);
});

test('surnames are not meanings', () => {
  assert.deepEqual(C.readWiktionary({ en: [{ partOfSpeech: 'Proper noun', definitions: [{ definition: 'A <a>surname</a>.' }] }] }), []);
});

test('plenty of meanings are offered, and near copies count once', () => {
  const m = text => ({ text, kind: 'noun', source: 'Wiktionary' });
  const many = ['ditch', 'crater', 'cyclone', 'business', 'garden', 'music', 'boat', 'river', 'stone'].map(x => m(`Something about ${x}.`));
  assert.equal(C.rankMeanings(many.slice(0, 6), []).length, 6);
  assert.equal(C.rankMeanings(many, []).length, 8);
  assert.equal(C.rankMeanings([m('A deep wide ditch around a castle.')], [m('A deep, wide ditch dug around a castle')]).length, 1);
  assert.equal(C.rankMeanings([m('Only one.')], []).length, 1);
});
