// Drives the app in headless Chrome through every mode and saves screenshots.
// Usage: node tools/smoke.mjs <outdir>   (serves docs/ on localhost:8765 itself)
import {spawn} from 'node:child_process';
import {writeFileSync, mkdirSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const out = process.argv[2] || '/tmp/satvocab-shots';
mkdirSync(out, {recursive: true});
const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', '8765', '--bind', '127.0.0.1'], {cwd: appDir, stdio: 'ignore'});
const prof = path.join(out, 'profile');
rmSync(prof, {recursive: true, force: true});
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=9333',
  `--user-data-dir=${prof}`, '--window-size=390,844', 'about:blank'], {stdio: 'ignore'});
const errors = [];
try {
  let list;
  for (let i = 0; i < 50; i++) { try { list = await (await fetch('http://127.0.0.1:9333/json/list')).json(); if (list.length) break; } catch {} await sleep(200); }
  const ws = new WebSocket(list.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0; const pending = new Map();
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({id: i, method, params})); });
  const ev = async expr => (await send('Runtime.evaluate', {expression: expr, awaitPromise: true, returnByValue: true})).result?.result?.value;
  const shot = async name => { const r = await send('Page.captureScreenshot', {format: 'png'}); writeFileSync(path.join(out, name + '.png'), Buffer.from(r.result.data, 'base64')); };
  const click = async sel => { const ok = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.click();return true})()`); if (!ok) errors.push('missing ' + sel); await sleep(350); };
  const sessCorrect = () => ev(`(()=>{const s=JSON.parse(localStorage.getItem('satvocab.session.v2')).sess;const q=s.mode==='learn'?s.cur:s.qs[s.i];return q?q.opts.indexOf(q.id):-1})()`);

  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
  await send('Page.navigate', {url: 'http://localhost:8765/'});
  await sleep(1800);
  await shot('01-home');

  // flashcards: today's review
  await click('[data-act="start-today"]'); await shot('02-flash-front');
  await click('.acts [data-act="flip"]'); await sleep(300); await shot('03-flash-back');
  await click('[data-act="yes"]'); await click('.acts [data-act="flip"]'); await sleep(300); await click('[data-act="no"]');
  await click('.acts [data-act="flip"]'); await sleep(300); await click('[data-act="undo"]');
  await click('[data-act="yes"]');
  await click('[data-act="close"]'); await shot('04-home-resume');

  // flashcards: definition-first deck
  await click('[data-go="flash-setup"]'); await shot('05-flash-setup');
  await click('label[for="ffd"]'); await click('[data-act="start-flash"]'); await shot('06-flash-deffront');
  await click('[data-act="close"]');

  // learn
  await click('[data-go="learn-setup"]'); await click('label[for="ls5"]'); await shot('07-learn-setup');
  await click('[data-act="start-learn"]'); await shot('08-learn-q');
  let c = await sessCorrect(); await click(`.opt[data-k="${(c + 1) % 4}"]`); await shot('09-learn-wrong');
  for (let i = 0; i < 30; i++) {
    const end = await ev(`JSON.parse(localStorage.getItem('satvocab.session.v2')).sess.end`);
    if (end) break;
    const answered = await ev(`!!document.querySelector('#lnext')`);
    if (answered) { await click('#lnext'); continue; }
    c = await sessCorrect(); await click(`.opt[data-k="${c}"]`); await sleep(1000);
  }
  await shot('10-learn-done');
  await click('[data-act="close-end"]');

  // quiz: 6 questions, all four types
  await click('[data-go="quiz-setup"]'); await click('[data-act="preset"][data-n="5"]'); await click('[data-act="qplus"]');
  await ev(`document.querySelector('input[name=qtype][value=syn]').click()`);
  await shot('11-quiz-setup');
  await click('[data-act="start-quiz"]'); await shot('12-quiz-q');
  for (let i = 0; i < 6; i++) {
    c = await sessCorrect(); await click(`.opt[data-k="${i === 1 ? (c + 1) % 4 : c}"]`);
    if (i === 1) await shot('13-quiz-wrong');
    await click('#qnext');
  }
  await shot('14-quiz-results');
  const types = await ev(`JSON.parse(localStorage.getItem('satvocab.session.v2')).sess.qs.map(q=>q.ty).join(',')`);
  await click('[data-act="new-quiz"]');

  // words + progress
  await click('[data-tab="words"]'); await shot('15-words');
  await ev(`(()=>{const q=document.querySelector('#q');q.value='lucid';q.dispatchEvent(new Event('input'))})()`); await sleep(200);
  await click('#wlist [data-act="row"]'); await shot('16-words-open');
  await click('[data-tab="progress"]'); await shot('17-progress');
  await ev(`document.querySelector('#main').scrollTop=2000`); await sleep(200); await shot('18-progress-bottom');

  // dark mode
  await send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-color-scheme', value: 'dark'}]});
  await click('[data-tab="home"]'); await shot('19-home-dark');
  await click('[data-act="start-today"]'); await click('.acts [data-act="flip"]'); await sleep(300); await shot('20-flash-dark');

  const sw = await ev(`navigator.serviceWorker.getRegistration().then(r=>!!(r&&r.active)).then(a=>caches.keys().then(k=>a+' '+k.join(',')))`);
  const data = await ev(`(()=>{const d=JSON.parse(localStorage.getItem('satvocab.v2'));return Object.keys(d.P).length+' words recorded, days '+JSON.stringify(d.S.days)})()`);
  console.log('quiz types:', types);
  console.log('service worker active + caches:', sw);
  console.log('saved:', data);
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors');
  ws.close();
} finally { chrome.kill(); server.kill(); }
