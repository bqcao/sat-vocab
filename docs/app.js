'use strict';
{
// ---------- small helpers ----------
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const low = s => s.toLowerCase();
const dk = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const add = (k, n) => { const [y, m, d] = k.split('-').map(Number); return dk(new Date(y, m - 1, d + n)); };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const plural = (n, w) => n.toLocaleString('en-US') + ' ' + w + (n === 1 ? '' : 's');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const DATE = /^\d{4}-\d\d-\d\d$/;

const POS = {'v.':'verb','n.':'noun','adj.':'adjective','adv.':'adverb'};
const IV = [0, 1, 3, 7, 14, 30];                       // days until a word at each level comes back
const LEVELS = ['start over','tomorrow','3 days','1 week','2 weeks','1 month'];
const PERS = [5, 10, 15, 20, 30];
const KEY = 'satvocab.v2', SKEY = 'satvocab.session.v2';
const PLAY = ['flash', 'learn', 'quiz'];
const QT = {def:'What does this word mean?', word:'Which word has this meaning?', ctx:'Which word best completes the sentence?', syn:'Which word is closest in meaning?'};
const IC = {
  say:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18.2 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  star:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>',
  undo:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  x:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>'
};

// ---------- state ----------
let WORDS = [], BY = {}, ORDER = [], BYPOS = {};
let P = {};                                // word id -> {b level, due, f first studied, r right, w wrong, s starred, m last missed}
let S = {per: 10, days: {}, prefs: {}};    // settings, answers per day, remembered setup choices
let view = 'home', sess = null, undoStack = [];
let wq = '', wf = 'all', wopen = null, wshow = 100, confirmReset = false, updated = false, lTimer = null;

const clean = v => ({b: Math.max(0, Math.min(5, Math.floor(+v.b) || 0)), due: DATE.test(v.due) ? v.due : '', f: DATE.test(v.f) ? v.f : '',
  r: Math.max(0, Math.floor(+v.r) || 0), w: Math.max(0, Math.floor(+v.w) || 0), s: !!v.s, m: DATE.test(v.m) ? v.m : ''});
function readData(j) {
  const p = {}, days = {};
  if (j && typeof j.P === 'object' && j.P) for (const [id, v] of Object.entries(j.P)) if (v && typeof v === 'object') p[id] = clean(v);
  const s = (j && j.S) || {};
  if (s.days && typeof s.days === 'object') for (const [k, n] of Object.entries(s.days)) if (DATE.test(k) && +n > 0) days[k] = Math.floor(+n);
  return {P: p, S: {per: PERS.includes(+s.per) ? +s.per : 10, days, prefs: s.prefs && typeof s.prefs === 'object' ? s.prefs : {}}};
}
function load() { try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j) ({P, S} = readData(j)); } catch (e) {} }
function save() { try { localStorage.setItem(KEY, JSON.stringify({v: 2, P, S})); } catch (e) { toast("Couldn't save your progress: this phone's storage is full."); } }
function saveSess() { try { localStorage.setItem(SKEY, JSON.stringify({view, sess})); } catch (e) {} }

const seen = id => !!(P[id] && P[id].f);
const status = id => !seen(id) ? 'new' : P[id].b >= 4 ? 'mastered' : 'learning';
const trouble = id => { const e = P[id]; return !!(e && e.m && e.b < 3); };
const starred = id => !!(P[id] && P[id].s);
const idsWhere = f => WORDS.filter(x => f(x.id)).map(x => x.id);
const seenCount = () => WORDS.reduce((n, x) => n + (seen(x.id) ? 1 : 0), 0);
const newToday = () => { const t = dk(); return WORDS.reduce((n, x) => n + (P[x.id] && P[x.id].f === t ? 1 : 0), 0); };
const newLeft = () => Math.min(Math.max(0, S.per - newToday()), WORDS.length - seenCount());
function dueIds() {
  const t = dk();
  return WORDS.filter(x => { const e = P[x.id]; return e && e.f && e.due && e.due <= t; })
    .sort((a, b) => { const A = P[a.id], B = P[b.id]; return A.due < B.due ? -1 : A.due > B.due ? 1 : A.b - B.b; }).map(x => x.id);
}
const freshIds = n => { const out = []; for (const x of ORDER) { if (out.length >= n) break; if (!seen(x.id)) out.push(x.id); } return out; };
function streak() { let n = 0, k = dk(); if (!(S.days[k] > 0)) k = add(k, -1); while (S.days[k] > 0) { n++; k = add(k, -1); } return n; }
function bump(n) { const t = dk(); S.days[t] = Math.max(0, (S.days[t] || 0) + n); const cut = add(t, -120); for (const k in S.days) if (k < cut) delete S.days[k]; }
const blank = () => ({b: 0, due: '', f: '', r: 0, w: 0, s: false, m: ''});

// a word moves up a level only when it is new or due; reviewing it early doesn't skip it ahead
function promote(e, t, wasNew) { if (wasNew || !e.due || e.due <= t) { e.b = Math.min(e.b + 1, 5); e.due = add(t, IV[e.b]); } }
function recFlash(id, ok) {
  const t = dk(), e = {...blank(), ...P[id]}, wasNew = !e.f;
  if (wasNew) e.f = t;
  if (ok) { promote(e, t, wasNew); e.r++; } else { e.b = 0; e.due = t; e.w++; e.m = t; }
  P[id] = e; bump(1); save();
}
function recLearned(id, misses) {
  const t = dk(), e = {...blank(), ...P[id]}, wasNew = !e.f;
  if (wasNew) e.f = t;
  if (misses) { e.b = 1; e.due = add(t, 1); e.w++; e.m = t; } else { promote(e, t, wasNew); e.r++; e.m = ''; }
  P[id] = e; save();
}
function recQuiz(id, ok) {
  const t = dk();
  bump(1);
  if (ok) { if (P[id]) P[id] = {...P[id], r: P[id].r + 1}; }
  else { const e = {...blank(), ...P[id]}; e.w++; e.m = t; if (e.f) { e.b = 0; e.due = t; } P[id] = e; }
  save();
}

// ---------- questions ----------
function similar(x, y) {
  if (x.id === y.id || x.ls.includes(y.id) || y.ls.includes(x.id)) return true;
  return y.ls.some(s => x.ls.includes(s));
}
function sample(pool, n, ok) {
  const out = [], tried = new Set();
  while (out.length < n && tried.size < pool.length) {
    const y = pool[Math.floor(Math.random() * pool.length)];
    if (tried.has(y.id)) continue;
    tried.add(y.id);
    if (ok(y)) out.push(y.id);
  }
  return out;
}
function distract(x, n, extra = () => true) {
  const ok = y => !similar(x, y) && extra(y);
  let out = sample(BYPOS[x.p] || [], n, ok);
  if (out.length < n) out = out.concat(sample(WORDS, n - out.length, y => !out.includes(y.id) && ok(y)));
  return out;
}
function makeQ(id, ty) {
  const x = BY[id];
  if (ty === 'syn') {
    const c = x.s.filter(s => !/\s/.test(s) && low(s) !== x.id);
    if (c.length) {
      const syn = c[Math.floor(Math.random() * c.length)], ls = low(syn), re = new RegExp('\\b' + reEsc(ls) + '\\b', 'i');
      return {id, ty, syn, opts: shuffle([id, ...distract(x, 3, y => y.id !== ls && !y.ls.includes(ls) && !re.test(y.d))]), pick: null};
    }
    ty = 'word';
  }
  if (ty === 'ctx' && !/\*[^*]+\*/.test(x.e)) ty = 'word';
  return {id, ty, opts: shuffle([id, ...distract(x, 3)]), pick: null};
}
const marked = x => esc(x.e).replace(/\*(.+?)\*/, '<mark>$1</mark>');
const plain = x => x.e.replace(/\*/g, '');
function qHTML(q) {
  const x = BY[q.id], done = q.pick !== null, isWord = q.ty !== 'def';
  const prompt =
    q.ty === 'def' ? `<p class="qw" style="--n:${x.w.length}">${esc(x.w)}</p><p class="pos">${POS[x.p] || ''}</p>`
    : q.ty === 'word' ? `<p class="qd">${esc(x.d)}</p><p class="pos">${POS[x.p] || ''}</p>`
    : q.ty === 'syn' ? `<p class="qd">Closest in meaning to <span class="synw">${esc(q.syn)}</span></p>`
    : `<p class="qs">${esc(x.e).replace(/\*(.+?)\*/, '<span class="blank" role="img" aria-label="blank"></span>')}</p><p class="qnote">The sentence may need a form of the word, such as -s or -ed.</p>`;
  const opts = q.opts.map((id, k) => {
    const o = BY[id], cls = !done ? '' : id === q.id ? ' ok' : k === q.pick ? ' no' : ' dim';
    return `<button class="opt${isWord ? ' w' : ''}${cls}" data-act="pick" data-k="${k}"${done ? ' aria-disabled="true"' : ''}><span class="ol">${'ABCD'[k]}</span><span>${esc(isWord ? o.w : o.d)}</span></button>`;
  }).join('');
  return `<div class="qcard"><p class="qk">${QT[q.ty]}</p>${prompt}</div><div class="opts">${opts}</div>`;
}
function fbHTML(q) {
  const x = BY[q.id], ok = q.opts[q.pick] === q.id, o = BY[q.opts[q.pick]];
  let s = ok ? '<b>Correct.</b> ' : '<b>Not quite.</b> ' + (q.ty === 'def' ? `That is the meaning of <i>${esc(o.w)}</i>. ` : `<i>${esc(o.w)}</i> means ${esc(o.d)}. `);
  s += `<i>${esc(x.w)}</i> means ${esc(x.d)}.`;
  if (!ok) s += `<span class="fbex">${marked(x)}</span>`;
  return `<p class="fb">${s}</p>`;
}

// ---------- word pools ----------
function pool(src) {
  if (src === 'trouble') return shuffle(idsWhere(trouble));
  if (src === 'star') return shuffle(idsWhere(starred));
  if (src === 'studied') return shuffle(idsWhere(seen));
  if (src === 'new') return freshIds(WORDS.length);
  return shuffle(WORDS.map(x => x.id));
}
const poolSize = src => src === 'new' ? WORDS.length - seenCount() : src === 'all' ? WORDS.length : pool(src).length;

// ---------- flashcards ----------
function interleave(a, b) { const out = []; let i = 0, j = 0; while (i < a.length || j < b.length) { if (i < a.length) out.push(a[i++]); if (i < a.length) out.push(a[i++]); if (j < b.length) out.push(b[j++]); } return out; }
function startFlash(deck, {count = 0, front = 'word', extra = 0} = {}) {
  let q;
  if (deck === 'today') q = interleave(dueIds(), freshIds(newLeft() + extra));
  else { q = pool(deck); if (count > 0) q = q.slice(0, count); }
  if (!q.length) { toast('There are no cards in that set yet.'); return; }
  sess = {mode: 'flash', deck, front, q, i: 0, flip: false, done: 0, first: 0, met: [], missed: [], day: dk(), end: false};
  undoStack = [];
  go('flash');
}
function flip() {
  const F = sess;
  if (!F || F.mode !== 'flash' || F.flip || F.i >= F.q.length) return;
  F.flip = true;
  const c = $('#card');
  if (c && c.animate && !reduce.matches) {
    c.animate([{transform: 'perspective(900px) rotateY(0)'}, {transform: 'perspective(900px) rotateY(90deg)'}], {duration: 120, easing: 'ease-in'}).finished
      .then(() => { renderFlash(); const n = $('#card'); if (n && n.animate) n.animate([{transform: 'perspective(900px) rotateY(-90deg)'}, {transform: 'perspective(900px) rotateY(0)'}], {duration: 150, easing: 'ease-out'}); }, () => renderFlash());
  } else renderFlash();
}
function answer(ok) {
  const F = sess;
  if (!F || F.mode !== 'flash' || !F.flip || F.i >= F.q.length) return;
  const id = F.q[F.i];
  undoStack.push({id, prev: P[id] ? {...P[id]} : null, snap: JSON.stringify(F), day: dk()});
  if (undoStack.length > 40) undoStack.shift();
  if (!F.met.includes(id)) { F.met.push(id); if (ok) F.first++; }
  if (!ok) { F.q.splice(Math.min(F.i + 4, F.q.length), 0, id); if (!F.missed.includes(id)) F.missed.push(id); }
  recFlash(id, ok);
  F.done++; F.i++; F.flip = false;
  renderFlash(true);
}
function undo() {
  const u = undoStack.pop();
  if (!u || !sess || sess.mode !== 'flash') return;
  if (u.prev) P[u.id] = u.prev; else delete P[u.id];
  if (u.day === dk()) bump(-1);
  save();
  sess = JSON.parse(u.snap); sess.flip = true;
  renderFlash();
}

// ---------- learn ----------
function startLearn(src, size, ids) {
  const list = ids || pool(src).slice(0, size);
  if (!list.length) { toast(src === 'new' ? "You've started every word. Try trouble or studied words." : 'There are no words in that set yet.'); return; }
  const st = {};
  for (const id of list) st[id] = {h: 0, k: 0};
  sess = {mode: 'learn', src: ids ? 'list' : src, size, ids: list, st, q: shuffle(list.slice()), cur: null, end: false};
  learnNext(true);
  go('learn');
}
const learned = () => sess.ids.filter(id => sess.st[id].h >= 2).length;
function learnNext(silent) {
  clearTimeout(lTimer);
  const L = sess;
  while (L.q.length && L.st[L.q[0]].h >= 2) L.q.shift();
  if (!L.q.length) { L.end = true; L.cur = null; } else L.cur = makeQ(L.q.shift(), 'word');
  if (!silent) { renderLearn(); $('#main').scrollTop = 0; }
}
function learnPick(k) {
  const L = sess, q = L.cur;
  if (!q || q.pick !== null || q.opts[k] === undefined) return;
  q.pick = k;
  const ok = q.opts[k] === q.id, st = L.st[q.id];
  bump(1);
  if (ok) {
    st.h++;
    if (st.h >= 2) recLearned(q.id, st.k);
    else L.q.splice(Math.min(L.q.length, 3 + Math.floor(Math.random() * 3)), 0, q.id);
  } else {
    st.k++; st.h = 0;
    L.q.splice(Math.min(L.q.length, 2), 0, q.id);
  }
  save();
  renderLearn();
  if (ok) { lTimer = setTimeout(() => { if (sess && sess.cur === q) learnNext(); }, 900); }
  else { const b = $('#lnext'); if (b) b.focus({preventScroll: true}); }
}

// ---------- quiz ----------
function startQuiz(n, types, from, ids) {
  const list = (ids || pool(from)).slice(0, n);
  if (!list.length) { toast('There are no words in that set yet.'); return; }
  const qs = shuffle(list.map((id, k) => makeQ(id, types[k % types.length])));
  sess = {mode: 'quiz', qs, i: 0, types, from, end: false};
  go('quiz');
}
function quizPick(k) {
  const q = sess.qs[sess.i];
  if (!q || q.pick !== null || q.opts[k] === undefined) return;
  q.pick = k;
  recQuiz(q.id, q.opts[k] === q.id);
  renderQuiz();
  const b = $('#qnext'); if (b) b.focus({preventScroll: true});
}

// ---------- rendering ----------
const boxes = b => `<span class="boxes" role="img" aria-label="${b < 0 ? 'Not started' : 'Level ' + b + ' of 5'}">${[1, 2, 3, 4, 5].map(i => `<i${i <= b ? ' class="on"' : ''}></i>`).join('')}</span>`;
const sayBtn = (text, label) => `<button class="say" data-act="say" data-say="${esc(text)}" aria-label="${esc(label)}">${IC.say}</button>`;
const starBtn = id => { const on = starred(id); return `<button class="tb${on ? ' on' : ''}" data-act="star" data-id="${esc(id)}" aria-pressed="${on}">${IC.star}${on ? 'Starred' : 'Star'}</button>`; };
const pbar = (pct, label, extra = '') => `<div class="pbar"><button class="x" data-act="close" aria-label="Close">${IC.x}</button><div class="track"><i style="width:${pct}%"></i></div><span>${label}</span>${extra}</div>`;

function renderTop() {
  const s = streak();
  $('#sub').textContent = `${plural(WORDS.length, 'word')} · ${seenCount().toLocaleString('en-US')} started` + (s ? ` · ${s}-day streak` : '');
}

function renderHome() {
  const due = dueIds().length, nl = newLeft(), fresh = WORDS.length - seenCount(), btn = $('#h-start');
  $('#h-due').textContent = due;
  $('#h-new').textContent = nl;
  $('#h-date').textContent = new Date().toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
  if (due + nl > 0) {
    btn.textContent = 'Start review'; btn.dataset.act = 'start-today';
    $('#h-note').textContent = due ? 'Words that are due come first, mixed with new ones.' : `${plural(nl, 'new word')} to meet today.`;
  } else if (fresh > 0) {
    btn.textContent = 'Learn 5 extra new words'; btn.dataset.act = 'extra';
    $('#h-note').textContent = "You're done for today. Your next reviews come back tomorrow.";
  } else {
    btn.textContent = 'Take a quiz'; btn.dataset.act = 'go-quiz';
    $('#h-note').textContent = "You've started every word, and nothing is due right now.";
  }
  const live = sess && !sess.end;
  $('#h-resume').hidden = !live;
  if (live) $('#h-resume-text').textContent =
    sess.mode === 'flash' ? `Flashcards: ${plural(sess.q.length - sess.i, 'card')} left`
    : sess.mode === 'learn' ? `Learn: ${learned()} of ${sess.ids.length} words done`
    : `Quiz: question ${Math.min(sess.i + 1, sess.qs.length)} of ${sess.qs.length}`;
}

const val = name => { const i = $(`input[name="${name}"]:checked`); return i ? i.value : null; };
function setRadio(name, v) { const i = $(`input[name="${name}"][value="${v}"]`); if (i && !i.disabled) i.checked = true; }
function labelCounts(name, prefix, counts) {
  for (const [v, txt, n] of counts) {
    const i = $(`input[name="${name}"][value="${v}"]`), small = $('#' + prefix + v);
    if (small) small.textContent = txt;
    i.disabled = n === 0; i.closest('.choice').classList.toggle('off', n === 0);
    if (i.disabled && i.checked) i.checked = false;
  }
  if (!val(name)) { const first = $(`input[name="${name}"]:not(:disabled)`); if (first) first.checked = true; }
}
const countTxt = n => n ? plural(n, 'word') : 'None yet';
function renderFlashSetup() {
  const pr = S.prefs;
  if (pr.fdeck) setRadio('fdeck', pr.fdeck); if (pr.fcount != null) setRadio('fcount', pr.fcount); if (pr.ffront) setRadio('ffront', pr.ffront);
  const due = dueIds().length, nl = newLeft(), tr = idsWhere(trouble).length, st = idsWhere(starred).length, sd = seenCount();
  labelCounts('fdeck', 'fd-', [['today', `${due} due + ${nl} new`, due + nl], ['trouble', tr ? `${plural(tr, 'word')} you missed recently` : 'Words you miss will show up here', tr],
    ['star', st ? plural(st, 'word') : 'Star words on their cards to collect them', st], ['studied', countTxt(sd), sd], ['all', plural(WORDS.length, 'word'), WORDS.length]]);
  if (!val('fdeck')) setRadio('fdeck', 'all');
  $('#fcount-wrap').hidden = val('fdeck') === 'today';
}
function renderLearnSetup() {
  const pr = S.prefs;
  if (pr.lsrc) setRadio('lsrc', pr.lsrc); if (pr.lsize) setRadio('lsize', pr.lsize);
  const fresh = WORDS.length - seenCount(), tr = idsWhere(trouble).length, st = idsWhere(starred).length, sd = seenCount();
  labelCounts('lsrc', 'ls-', [['new', fresh ? `${plural(fresh, 'word')} you haven't studied` : "You've started every word", fresh], ['trouble', tr ? `${plural(tr, 'word')} you missed recently` : 'Words you miss will show up here', tr],
    ['star', st ? plural(st, 'word') : 'Star words on their cards to collect them', st], ['studied', countTxt(sd), sd], ['all', `Random picks from all ${WORDS.length.toLocaleString('en-US')}`, WORDS.length]]);
}
function renderQuizSetup() {
  const pr = S.prefs;
  if (pr.qn) $('#qn').value = $('#qn').textContent = pr.qn;
  if (Array.isArray(pr.qtypes)) for (const c of $$('input[name="qtype"]')) c.checked = pr.qtypes.includes(c.value);
  if (pr.qfrom) setRadio('qfrom', pr.qfrom);
  const tr = idsWhere(trouble).length, st = idsWhere(starred).length, sd = seenCount();
  labelCounts('qfrom', 'qf-', [['all', plural(WORDS.length, 'word'), WORDS.length], ['studied', countTxt(sd), sd], ['trouble', countTxt(tr), tr], ['star', countTxt(st), st]]);
  $('#presets').innerHTML = [5, 10, 20, 30, 50].map(n => `<button class="chip" data-act="preset" data-n="${n}" aria-pressed="${quizN() === n}">${n}</button>`).join('');
  quizCheck();
}
const quizN = () => +$('#qn').textContent || 10;
function setQuizN(n) {
  n = Math.max(1, Math.min(100, n));
  $('#qn').textContent = n;
  for (const c of $$('#presets .chip')) c.setAttribute('aria-pressed', +c.dataset.n === n);
  quizCheck();
}
function quizCheck() {
  const types = $$('input[name="qtype"]:checked').map(c => c.value), from = val('qfrom'), avail = from ? poolSize(from) : 0, n = quizN(), w = $('#qwarn');
  let msg = '';
  if (!types.length) msg = 'Pick at least one question type.';
  else if (!avail) msg = 'There are no words in that set yet.';
  else if (avail < n) msg = `Only ${plural(avail, 'word')} in that set, so the quiz will have ${avail} question${avail === 1 ? '' : 's'}.`;
  w.textContent = msg; w.hidden = !msg;
  $('#qstart').disabled = !types.length || !avail;
}

function renderFlash(enter) {
  const el = $('#v-flash'), F = sess, n = F.q.length, left = n - F.i, had = el.contains(document.activeElement);
  const undoBtn = `<button class="link" data-act="undo"${undoStack.length ? '' : ' disabled'} aria-label="Undo last card">${IC.undo}</button>`;
  let body;
  if (left <= 0) {
    F.end = true;
    const uniq = F.met.length, miss = F.missed.length;
    body = `<article class="card donecard"><header class="ctag"><span>Deck finished</span></header><div class="front"><h2>All done</h2>
      <p>You went through ${plural(uniq, 'word')} and knew ${F.first} of them on the first try.</p>
      <p>${miss ? `${plural(miss, 'word')} tripped you up. They will come back sooner.` : 'No misses this time.'}</p></div></article>
      <div class="acts${miss ? '' : ' one'}">${miss ? `<button class="btn ghost" data-act="learn-missed">Learn the ${miss} missed</button>` : ''}<button class="btn pri" data-act="close-end">Done</button></div>`;
    el.innerHTML = `<div class="study">${pbar(100, 'Done', undoBtn)}${body}</div>`;
    saveSess();
    return;
  }
  const id = F.q[F.i], x = BY[id], e = P[id], isSeen = !!(e && e.f);
  const tag = !isSeen ? 'New word' : e.b === 0 ? (e.f === dk() ? 'Try again' : 'Relearning') : 'Review';
  const head = `<header class="ctag"><span>${tag}</span>${boxes(isSeen ? e.b : -1)}</header>`;
  if (!F.flip) {
    const face = F.front === 'def'
      ? `<p class="fdef">${esc(x.d)}</p><p class="pos">${POS[x.p] || ''}</p>`
      : `<h2 class="hw" style="--n:${x.w.length}">${esc(x.w)}</h2><p class="pos">${POS[x.p] || ''}</p>${sayBtn(x.w, 'Hear ' + x.w)}`;
    body = `<article id="card" class="card fc" data-act="flip">${head}<div class="front">${face}</div><p class="hint">Tap the card to flip it</p></article>
      <div class="acts one"><button class="btn pri" data-act="flip">${F.front === 'def' ? 'Show word' : 'Show meaning'}</button></div>`;
  } else {
    body = `<article id="card" class="card fc back">${head}<div class="bh"><h2 class="hw sm">${esc(x.w)}</h2><span class="pos">${POS[x.p] || ''}</span>${sayBtn(x.w + '. ' + plain(x), 'Hear the word and example')}</div>
      <p class="def">${esc(x.d)}</p><p class="ex">${marked(x)}</p><p class="syn"><b>Similar:</b> ${x.s.map(esc).join(', ')}</p><div class="cardfoot">${starBtn(id)}</div></article>
      <div class="acts"><button class="btn miss" data-act="no">Still learning</button><button class="btn pri" data-act="yes">I knew it</button></div>`;
  }
  el.innerHTML = `<div class="study">${pbar(F.i / n * 100, `${left} left`, undoBtn)}${body}</div>`;
  if (had) { const b = el.querySelector('.acts .pri'); if (b) b.focus({preventScroll: true}); }
  const c = $('#card');
  if (enter && c && c.animate && !reduce.matches) c.animate([{transform: 'translateX(26px)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 180, easing: 'ease-out'});
  saveSess();
}

function renderLearn() {
  const L = sess, el = $('#v-learn'), n = L.ids.length, done = learned();
  if (L.end) {
    const first = L.ids.filter(id => !L.st[id].k).length;
    el.innerHTML = pbar(100, `${done}/${n}`) + `<div class="qcard"><p class="qk">Round finished</p><p class="score">${first}<small> / ${n}</small></p><p class="qnote">${first === n ? 'You knew every word on the first try.' : `right on the first try. The other ${n - first} will come back tomorrow in your review.`}</p></div>
      <h3>This round</h3><ul class="list full">${L.ids.map(id => { const x = BY[id], k = L.st[id].k;
        return `<li><div class="rh"><span class="rw">${esc(x.w)}<span class="pos">${POS[x.p] || ''}</span></span><span class="rtag">${k ? `missed ${k}×` : 'first try'}</span><span class="rd">${esc(x.d)}</span></div></li>`; }).join('')}</ul>
      <div class="acts" style="margin-top:16px"><button class="btn ghost" data-act="close-end">Done</button><button class="btn pri" data-act="learn-again">${L.src === 'list' ? 'Learn new words' : 'Next round'}</button></div>`;
    saveSess();
    return;
  }
  const q = L.cur, answered = q.pick !== null;
  el.innerHTML = pbar(done / n * 100, `${done}/${n}`) +
    `<div class="dots" aria-label="${done} of ${n} words learned">${L.ids.map(id => `<i class="h${Math.min(2, L.st[id].h)}"></i>`).join('')}</div>` +
    qHTML(q) + (answered ? fbHTML(q) + `<div class="acts one"><button class="btn pri" id="lnext" data-act="lnext">Continue</button></div>` : '');
  saveSess();
}

function renderQuiz() {
  const Q = sess, el = $('#v-quiz'), n = Q.qs.length, right = Q.qs.filter(q => q.pick !== null && q.opts[q.pick] === q.id).length;
  if (Q.i >= n) {
    Q.end = true;
    const missed = Q.qs.filter(q => q.opts[q.pick] !== q.id);
    const pct = Math.round(right / n * 100);
    el.innerHTML = pbar(100, 'Done') + `<div class="qcard"><p class="qk">Quiz finished</p><p class="score">${right}<small> / ${n}</small></p><p class="qnote">${pct}% correct.${missed.length ? ' Missed words are now in your trouble words.' : ' You got every question right.'}</p></div>
      ${missed.length ? `<h3>Words to look at again</h3><ul class="list full">${missed.map(q => { const x = BY[q.id];
        return `<li><div class="rh"><span class="rw">${esc(x.w)}<span class="pos">${POS[x.p] || ''}</span></span><span></span><span class="rd">${esc(x.d)}</span></div></li>`; }).join('')}</ul>` : ''}
      <div class="acts" style="margin-top:16px">${missed.length ? `<button class="btn ghost" data-act="retry">Retry the ${missed.length} missed</button>` : `<button class="btn ghost" data-act="close-end">Done</button>`}<button class="btn pri" data-act="new-quiz">New quiz</button></div>`;
    saveSess();
    return;
  }
  const q = Q.qs[Q.i], answered = q.pick !== null;
  el.innerHTML = pbar((Q.i + (answered ? 1 : 0)) / n * 100, `${Q.i + 1} of ${n}`) +
    `<p class="qk" style="margin:0 0 8px">${right} correct so far</p>` + qHTML(q) +
    (answered ? fbHTML(q) + `<div class="acts one"><button class="btn pri" id="qnext" data-act="next">${Q.i + 1 < n ? 'Next question' : 'See results'}</button></div>` : '');
  saveSess();
}

function renderWords() { $('#q').value = wq; renderList(); }
function renderList() {
  const counts = {all: WORDS.length, new: 0, learning: 0, mastered: 0, trouble: 0, star: 0};
  for (const x of WORDS) { counts[status(x.id)]++; if (starred(x.id)) counts.star++; if (trouble(x.id)) counts.trouble++; }
  $('#chips').innerHTML = [['all', 'All'], ['new', 'New'], ['learning', 'Learning'], ['mastered', 'Mastered'], ['trouble', 'Trouble'], ['star', 'Starred']]
    .map(([k, l]) => `<button class="chip" data-act="filt" data-k="${k}" aria-pressed="${wf === k}">${l}<b>${counts[k].toLocaleString('en-US')}</b></button>`).join('');
  const qq = low(wq.trim());
  const rows = WORDS.filter(x => (wf === 'all' || (wf === 'star' ? starred(x.id) : wf === 'trouble' ? trouble(x.id) : status(x.id) === wf)) &&
    (!qq || x.id.includes(qq) || low(x.d).includes(qq) || x.ls.some(s => s.includes(qq))));
  const shown = rows.slice(0, wshow);
  $('#wlist').innerHTML = shown.length ? shown.map(x => {
    const e = P[x.id], o = wopen === x.id;
    return `<li class="${o ? 'open' : ''}"><button class="rh" data-act="row" data-id="${esc(x.id)}" aria-expanded="${o}"><span class="rw">${esc(x.w)}<span class="pos">${POS[x.p] || ''}</span>${starred(x.id) ? IC.star : ''}</span>${boxes(e && e.f ? e.b : -1)}<span class="rd">${esc(x.d)}</span></button>${o ? `<div class="more"><p class="ex">${marked(x)}</p><p class="syn"><b>Similar:</b> ${x.s.map(esc).join(', ')}</p><div class="row-acts">${sayBtn(x.w, 'Hear ' + x.w)}${starBtn(x.id)}</div></div>` : ''}</li>`;
  }).join('') : `<li class="empty">${qq ? 'No words match that search.' : wf === 'star' ? 'Star a word on its card to collect it here.' : wf === 'trouble' ? 'Words you miss will show up here.' : wf === 'mastered' ? 'Words appear here once they reach level 4.' : 'Nothing here yet.'}</li>`;
  const more = $('#wmore');
  more.hidden = rows.length <= wshow;
  more.textContent = `Show more (${(rows.length - wshow).toLocaleString('en-US')} left)`;
}

function renderProgress() {
  const mine = idsWhere(seen), m = mine.filter(id => P[id].b >= 4).length, lv = [0, 0, 0, 0, 0, 0];
  let r = 0, w = 0;
  for (const id of mine) { const e = P[id]; r += e.r; w += e.w; lv[e.b]++; }
  const acc = r + w ? Math.round(r / (r + w) * 100) + '%' : '–';
  $('#p-big').innerHTML = `<b>${m.toLocaleString('en-US')}</b>of ${WORDS.length.toLocaleString('en-US')} words mastered`;
  $('#p-bar').style.width = m / WORDS.length * 100 + '%';
  $('#p-figs').innerHTML = [[(mine.length - m).toLocaleString('en-US'), 'learning'], [streak(), 'day streak'], [acc, 'recall rate']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  const mx = Math.max(1, ...lv);
  $('#p-bars').innerHTML = lv.map((c, b) => `<div class="bar${b === 0 ? ' z' : b >= 4 ? ' m' : ''}"><span>Level ${b} · ${LEVELS[b]}</span><div class="t"><i style="width:${c / mx * 100}%"></i></div><span>${c}</span></div>`).join('');
  const t = dk(), days = [...Array(14)].map((_, k) => add(t, k - 13)), dm = Math.max(1, ...days.map(k => S.days[k] || 0));
  $('#p-cols').innerHTML = days.map(k => { const c = S.days[k] || 0, [y, mo, d] = k.split('-').map(Number);
    return `<div class="col${k === t ? ' today' : ''}"><span>${c || ''}</span><i style="height:${c / dm * 80}%"></i><em>${new Date(y, mo - 1, d).toLocaleDateString('en-US', {weekday: 'narrow'})}</em></div>`; }).join('');
  setRadio('per', S.per);
  $('#p-words').textContent = WORDS.length.toLocaleString('en-US');
  $('#resetbox').innerHTML = confirmReset
    ? `<p>Erase every word's progress and your streak? This can't be undone.</p><div class="acts"><button class="btn ghost" data-act="resetno">Keep progress</button><button class="btn miss" data-act="resetyes">Erase</button></div>`
    : `<div class="acts one"><button class="btn ghost" data-act="reset">Reset all progress</button></div>`;
}

// ---------- navigation ----------
const TAB = {words: 'words', progress: 'progress'};
function go(v) {
  if (!$('#v-' + v)) v = 'home';
  if (PLAY.includes(v) && (!sess || sess.mode !== v)) v = 'home';
  if (updated && !PLAY.includes(v)) { view = v; saveSess(); location.reload(); return; }
  view = v;
  for (const s of $$('main>section')) s.hidden = s.id !== 'v-' + v;
  document.body.classList.toggle('playing', PLAY.includes(v));
  for (const b of $$('nav button')) (TAB[v] || 'home') === b.dataset.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  $('#main').scrollTop = 0;
  render();
  saveSess();
}
function render() {
  renderTop();
  ({home: renderHome, 'flash-setup': renderFlashSetup, 'learn-setup': renderLearnSetup, 'quiz-setup': renderQuizSetup,
    flash: renderFlash, learn: renderLearn, quiz: renderQuiz, words: renderWords, progress: renderProgress})[view]();
}

// ---------- voice ----------
const canSpeak = 'speechSynthesis' in window;
document.documentElement.classList.toggle('novoice', !canSpeak);
function say(text) {
  try { const ss = window.speechSynthesis; ss.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; u.rate = 0.95; ss.speak(u); } catch (e) {}
}

let tt = null;
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 3200); }

// ---------- backup ----------
const toCode = () => 'SATVOCAB1:' + btoa(unescape(encodeURIComponent(JSON.stringify({P, S}))));
function fromCode(code) {
  const m = String(code).trim().match(/^SATVOCAB1:([A-Za-z0-9+/=\s]+)$/);
  if (!m) return null;
  try { return readData(JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/\s/g, '')))))); } catch (e) { return null; }
}

// ---------- events ----------
function act(a, b) {
  const id = b.dataset.id;
  switch (a) {
    case 'start-today': startFlash('today', {front: S.prefs.ffront || 'word'}); break;
    case 'extra': startFlash('today', {extra: 5, front: S.prefs.ffront || 'word'}); break;
    case 'go-quiz': go('quiz-setup'); break;
    case 'resume': if (sess) go(sess.mode); break;
    case 'discard': sess = null; undoStack = []; saveSess(); renderHome(); break;
    case 'start-flash': {
      const deck = val('fdeck'), count = +val('fcount'), front = val('ffront');
      S.prefs = {...S.prefs, fdeck: deck, fcount: count, ffront: front}; save();
      startFlash(deck, {count, front}); break;
    }
    case 'start-learn': {
      const src = val('lsrc'), size = +val('lsize');
      S.prefs = {...S.prefs, lsrc: src, lsize: size}; save();
      startLearn(src, size); break;
    }
    case 'start-quiz': {
      const n = quizN(), types = $$('input[name="qtype"]:checked').map(c => c.value), from = val('qfrom');
      if (!types.length) return;
      S.prefs = {...S.prefs, qn: n, qtypes: types, qfrom: from}; save();
      startQuiz(n, types, from); break;
    }
    case 'qminus': setQuizN(quizN() - (quizN() > 10 ? 5 : 1)); break;
    case 'qplus': setQuizN(quizN() + (quizN() >= 10 ? 5 : 1)); break;
    case 'preset': setQuizN(+b.dataset.n); break;
    case 'flip': flip(); break;
    case 'yes': answer(true); break;
    case 'no': answer(false); break;
    case 'undo': undo(); break;
    case 'say': say(b.dataset.say); break;
    case 'star': {
      const e = {...blank(), ...P[id]}; e.s = !e.s; P[id] = e; save();
      toast(e.s ? `Starred ${BY[id].w}` : `Unstarred ${BY[id].w}`);
      if (view === 'flash') renderFlash(); else { renderList(); const r = $(`#wlist [data-act="star"][data-id="${CSS.escape(id)}"]`); if (r) r.focus({preventScroll: true}); }
      break;
    }
    case 'close': clearTimeout(lTimer); if (sess && sess.end) sess = null; go('home'); break;
    case 'close-end': sess = null; go('home'); break;
    case 'learn-missed': startLearn('list', sess.missed.length, sess.missed.slice()); break;
    case 'lnext': learnNext(); break;
    case 'learn-again': startLearn(sess.src === 'list' ? 'new' : sess.src, sess.size || 10); break;
    case 'pick': if (view === 'learn') learnPick(+b.dataset.k); else if (view === 'quiz') quizPick(+b.dataset.k); break;
    case 'next': sess.i++; renderQuiz(); $('#main').scrollTop = 0; break;
    case 'retry': { const m = sess.qs.filter(q => q.opts[q.pick] !== q.id).map(q => q.id); startQuiz(m.length, sess.types, sess.from, shuffle(m)); break; }
    case 'new-quiz': sess = null; go('quiz-setup'); break;
    case 'filt': wf = b.dataset.k; wshow = 100; renderList(); break;
    case 'row': { wopen = wopen === id ? null : id; renderList(); const r = $(`#wlist [data-act="row"][data-id="${CSS.escape(id)}"]`); if (r) r.focus({preventScroll: true}); break; }
    case 'wmore': wshow += 200; renderList(); break;
    case 'backup': {
      const code = toCode();
      const fallback = () => { $('#restorebox').hidden = false; const ta = $('#restore-text'); ta.value = code; ta.focus(); ta.select(); toast('Copy the code from the box, then paste it into Notes.'); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(() => toast('Backup code copied. Paste it into Notes to keep it.'), fallback); else fallback();
      break;
    }
    case 'restore-open': $('#restorebox').hidden = false; $('#restore-text').value = ''; $('#restore-text').focus(); break;
    case 'restore': {
      const d = fromCode($('#restore-text').value);
      if (!d) { toast("That doesn't look like a backup code from this app."); break; }
      P = d.P; S = d.S; save(); sess = null; saveSess();
      $('#restorebox').hidden = true; renderProgress(); renderTop(); toast(`Restored progress for ${plural(seenCount(), 'word')}.`);
      break;
    }
    case 'reset': confirmReset = true; renderProgress(); break;
    case 'resetno': confirmReset = false; renderProgress(); break;
    case 'resetyes': P = {}; S = {per: S.per, days: {}, prefs: S.prefs}; save(); sess = null; undoStack = []; saveSess(); confirmReset = false; renderProgress(); renderTop(); toast('All progress erased.'); break;
  }
}
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return; }
  const t = e.target.closest('[data-tab]'); if (t) { go(t.dataset.tab); return; }
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true' || !WORDS.length) return;
  act(b.dataset.act, b);
});
document.addEventListener('change', e => {
  const n = e.target.name;
  if (n === 'fdeck') $('#fcount-wrap').hidden = e.target.value === 'today';
  else if (n === 'qtype' || n === 'qfrom') quizCheck();
  else if (n === 'per') { S.per = +e.target.value; save(); renderTop(); toast(`${S.per} new words a day`); }
});
$('#q').addEventListener('input', e => { wq = e.target.value; wshow = 100; renderList(); });
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea') || e.metaKey || e.ctrlKey || e.altKey || !sess) return;
  const onBtn = e.target.closest && e.target.closest('button');
  if (view === 'flash' && sess.i < sess.q.length) {
    if (!sess.flip && (e.key === ' ' || e.key === 'Enter') && !onBtn) { e.preventDefault(); flip(); }
    else if (sess.flip && e.key === '1') answer(false);
    else if (sess.flip && e.key === '2') answer(true);
    else if (e.key === 'u') undo();
  } else if ((view === 'learn' || view === 'quiz') && !sess.end) {
    const k = '1234'.indexOf(e.key);
    if (k >= 0) view === 'learn' ? learnPick(k) : quizPick(k);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !WORDS.length) return;
  if (updated && !PLAY.includes(view)) { location.reload(); return; }
  if (sess && sess.mode === 'flash' && sess.deck === 'today' && sess.day !== dk() && !sess.end) sess = null;
  if (!PLAY.includes(view)) render(); else renderTop();
});

// ---------- offline support ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  let had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) updated = true; had = true; });
  navigator.serviceWorker.register('sw.js').then(r => r.update && r.update()).catch(() => {});
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- start ----------
function validSession(s) {
  try {
    if (!s || !PLAY.includes(s.mode)) return false;
    if (s.mode === 'flash') return s.q.every(id => BY[id]) && !(s.deck === 'today' && s.day !== dk());
    if (s.mode === 'learn') return s.ids.every(id => BY[id] && s.st[id]) && (s.end || (s.cur && BY[s.cur.id] && s.cur.opts.every(o => BY[o])));
    return s.qs.every(q => BY[q.id] && q.opts.every(o => BY[o]));
  } catch (e) { return false; }
}
load();
let saved = null;
try { saved = JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) {}
fetch('words.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(rows => {
  WORDS = rows.map(([w, p, d, e, s]) => { const syn = String(s).split(',').map(x => x.trim()).filter(Boolean); return {id: low(w), w, p, d, e, s: syn, ls: syn.map(low)}; });
  BY = Object.fromEntries(WORDS.map(x => [x.id, x]));
  for (const x of WORDS) (BYPOS[x.p] = BYPOS[x.p] || []).push(x);
  const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  ORDER = [...WORDS].sort((a, b) => hash(a.id + '#sat') - hash(b.id + '#sat'));
  if (saved && validSession(saved.sess)) sess = saved.sess;
  go(saved && saved.view ? saved.view : 'home');
}).catch(() => { $('#sub').textContent = "Couldn't load the word list. Check your connection, then open the app again."; });
}
