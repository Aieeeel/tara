// Opens Tara once, switches the server off, then opens, records and saves without any connection.
// Run: node tests/offline.mjs [https address of the live site]   (uses Brave or Chrome in a throwaway profile)
import { spawn } from 'node:child_process'; import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import net from 'node:net'; import assert from 'node:assert';
const app = path.join(import.meta.dirname, '../app'), types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const live = process.argv[2] && new URL(process.argv[2]), socks = new Set();
const srv = http.createServer((q, r) => { const f = path.join(app, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { r.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] || 'text/plain' }); r.end(e ? '' : b); }); });
// For the live site the browser goes through this small proxy, so stopping it cuts the internet
srv.on('connect', (q, c) => { const [h, p] = q.url.split(':'), s = net.connect(p, h, () => { c.write('HTTP/1.1 200 OK\r\n\r\n'); s.pipe(c); c.pipe(s); }); for (const x of [s, c]) { socks.add(x); x.on('error', () => {}); } });
await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); const here = `http://localhost:${srv.address().port}`, origin = live ? live.origin : here, home = live ? live.href : here + '/';
const exe = ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(fs.existsSync), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tara-'));
const br = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', live ? '--proxy-server=' + here : '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wait = ms => new Promise(r => setTimeout(r, ms)); let code = 1;
try {
  const url = await new Promise((ok, no) => { let s = ''; br.stderr.on('data', d => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) ok(m[0]); }); setTimeout(() => no(new Error('browser did not start')), 20000); });
  const ws = new WebSocket(url); await new Promise(r => { ws.onopen = r; }); let n = 0; const pend = {};
  ws.onmessage = e => { const m = JSON.parse(e.data); if (pend[m.id]) { pend[m.id](m); delete pend[m.id]; } };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const id = ++n; pend[id] = m => m.error ? no(new Error(method + ': ' + m.error.message)) : ok(m.result); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  await send('Browser.grantPermissions', { origin, permissions: ['geolocation'] });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }), S = (m, p) => send(m, p, sessionId);
  const js = async x => { const r = await S('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(x + ' -> ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  await S('Page.enable'); await S('Page.navigate', { url: home }); await wait(live ? 6000 : 1500);
  await js(`navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready).then(()=>1)`); await wait(1500);
  srv.close(); srv.closeAllConnections(); for (const x of socks) x.destroy(); await assert.rejects(fetch(here)); await js(`fetch('https://aieeeel.github.io/robots.txt?'+Date.now()).then(()=>{throw new Error('still online')},()=>1)`);
  await S('Page.navigate', { url: 'about:blank' }); await wait(300);
  const nav = await S('Page.navigate', { url: home }); await wait(3500);
  assert.ok(!nav.errorText, 'opening without a connection: ' + nav.errorText); assert.match(await js('document.body.innerText'), /first activity/); console.log('ok  opens without a connection');
  await S('Emulation.setGeolocationOverride', { latitude: 14.65, longitude: 121.05, accuracy: 6 });
  await js(`document.querySelector('.rec').click()`); await wait(1000); await js(`document.querySelector('#go').click()`); await wait(800);
  for (let i = 1; i <= 15; i++) { await S('Emulation.setGeolocationOverride', { latitude: 14.65 + i * 7 / 111320, longitude: 121.05, accuracy: 6 }); await wait(1000); }
  const d = await js('live.tr.dist'); assert.ok(d > 85 && d < 110, 'distance was ' + d); console.log('ok  records with the real location service of the browser:', Math.round(d), 'm of 105 m');
  await js(`document.querySelector('#pause').click()`); await wait(300); await js(`document.querySelector('#finish').click()`); await wait(300); await js(`document.querySelector('#save').click()`); await wait(1000);
  await S('Page.navigate', { url: 'about:blank' }); await wait(300); await S('Page.navigate', { url: home }); await wait(3500);
  assert.equal(await js('acts.length'), 1); console.log('ok  saved, and still there after opening again without a connection'); code = 0;
} catch (e) { console.log('FAILED', e.message); } finally { br.kill(); srv.close(() => {}); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); process.exit(code); }
