/* Tara: screens, recording and storage. The maths is in core.js. */
'use strict';
const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const page = $('#page'), DAY = 864e5;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const INSTALLED = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const FEEL = { easy: 'Easy', good: 'Good', hard: 'Hard' };
const ICON = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9m5 0h2M4 17h2m5 0h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  logo: '<svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="#ffcf1f"/><path d="M124 372C124 300 214 306 226 256S150 196 178 146s118-32 134 12-38 92 8 126 76-14 84-52" fill="none" stroke="#10151c" stroke-width="46" stroke-linecap="round"/><circle cx="404" cy="226" r="42" fill="#1747e6" stroke="#ffcf1f" stroke-width="14"/></svg>',
};

/* ---------- Storage: everything stays in this browser ---------- */
let db = null, acts = [], storeBad = false;
const settings = { goal: 0, voice: true, hide: 200, tiles: true, sport: 'run', hint: true, size: 'post' };
const done = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDb() {
  return new Promise((ok, no) => {
    const r = indexedDB.open('tara', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('acts', { keyPath: 'id' }); r.result.createObjectStore('kv'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
  });
}
function write(store, fn) {
  return new Promise((ok, no) => { if (!db) return no(new Error('no storage')); const t = db.transaction(store, 'readwrite'); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); fn(t.objectStore(store)); });
}
const kvGet = k => db ? done(db.transaction('kv').objectStore('kv').get(k)) : Promise.resolve(undefined);
const kvPut = (k, v) => write('kv', s => s.put(v, k));
const kvDel = k => write('kv', s => s.delete(k));
const sortActs = () => acts.sort((a, b) => b.start - a.start);
const saveSettings = () => kvPut('settings', { ...settings }).catch(() => note('Could not save this setting.'));
async function saveAct(a) {
  await write('acts', s => s.put(a));
  acts = acts.filter(x => x.id !== a.id); acts.push(a); sortActs();
}
async function removeAct(id) { await write('acts', s => s.delete(id)); acts = acts.filter(x => x.id !== id); }
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const real = () => acts.filter(a => a.src !== 'example');

/* ---------- Small helpers ---------- */
let noteT;
function note(text, ms = 4000) { const n = $('#note'); n.textContent = text; n.hidden = false; clearTimeout(noteT); noteT = setTimeout(() => { n.hidden = true; }, ms); }
const dlg = $('#dlg');
let dlgEnd = null;                          // what to do when the open window closes
function openDlg(html, onClose) {
  if (dlg.open) { dlg.close(); const f = dlgEnd; dlgEnd = null; f && f(); }
  dlg.innerHTML = html.replace('<h2>', '<h2 tabindex="-1" autofocus>'); dlgEnd = onClose || null; dlg.showModal(); return dlg;
}
// The browser reports a close a moment later. By then the next window can be open already.
dlg.addEventListener('close', () => { if (dlg.open) return; dlg.innerHTML = ''; const f = dlgEnd; dlgEnd = null; f && f(); });
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
function ask(title, text, yes, bad) {
  return new Promise(ok => {
    let v = false;
    openDlg(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button type="button" class="btn plain" data-close>Cancel</button><button type="button" class="btn ${bad ? 'bad' : ''}" id="yes">${esc(yes)}</button></div>`, () => ok(v));
    $('#yes').onclick = () => { v = true; dlg.close(); };
  });
}
const day = ms => { const d = new Date(ms), n = new Date(); return d.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== n.getFullYear() && { year: 'numeric' }) }); };
const hm = ms => new Date(ms).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
const long = s => { const m = Math.round(s / 60), h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; };
const autoName = (ms, sport) => { const h = new Date(ms).getHours(); return `${h < 4 ? 'Night' : h < 11 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : h < 21 ? 'Evening' : 'Night'} ${Core.SPORTS[sport].name.toLowerCase()}`; };
const avg = a => Core.rate(a.sum.moving ? a.sum.dist / a.sum.moving : 0, a.sport);
function pick(name, options, value, cls = '') { return `<div class="pick ${cls}" data-pick="${name}" role="group">${options.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${t}</button>`).join('')}</div>`; }
function wirePick(el, fn) { el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $$('button', el).forEach(x => x.setAttribute('aria-pressed', x === b)); fn && fn(b.dataset.v); }); }
const picked = el => $('[aria-pressed=true]', el)?.dataset.v || '';
const sportOpts = Object.entries(Core.SPORTS).map(([k, v]) => [k, v.name]);
async function give(blob, name, share) {       // phones: share sheet. Computers: download.
  const file = new File([blob], name, { type: blob.type });
  if ((share || matchMedia('(pointer: coarse)').matches) && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); return true;
}
function chooseFile(accept, fn) { const f = $('#file'); f.value = ''; f.accept = accept; f.onchange = () => { if (f.files[0]) fn(f.files[0]); }; f.click(); }
const isoDay = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const fileName = a => (a.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 50) || 'activity') + '-' + isoDay(a.start);

// Route as a drawing that fits a box
function fit(segs, w, h, pad, max = 400) {
  const all = segs.flat(); if (all.length < 2) return [];
  let a = 90, b = -90, c = 180, d = -180; for (const p of all) { a = Math.min(a, p[1]); b = Math.max(b, p[1]); c = Math.min(c, p[2]); d = Math.max(d, p[2]); }
  const k = Math.cos((a + b) / 2 * Math.PI / 180), W = Math.max((d - c) * k, 1e-6), H = Math.max(b - a, 1e-6), s = Math.min((w - 2 * pad) / W, (h - 2 * pad) / H);
  const ox = (w - W * s) / 2, oy = (h - H * s) / 2, step = Math.max(1, Math.ceil(all.length / max));
  return segs.filter(g => g.length > 1).map(g => g.filter((_, i) => i % step === 0 || i === g.length - 1).map(p => [ox + (p[2] - c) * k * s, oy + (b - p[1]) * s]));
}
function thumb(a) {
  const f = fit(a.segs, 52, 52, 3, 90);
  return `<span class="thumb">${f.length ? `<svg viewBox="0 0 52 52" aria-hidden="true"><path d="${f.map(g => 'M' + g.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L')).join('')}"/></svg>` : '<svg viewBox="0 0 52 52" aria-hidden="true"><path d="M14 38 38 14M27 14h11v11"/></svg>'}</span>`;
}

/* ---------- Map ---------- */
let map = null;
function dropMap() { if (map) { map.remove(); map = null; } }
function makeMap(el, view) {
  dropMap();
  map = L.map(el, { zoomControl: !matchMedia('(pointer: coarse)').matches, preferCanvas: true, zoomSnap: 0.5, attributionControl: true });
  map.attributionControl.setPrefix(false);
  if (settings.tiles) L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
  if (view) map.setView(view, 16);
  return map;
}
const ll = segs => segs.map(s => s.map(p => [p[1], p[2]]));
const dot = at => L.marker(at, { icon: L.divIcon({ className: 'dot', iconSize: [20, 20] }), interactive: false, keyboard: false });
function drawRoute(m, segs) {
  const lines = [L.polyline(ll(segs), { color: '#fff', weight: 9, opacity: .9, interactive: false }).addTo(m), L.polyline(ll(segs), { color: '#1747e6', weight: 5, interactive: false }).addTo(m)];
  return lines;
}

/* ---------- Recording ---------- */
const live = { state: 'idle', sport: 'run', tr: null, start: 0, active: 0, since: 0, end: 0, km: 0, kmMove: 0, watch: null, acc: null, at: 0, pos: null, err: '', skew: Infinity, saved: 0, lock: null, wake: null, warn: '', free: null };
const activeMs = () => live.active + (live.state === 'on' ? Date.now() - live.since : 0);
function watchOn() {
  if (live.watch !== null) return;
  if (!navigator.geolocation || !isSecureContext) { live.err = 'none'; return; }
  live.err = '';
  live.watch = navigator.geolocation.watchPosition(onPos, e => { live.err = e.code === 1 ? 'denied' : 'lost'; if (e.code === 1) { watchOff(); } tick(); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
function watchOff() { if (live.watch !== null) navigator.geolocation.clearWatch(live.watch); live.watch = null; live.acc = null; live.at = 0; live.pos = null; live.skew = Infinity; }
function onPos(pos) {
  const now = Date.now(), c = pos.coords;
  // The GPS clock and the phone clock can differ. The smallest difference seen is the real one.
  live.skew = Math.min(live.skew, now - pos.timestamp);
  const t = Math.abs(live.skew) > 9e8 ? now : Math.min(now, Math.round(pos.timestamp + live.skew));
  live.err = ''; live.acc = c.accuracy; live.at = now; live.pos = [c.latitude, c.longitude];
  if (live.state === 'on' && t >= live.since) {
    const r = live.tr.add([t, +c.latitude.toFixed(6), +c.longitude.toFixed(6), Number.isFinite(c.altitude) ? Math.round(c.altitude * 10) / 10 : null, Math.round(c.accuracy)]);
    if (r === 'ok') sayKm();
    recMap(r);
  } else recMap();
  tick();
}
function say(text) { if (!settings.voice || !('speechSynthesis' in window)) return; try { const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; speechSynthesis.speak(u); } catch { /* no voice on this device */ } }
const spoken = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60, p = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`; return [h && p(h, 'hour'), m && p(m, 'minute'), (x || !(h || m)) && p(x, 'second')].filter(Boolean).join(' '); };
function sayKm() {
  const k = Math.floor(live.tr.dist / 1000); if (k <= live.km) return;
  const part = (live.tr.moving - live.kmMove) / (k - live.km); live.km = k; live.kmMove = live.tr.moving;
  say(`${k} ${k === 1 ? 'kilometer' : 'kilometers'}. Time, ${spoken(activeMs() / 1000)}. ` + (Core.SPORTS[live.sport].pace ? `Last kilometer, ${spoken(part)}.` : `Speed, ${(3600 / part).toFixed(0)} kilometers per hour.`));
}
async function stayAwake() {
  if (live.state !== 'on' || live.wake || document.hidden) return;
  if (!('wakeLock' in navigator)) { live.warn = 'Keep the screen on yourself. This browser cannot do it for you.'; return; }
  try { const w = await navigator.wakeLock.request('screen'); if (live.state !== 'on') return w.release(); live.wake = w; live.warn = ''; w.addEventListener('release', () => { if (live.wake === w) live.wake = null; }); }
  catch { live.warn = 'The screen may switch off. Turn off low power mode, or tap the screen now and then.'; }
}
function takeLock() {                       // only one open tab may record
  if (live.free || !navigator.locks) return Promise.resolve(true);
  return new Promise(ok => navigator.locks.request('tara-live', { ifAvailable: true }, l => { if (!l) { ok(false); return; } ok(true); return new Promise(r => { live.free = r; }); }));
}
async function saveLive(force) {
  if (live.state === 'idle' || (!force && Date.now() - live.saved < 4000)) return;
  live.saved = Date.now();
  try { await kvPut('live', { sport: live.sport, start: live.start, end: live.end, active: activeMs(), state: live.state, km: live.km, kmMove: live.kmMove, at: Date.now(), ...live.tr.save() }); }
  catch { live.warn = 'This activity cannot be saved on this device right now. Keep Tara open.'; }
}
async function startRec() {
  if (!await takeLock()) return note('Tara is already recording in another tab.');
  const now = Date.now();
  Object.assign(live, { state: 'on', sport: settings.sport, tr: new Core.Tracker(settings.sport), start: now, active: 0, since: now, end: 0, km: 0, kmMove: 0, warn: '' });
  say(`${Core.SPORTS[live.sport].name} started`); watchOn(); await stayAwake(); saveLive(true); showRecord();
  navigator.storage?.persist?.().catch(() => {});
}
function pauseRec() { live.active = activeMs(); live.state = 'paused'; live.end = Date.now(); live.tr.pause(); live.wake?.release(); live.wake = null; say('Paused'); saveLive(true); showRecord(); }
function resumeRec() { live.since = Date.now(); live.state = 'on'; say('Resumed'); watchOn(); stayAwake().then(tick); saveLive(true); showRecord(); }
async function clearRec() { live.state = 'idle'; live.tr = null; live.free?.(); live.free = null; live.wake?.release(); live.wake = null; await kvDel('live').catch(() => {}); tabs(); }
function finishRec() {
  const segs = live.tr.segs.filter(s => s.length > 1);
  if (!segs.length) return ask('Nothing to save yet', 'Tara has not measured any distance. You can go on, or throw this recording away.', 'Throw away', true).then(async y => { if (y) { await clearRec(); location.hash = '#/'; } });
  const sum = Core.summarize(segs, live.sport, live.start, live.end);
  openDlg(`<h2>Save activity</h2><p class="soft">${Core.km(sum.dist)} km in ${Core.clock(sum.moving)}</p><form><div class="err" role="alert" hidden></div>
    <label class="f">Name<input name="name" maxlength="80" value="${esc(autoName(live.start, live.sport))}"></label>
    ${pick('sport', sportOpts, live.sport)}<p class="small soft">How did it feel?</p>${pick('feel', Object.entries(FEEL), '')}
    <label class="f">Note<textarea name="note" rows="2" maxlength="2000"></textarea></label>
    <div class="row"><button class="btn" id="save">Save</button><button type="button" class="btn plain" data-close>Go back</button></div><div class="row gap"><button type="button" class="btn bad" id="drop">Throw away</button></div></form>`);
  $$('.pick', dlg).forEach(p => wirePick(p));
  $('#drop').onclick = async () => { if (await ask('Throw this recording away?', 'You cannot get it back.', 'Throw away', true)) { await clearRec(); location.hash = '#/'; } };
  $('form', dlg).onsubmit = async e => {
    e.preventDefault(); const f = e.target, b = $('.btn', f); b.disabled = true;
    const sport = picked($('[data-pick=sport]', f));
    const a = { id: newId(), name: f.elements.name.value.trim() || autoName(live.start, sport), sport, start: live.start, end: live.end, segs, sum: Core.summarize(segs, sport, live.start, live.end), note: f.elements.note.value.trim(), feel: picked($('[data-pick=feel]', f)), src: 'rec' };
    try { await saveAct(a); } catch { b.disabled = false; const x = $('.err', f); x.hidden = false; x.textContent = 'This could not be saved. The device may be full. The recording is still here, so free some space and try again.'; return; }
    await clearRec(); dlg.close(); location.hash = '#/a/' + a.id;
  };
}
function tick() {
  if (live.state === 'on') saveLive();
  tabs();
  const root = $('.recd'); if (!root) return;
  const age = (Date.now() - live.at) / 1000, g = $('.gps', root);
  let cls = 'off', txt = 'Looking for GPS';
  if (live.err === 'none') txt = 'No location here. Tara needs a phone and a secure address (https).';
  else if (live.err === 'denied') txt = IOS ? 'Location is off. Open iPhone Settings, Privacy & Security, Location Services, Safari Websites, and choose While Using. Then open Tara again.' : 'Location is off. Allow location for this site in your browser, then open Tara again.';
  else if (live.at && age > 15) txt = 'GPS signal lost. Go where you can see the sky.';
  else if (live.acc !== null && live.at) { if (live.acc <= 12) { cls = 'good'; txt = 'GPS is strong'; } else if (live.acc <= Core.WEAK) { cls = 'mid'; txt = 'GPS is fair'; } else txt = 'GPS is weak. Wait a moment under open sky.'; }
  if (g.textContent !== txt) g.textContent = txt; g.className = 'gps ' + cls;
  const w = $('.warn', root); if (w) { w.hidden = !live.warn || live.state !== 'on'; if (w.textContent !== live.warn) w.textContent = live.warn; }
  if (!live.tr) return;
  const time = Core.clock(Math.floor(activeMs() / 1000)), d = Core.km(live.tr.dist), now = Core.rate(live.state === 'on' ? live.tr.speedNow(Date.now()) : 0, live.sport), all = Core.rate(live.tr.moving > 5 ? live.tr.dist / live.tr.moving : 0, live.sport);
  $('#rDist').textContent = d; $('#rTime').textContent = time; $('#rNow').textContent = now.v; $('#rAvg').textContent = all.v;
  $('#lkDist').textContent = d; $('#lkTime').textContent = time;
}
let recLines = null, recDot = null, dragged = 0;
function recMap(result) {
  const el = $('.recd #map'); if (!el || !live.pos) return;
  if (!map) { makeMap(el, live.pos); map.on('dragstart zoomstart', e => { if (e.type === 'dragstart') dragged = Date.now(); }); recLines = null; recDot = null; }
  if (!recLines) { recLines = drawRoute(map, live.tr ? live.tr.segs : []); }
  else if (result === 'start' || result === 'restart') recLines.forEach(l => l.setLatLngs(ll(live.tr.segs)));
  else if (result === 'ok') recLines.forEach(l => { const all = l.getLatLngs(); l.addLatLng(live.pos, all[all.length - 1]); });
  if (recDot) recDot.setLatLng(live.pos); else recDot = dot(live.pos).addTo(map);
  if (Date.now() - dragged > 10000) map.panTo(live.pos, { animate: false });
}
function showRecord() {
  if (location.hash !== '#/record') return;
  dropMap(); document.body.classList.add('recording');
  const on = live.state === 'on', idle = live.state === 'idle', p = Core.SPORTS[idle ? settings.sport : live.sport].pace;
  page.innerHTML = `<div class="recd"><div id="map" aria-label="Map of your route"></div><div class="panel">
    <p class="gps" role="status"></p>
    ${idle ? `<h1 style="margin:8px 0 14px">Ready?</h1>${pick('sport', sportOpts, settings.sport)}<button type="button" class="btn" id="go" style="width:100%">Start</button>` : `
    <div class="live"><div><b class="num" id="rDist">0.00</b><span>km</span></div>
      <div><b class="num" id="rTime">0:00</b><span>Time</span></div><div><b class="num" id="rAvg">–</b><span>Average ${p ? '/km' : 'km/h'}</span></div>
      <div hidden><b class="num" id="rNow">–</b></div></div>
    <p class="warn" hidden></p>
    ${on ? `<div class="row"><button type="button" class="btn" id="pause">Pause</button><button type="button" class="btn plain sq" id="lockIt" aria-label="Lock the screen against touches">${ICON.lock}</button></div>`
      : '<div class="row"><button type="button" class="btn" id="resume">Resume</button><button type="button" class="btn plain" id="finish">Finish</button></div>'}`}
  </div></div>`;
  if (!idle) {   // speed now sits beside the average
    const box = $('#rNow').parentElement; box.hidden = false; box.innerHTML = `<b class="num" id="rNow">–</b><span>Now ${p ? '/km' : 'km/h'}</span>`; $('.live').style.gridTemplateColumns = '1.35fr 1fr 1fr';
  }
  if (idle) { wirePick($('[data-pick]'), v => { settings.sport = v; saveSettings(); }); $('#go').onclick = startRec; watchOn(); }
  else if (on) { $('#pause').onclick = pauseRec; $('#lockIt').onclick = () => { $('#lock').hidden = false; }; }
  else { $('#resume').onclick = resumeRec; $('#finish').onclick = finishRec; }
  if (live.pos) recMap(); else if (live.tr?.segs.length) { const m = makeMap($('.recd #map')); recLines = drawRoute(m, live.tr.segs); recDot = null; m.fitBounds(recLines[1].getBounds(), { padding: [30, 30] }); }
  tick();
}
{ // Touch lock
  const b = $('#unlock'); let t;
  const up = () => { clearTimeout(t); b.classList.remove('hold'); };
  const down = e => { if (e.type === 'keydown' && (e.repeat || !['Enter', ' '].includes(e.key))) return; e.preventDefault(); up(); void b.offsetWidth; b.classList.add('hold'); t = setTimeout(() => { up(); $('#lock').hidden = true; }, 1000); };
  b.addEventListener('pointerdown', down); b.addEventListener('keydown', down); for (const e of ['pointerup', 'pointercancel', 'pointerleave', 'keyup', 'blur']) b.addEventListener(e, up); b.addEventListener('contextmenu', e => e.preventDefault());
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { hiddenAt = Date.now(); saveLive(true); return; }
  if (live.state === 'on') { const s = (Date.now() - hiddenAt) / 1000; if (hiddenAt && s > Core.GAP) note(`Tara was in the background for ${long(Math.max(60, s))}. That part of the route may be a straight line.`, 9000); stayAwake(); tick(); }
  else if (live.state === 'idle' && db && !dlg.open) { try { acts = await done(db.transaction('acts').objectStore('acts').getAll()); sortActs(); if (['', '#/'].includes(location.hash)) home(); } catch { /* keep what is on the screen */ } }
});
addEventListener('beforeunload', e => { if (live.state === 'on') { saveLive(true); e.preventDefault(); } });
addEventListener('pagehide', () => saveLive(true));
setInterval(tick, 1000);
async function recover() {
  const x = await kvGet('live').catch(() => null); if (!x || !Array.isArray(x.segs)) return;
  if (!await takeLock()) { await new Promise(r => setTimeout(r, 700)); if (!await takeLock()) return note('Tara is recording in another tab.'); }
  const fresh = x.state === 'on' && Date.now() - x.at < 18e4;
  Object.assign(live, { state: fresh ? 'on' : 'paused', sport: x.sport, tr: new Core.Tracker(x.sport, { segs: x.segs, open: x.open && fresh }), start: x.start, active: x.active, since: x.at, end: fresh ? 0 : x.state === 'on' ? x.at : x.end, km: x.km, kmMove: x.kmMove });
  if (fresh) { watchOn(); stayAwake(); }
  location.hash = '#/record'; note(fresh ? 'Tara restarted and went on recording.' : 'You have an unfinished activity. Resume or finish it.', 7000);
}

/* ---------- Home ---------- */
function home() {
  const mine = real(), now = Date.now(), w = Core.weeks(mine, now, 1)[0], n = Core.streak(mine, now), days = weekDays(mine, w.at), today = (new Date().getDay() + 6) % 7;
  const top = Math.max(1000, ...days), g = settings.goal * 1000, rest = g - w.dist;
  page.innerHTML = `<header class="top"><h1 class="logo">${ICON.logo}Tara</h1><a class="icon" href="#/settings" aria-label="Settings">${ICON.gear}</a></header>
  ${storeBad ? '<p class="card err">This browser does not let Tara save anything. Private mode can cause this. Open Tara in a normal window before you record.</p>' : ''}
  <section class="week"><p>This week</p><div class="line"><b class="num">${Core.km(w.dist, 1)}</b><span>km</span><span class="soft">${w.n ? `${w.n} ${w.n === 1 ? 'activity' : 'activities'}, ${long(w.moving)}` : 'Nothing yet'}</span></div>
    ${g ? `<div class="bar" role="progressbar" aria-label="Weekly goal" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, Math.round(w.dist / g * 100))}"><i style="width:${Math.min(100, w.dist / g * 100)}%"></i></div><p class="soft small" style="margin-top:8px">${rest > 0 ? `${(Math.ceil(rest / 100) / 10).toFixed(1)} km left of your ${settings.goal} km goal` : `You reached your ${settings.goal} km goal`}</p>` : ''}
    <div class="days">${days.map((d, i) => `<div class="${i === today ? 'now' : ''}"><i><b style="height:${d ? Math.max(8, d / top * 100) : 0}%"></b></i>${'MTWTFSS'[i]}</div>`).join('')}</div>
    ${w.n ? `<div class="foot"><span>${n > 1 ? `${n} weeks in a row` : ''}</span><button type="button" id="shareWeek">Share week</button></div>` : n > 1 ? `<p style="margin-top:14px">${n} weeks in a row</p>` : ''}</section>
  ${IOS && !INSTALLED && settings.hint ? `<section class="card"><h2>Put Tara on your Home Screen first</h2><p class="soft gap">In Safari, tap Share, then Add to Home Screen, and open it from there. iPhone can delete the data of a website that you do not open for a week. The app on your Home Screen keeps its own data and starts empty, so do this before your first recording.</p><div class="row gap"><button type="button" class="btn plain" id="hint">Hide this</button></div></section>` : ''}
  ${acts.length ? `<div class="head"><h2>Activities</h2><button type="button" id="add">Add</button></div><ul class="acts">${acts.slice(0, shown).map(item).join('')}</ul>${acts.length > shown ? '<div class="row gap"><button type="button" class="btn plain" id="more">Show more</button></div>' : ''}`
    : `<section class="card empty"><h2>Your first activity starts here</h2><p class="soft">Record a run, a ride or a walk. Tara measures the route, distance and pace, and keeps them on this device.</p><div class="row"><a class="btn" href="#/record">Record</a><button type="button" class="btn plain" id="add">Add an old one</button></div><div class="row"><button type="button" class="btn plain" id="sample">See an example</button></div></section>`}`;
  $('#hint') && ($('#hint').onclick = () => { settings.hint = false; saveSettings(); home(); });
  $('#shareWeek') && ($('#shareWeek').onclick = () => shareWeek(w, mine));
  $('#add').onclick = addMenu;
  $('#more') && ($('#more').onclick = () => { shown += 30; home(); });
  $('#sample') && ($('#sample').onclick = async () => { const a = example(); try { await saveAct(a); location.hash = '#/a/' + a.id; } catch { note('The example could not be saved.'); } });
}
let shown = 30;
function item(a) {
  const r = avg(a);
  return `<li><a href="#/a/${esc(a.id)}">${thumb(a)}<span><span class="t">${esc(a.name)}</span><br><span class="soft small">${a.src === 'example' ? '<span class="tag">Example</span> ' : ''}${Core.SPORTS[a.sport].name}, ${day(a.start)}, ${hm(a.start)}</span><span class="n num"><span>${Core.km(a.sum.dist)}<small>km</small></span><span>${Core.clock(a.sum.moving)}</span><span>${r.v}<small>${r.u}</small></span></span></span></a></li>`;
}
function addMenu() {
  openDlg(`<h2>Add an activity</h2><p class="soft">A GPX file is a recorded route. Strava, Garmin and most sports watches can export one.</p><div class="row"><button type="button" class="btn" id="byFile">Choose GPX file</button><button type="button" class="btn plain" id="byHand">Type it in</button></div>`);
  $('#byFile').onclick = () => chooseFile('', importGpx); $('#byHand').onclick = () => form(null);
}
async function importGpx(file) {
  try {
    if (file.size > 20e6) throw new Error('This file is too big. The limit is 20 MB.');
    const g = Core.fromGPX(await file.text()), sum = Core.summarize(g.segs, g.sport, g.start, g.end);
    if (acts.some(a => a.sport === g.sport && Math.abs(a.start - g.start) < 6e4 && Math.abs(a.sum.dist - sum.dist) <= sum.dist * .01 + 20)) throw new Error('You already have this activity.');
    const a = { id: newId(), name: g.name || autoName(g.start, g.sport), sport: g.sport, start: g.start, end: g.end, segs: g.segs, sum, note: '', feel: '', src: 'gpx' };
    await saveAct(a); dlg.open && dlg.close(); location.hash = '#/a/' + a.id;
  } catch (e) { dlg.open && dlg.close(); note(/^(This|There|You)/.test(e.message) ? e.message : 'This file could not be added.', 6000); }
}
// Type in a new activity, or change one
function form(a) {
  const hand = !a || a.src === 'hand', s = a ? a.sum.moving : 0, d = new Date((a ? a.start : Date.now() - 36e5));
  const local = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  openDlg(`<h2>${a ? 'Change activity' : 'Add activity'}</h2><form novalidate><div class="err" role="alert" hidden></div>${pick('sport', sportOpts, a ? a.sport : settings.sport)}
    <label class="f">Name<input name="name" maxlength="80" value="${esc(a ? a.name : '')}" placeholder="${a ? '' : 'Morning run'}"></label>
    ${hand ? `<label class="f">When<input type="datetime-local" name="when" value="${local}"></label><label class="f">Distance in km<input name="km" inputmode="decimal" value="${a ? +(a.sum.dist / 1000).toFixed(2) : ''}"></label>
    <div class="three">${[['h', 'Hours', Math.floor(s / 3600)], ['m', 'Minutes', Math.floor(s % 3600 / 60)], ['s', 'Seconds', Math.round(s % 60)]].map(x => `<label class="f">${x[1]}<input name="${x[0]}" inputmode="numeric" value="${a ? x[2] : ''}" placeholder="0"></label>`).join('')}</div>` : ''}
    <p class="small soft">How did it feel?</p>${pick('feel', Object.entries(FEEL), a ? a.feel : '')}
    <label class="f">Note<textarea name="note" rows="3" maxlength="2000">${esc(a ? a.note : '')}</textarea></label>
    <div class="row"><button class="btn" id="save">Save</button><button type="button" class="btn plain" data-close>Cancel</button></div></form>`);
  $$('.pick', dlg).forEach(p => wirePick(p));
  $('form', dlg).onsubmit = async e => {
    e.preventDefault(); const f = e.target.elements, err = $('.err', dlg), bad = t => { err.hidden = false; err.textContent = t; dlg.scrollTop = 0; };
    const sport = picked($('[data-pick=sport]', dlg)), x = a ? { ...a } : { id: newId(), segs: [], src: 'hand' };
    if (hand) {
      const num = n => { const v = f[n].value.trim().replace(',', '.'); return v === '' ? 0 : Number(v); }, dist = num('km') * 1000, secs = num('h') * 3600 + num('m') * 60 + num('s'), when = new Date(f.when.value).getTime();
      if (!Number.isFinite(when)) return bad('Choose the date and time.');
      if (when > Date.now()) return bad('This time is in the future.');
      if (!(dist > 0 && dist <= 1e6)) return bad('Type the distance in km, such as 5.2.');
      if (!(secs > 0 && secs <= 6e5) || num('m') < 0 || num('s') < 0 || num('h') < 0) return bad('Type how long it took.');
      if (dist / secs > Core.SPORTS[sport].max) return bad(`That is too fast for a ${sport}. Check the distance and time.`);
      Object.assign(x, { start: when, end: when + secs * 1000, sum: { dist, moving: secs, elapsed: secs, gain: 0, hasAlt: false, top: 0, best: {} } });
    } else if (sport !== a.sport) x.sum = Core.summarize(a.segs, sport, a.start, a.end);
    Object.assign(x, { sport, name: f.name.value.trim() || autoName(x.start, sport), note: f.note.value.trim(), feel: picked($('[data-pick=feel]', dlg)) });
    try { await saveAct(x); } catch { return bad('This could not be saved. The device may be full.'); }
    dlg.close(); if (location.hash === '#/a/' + x.id) route(); else location.hash = '#/a/' + x.id;
  };
}
function example() {
  const start = new Date(Date.now() - DAY); start.setHours(6, 10, 0, 0); const seg = []; let ang = -1.2, t = start.getTime(), seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5;
  for (let d = 0, i = 0; d < 5180; i++) {
    const v = 2.75 + Math.sin(d / 610) * .28 + d / 5180 * .3, r = 270 + 14 * Math.sin(ang * 3);
    seg.push([t, +(14.6515 + r * Math.sin(ang) / 111320 + rnd() * 1e-5).toFixed(6), +(121.0493 + r * Math.cos(ang) / 107700 + rnd() * 1e-5).toFixed(6), +(62 + 7 * Math.sin(ang + .6) + rnd()).toFixed(1), 6]);
    d += v * 4; ang += v * 4 / r; t += 4000;
  }
  const segs = [seg], end = t;
  return { id: newId(), name: 'Laps at Quezon Memorial Circle', sport: 'run', start: start.getTime(), end, segs, sum: Core.summarize(segs, 'run', start.getTime(), end), note: 'This run is made up, so you can see what a saved activity looks like. It does not count in your totals.', feel: 'good', src: 'example' };
}

/* ---------- One activity ---------- */
function detail(id) {
  const a = acts.find(x => x.id === id);
  if (!a) { page.innerHTML = '<div class="card empty"><h2>This activity is not here</h2><p class="soft">It may be deleted, or saved on another device.</p><div class="row"><a class="btn" href="#/">Go to Home</a></div></div>'; return; }
  const s = a.sum, r = avg(a), top = Core.rate(s.top, a.sport), rows = Core.flatten(a.segs, a.sport), hasMap = rows.length > 1, sp = hasMap ? Core.splits(rows) : [], isPace = Core.SPORTS[a.sport].pace;
  const st = (v, u, label, c = '') => `<div class="stat ${c}"><b class="num">${v}${u ? `<small>${u}</small>` : ''}</b><span>${label}</span></div>`;
  const full = sp.filter(x => !x.part), fast = full.length ? Math.max(...full.map(x => x.d / x.s)) : 0, low = full.length ? Math.min(...full.map(x => x.d / x.s)) * .7 : 0;
  page.innerHTML = `<header class="top"><a class="icon" href="#/" aria-label="Back" style="margin-left:-12px">${ICON.back}</a><h1>${esc(a.name)}</h1></header>
  <p class="soft" style="margin:-10px 0 16px">${a.src === 'example' ? '<span class="tag">Example</span> ' : ''}${Core.SPORTS[a.sport].name}, ${day(a.start)}, ${hm(a.start)}</p>
  ${hasMap ? '<div class="hero" id="map" aria-label="Map of the route"></div>' : ''}
  <section class="card stats">${st(Core.km(s.dist), 'km', 'Distance', 'main')}${st(Core.clock(s.moving), '', 'Moving time')}${st(r.v, r.u, isPace ? 'Pace' : 'Average')}${hasMap ? st(Core.clock(s.elapsed), '', 'Total time') : ''}${s.hasAlt ? st(s.gain, 'm', 'Climb') : ''}${s.top ? st(top.v, top.u, 'Fastest') : ''}${a.feel ? st(FEEL[a.feel], '', 'Felt') : ''}</section>
  ${a.note ? `<section class="card"><p class="quote">${esc(a.note)}</p></section>` : ''}
  ${hasMap && s.dist > 200 ? `<section class="card" id="charts"></section>` : ''}
  ${full.length ? `<section class="card"><h2 style="margin-bottom:12px">Each kilometer</h2>${sp.map(x => { const v = x.d / x.s; return `<div class="split ${!x.part && v === fast && full.length > 1 ? 'fast' : ''}"><span>${x.part ? Core.km(x.d, 1) : x.n}</span><i style="width:${Math.max(6, Math.min(100, (v - low) / (fast - low) * 100))}%"></i><b>${Core.rate(v, a.sport).v}</b></div>`; }).join('')}<p class="soft small gap">${isPace ? 'Minutes per km' : 'Km per hour'}. A longer bar is faster.</p></section>` : ''}
  ${Object.keys(s.best).length ? `<section class="card"><h2 style="margin-bottom:6px">Fastest stretches</h2><table>${Core.EFFORTS.filter(e => s.best[e[0]]).map(e => `<tr><th scope="row">${e[1]}</th><td><b class="num">${Core.clock(s.best[e[0]])}</b></td></tr>`).join('')}</table></section>` : ''}
  <div class="row">${hasMap ? '<button type="button" class="btn" id="share">Share picture</button><button type="button" class="btn plain" id="gpx">Export GPX</button>' : ''}</div>
  <div class="row gap"><button type="button" class="btn plain" id="edit">Change</button><button type="button" class="btn bad" id="del">Delete</button></div>`;
  let mark = null;
  if (hasMap) {
    const m = makeMap($('#map')), l = drawRoute(m, a.segs); m.fitBounds(l[1].getBounds(), { padding: [26, 26], maxZoom: 17 }); m.scrollWheelZoom.disable();
    const box = $('#charts'); if (box) charts(box, rows, a, (lat, lon) => { if (mark) mark.setLatLng([lat, lon]); else mark = dot([lat, lon]).addTo(m); });
    $('#share').onclick = () => shareAct(a);
    $('#gpx').onclick = () => give(new Blob([Core.toGPX(a)], { type: 'application/gpx+xml' }), fileName(a) + '.gpx');
  }
  $('#edit').onclick = () => form(a);
  $('#del').onclick = async () => { if (await ask('Delete this activity?', `"${a.name}" will be gone from this device. You cannot get it back.`, 'Delete', true)) { try { await removeAct(a.id); location.hash = '#/'; } catch { note('It could not be deleted.'); } } };
}
function charts(box, rows, a, move) {
  const total = rows[rows.length - 1].d, N = 120, half = Math.max(40, total / 70), alts = Core.smoothAlt(rows), ar = rows.map((r, i) => ({ d: r.d, alt: alts[i] })), pts = [];
  for (let i = 0; i <= N; i++) {
    const d = total * i / N, x = Math.max(0, d - half), y = Math.min(total, d + half);
    pts.push({ d, v: (y - x) / Math.max(1, Core.atDist(rows, y, 'm') - Core.atDist(rows, x, 'm')), alt: a.sum.hasAlt && alts.every(z => z !== null) ? Core.atDist(ar, d, 'alt') : null, lat: Core.atDist(rows, d, 'lat'), lon: Core.atDist(rows, d, 'lon') });
  }
  const W = Math.max(240, box.clientWidth - 36), H = W > 420 ? 140 : 112, pad = 42, X = d => pad + d / total * (W - pad), draw = (key, label, title, minSpan) => {
    let lo = Math.min(...pts.map(p => p[key])), hi = Math.max(...pts.map(p => p[key])); if (hi - lo < minSpan) { const m = (hi + lo) / 2; lo = m - minSpan / 2; hi = m + minSpan / 2; }
    const Y = v => H - 10 - (v - lo) / (hi - lo) * (H - 26), path = pts.map(p => X(p.d).toFixed(1) + ' ' + Y(p[key]).toFixed(1)).join('L'), step = [.5, 1, 2, 5, 10, 20, 50, 100].find(s => total / 1000 / s <= W / 70) || 200, km = [];
    for (let k = step; k * 1000 < total * .97; k += step) km.push(k);
    return `<h2 style="margin:${key === 'v' ? 0 : 18}px 0 4px">${title}</h2><svg class="chart" viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="${title} along the route"><path d="M${path}L${W} ${H}L${pad} ${H}Z" fill="var(--blue)" opacity=".13"/>${[lo + (hi - lo) * .08, (lo + hi) / 2, hi - (hi - lo) * .04].map(v => `<line x1="${pad}" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${pad - 7}" y="${Y(v) + 4}" text-anchor="end">${label(v)}</text>`).join('')}<path d="M${path}" fill="none" stroke="var(--blue)" stroke-width="3" stroke-linejoin="round"/>${km.map(k => `<text x="${X(k * 1000)}" y="${H + 16}" text-anchor="middle">${k}</text>`).join('')}<line class="cur" y1="8" y2="${H}" stroke="var(--ink)" stroke-width="2" visibility="hidden"/></svg>`;
  };
  const isPace = Core.SPORTS[a.sport].pace;
  box.innerHTML = draw('v', v => Core.rate(v, a.sport).v, isPace ? 'Pace' : 'Speed', a.sport === 'ride' ? 2 : .7) + (pts[0].alt !== null ? draw('alt', v => Math.round(v), 'Height', 12) : '') +
    `<p class="readout" aria-live="off">Slide to move along the route</p><input type="range" min="0" max="${N}" value="0" aria-label="Move along the route" style="width:100%;height:36px;accent-color:var(--blue)">`;
  const range = $('input', box), show = i => {
    const p = pts[i], r = Core.rate(p.v, a.sport), t = `${Core.km(p.d)} km, ${r.v} ${r.u}${p.alt !== null ? `, ${Math.round(p.alt)} m high` : ''}`;
    $('.readout', box).textContent = t; range.value = i; range.setAttribute('aria-valuetext', t);
    $$('.cur', box).forEach(c => { c.setAttribute('x1', X(p.d)); c.setAttribute('x2', X(p.d)); c.setAttribute('visibility', 'visible'); }); move(p.lat, p.lon);
  };
  range.oninput = () => show(+range.value);
  $$('.chart', box).forEach(c => { const f = e => { if (e.type === 'pointermove' && e.pointerType === 'mouse' ? false : e.type === 'pointermove' && !e.buttons) return; const b = c.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * W; show(Math.max(0, Math.min(N, Math.round((x - pad) / (W - pad) * N)))); }; c.addEventListener('pointerdown', f); c.addEventListener('pointermove', f); });
}

/* ---------- Pictures to share ---------- */
const LOOKS = { night: ['#10151c', '#ffcf1f', '#f2f5f8', '#a9b6c6', '#2c3643'], blue: ['#1747e6', '#ffcf1f', '#ffffff', '#d5deff', '#3d66ee'], yellow: ['#ffcf1f', '#10151c', '#10151c', '#4a3f10', '#e3b400'] };
const F = '"Barlow Condensed"', B = 'Barlow';
/* p: title, sub (the line below it), big (distance in m), cells ([value, label], up to 3), art(ctx, box, colors), file, text (shown in the window) */
function sharePic(p) {
  let look = 'night', photo = null, blob = null, turn = 0, url = '';
  openDlg(`<h2>Share picture</h2><img alt="Your picture to share" id="pic">${pick('size', [['post', 'Post'], ['story', 'Story']], settings.size, 'half')}${pick('look', [['night', 'Night'], ['blue', 'Blue'], ['yellow', 'Yellow']], look)}
    ${p.text ? `<p class="soft small">${esc(p.text)}</p>` : ''}
    <div class="row"><button type="button" class="btn" id="send" disabled>Share or save</button><button type="button" class="btn plain" id="photo">Use my photo</button></div><div class="row gap"><button type="button" class="btn plain" data-close>Close</button></div>`, () => { URL.revokeObjectURL(url); photo?.close?.(); });
  async function paint() {
    const my = ++turn; $('#send').disabled = true;
    await Promise.all([document.fonts.load(`600 90px ${F}`), document.fonts.load(`600 40px ${B}`), document.fonts.load(`400 40px ${B}`)]).catch(() => {});
    if (my !== turn || !$('#pic')) return;
    // In a Story, the app covers the top and bottom with its own buttons, so nothing important goes there
    const story = settings.size === 'story', W = 1080, H = story ? 1920 : 1350, head = story ? 300 : 118, foot = story ? 1410 : 1095;
    const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), col = photo ? ['#10151c', '#ffcf1f', '#ffffff', '#e3e9f0', '#ffffff40'] : LOOKS[look], [bg, line, ink, soft] = col;
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    if (photo) { const k = Math.max(W / photo.width, H / photo.height), w = photo.width * k, h = photo.height * k; x.drawImage(photo, (W - w) / 2, (H - h) / 2, w, h); const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0009'); g.addColorStop(.3, '#0004'); g.addColorStop(.55, '#0006'); g.addColorStop(1, '#000d'); x.fillStyle = g; x.fillRect(0, 0, W, H); }
    x.fillStyle = ink; x.font = `600 46px ${B}`; let name = p.title; while (x.measureText(name).width > 760 && name.length > 4) name = [...name].slice(0, -2).join('').trimEnd() + '…'; x.fillText(name, 72, head);
    x.font = `400 34px ${B}`; x.fillStyle = soft; x.fillText(p.sub, 72, head + 50);
    x.textAlign = 'right'; x.font = `600 46px ${B}`; x.fillStyle = line; x.fillText('Tara', 1008, head); x.textAlign = 'left';
    p.art(x, { x: 72, y: head + 97, w: 936, h: foot - 240 - head - 97 }, col);
    x.fillStyle = ink; x.font = `600 230px ${F}`; const d = Core.km(p.big, p.digits ?? 2); x.fillText(d, 64, foot); const w = x.measureText(d).width; x.font = `600 70px ${F}`; x.fillText('km', 64 + w + 18, foot);
    p.cells.forEach(([v, l], i) => { x.fillStyle = ink; x.font = `600 74px ${F}`; x.fillText(v, 72 + i * 330, foot + 123); x.fillStyle = soft; x.font = `400 32px ${B}`; x.fillText(l, 72 + i * 330, foot + 171); });
    c.toBlob(b => { if (my !== turn || !$('#pic')) return; blob = b; URL.revokeObjectURL(url); url = URL.createObjectURL(b); $('#pic').src = url; $('#send').disabled = false; }, 'image/png');
  }
  wirePick($('[data-pick=size]', dlg), v => { settings.size = v; saveSettings(); paint(); });
  wirePick($('[data-pick=look]', dlg), v => { look = v; photo = null; paint(); });
  $('#photo').onclick = () => chooseFile('image/*', async file => { try { photo = await createImageBitmap(file); paint(); } catch { note('This photo could not be opened.'); } });
  $('#send').onclick = () => blob && give(blob, `${p.file}${settings.size === 'story' ? '-story' : ''}.png`);
  paint();
}
function shareAct(a) {
  const r = avg(a);
  sharePic({
    title: a.name, sub: day(a.start), big: a.sum.dist, file: fileName(a),
    cells: [[Core.clock(a.sum.moving), 'Moving time'], [r.v + ' ' + r.u, Core.SPORTS[a.sport].pace ? 'Pace' : 'Average'], ...(a.sum.hasAlt && a.sum.gain ? [[a.sum.gain + ' m', 'Climb']] : [])],
    text: settings.hide ? `The first and last ${settings.hide} m of the route are left out, so the picture does not show where you live. You can change this in Settings.` : 'The whole route is in the picture, with its start and end.',
    art(x, b, [, line, , soft]) {
      const f = fit(settings.hide ? Core.trimEnds(a.segs, settings.hide) : a.segs, b.w, b.h, 24, 3000);
      x.strokeStyle = line; x.lineWidth = 14; x.lineCap = x.lineJoin = 'round'; for (const g of f) { x.beginPath(); g.forEach((q, i) => x[i ? 'lineTo' : 'moveTo'](b.x + q[0], b.y + q[1])); x.stroke(); }
      if (!f.length) { x.font = `400 34px ${B}`; x.fillStyle = soft; x.fillText('Route hidden', b.x, b.y + b.h / 2); }
    },
  });
}
// Distance for each day, Monday first
function weekDays(list, at) { const d = Array(7).fill(0); for (const a of list) if (Core.weekStart(a.start) === at) d[(new Date(a.start).getDay() + 6) % 7] += a.sum.dist; return d; }
function shareWeek(w, list, kind) {
  const days = weekDays(list, w.at), top = Math.max(...days, 1);
  sharePic({
    title: 'My week', sub: `${short(w.at)} to ${short(new Date(w.at).setDate(new Date(w.at).getDate() + 6))}${kind ? `, ${kind}s` : ''}`, big: w.dist, digits: 1, file: `tara-week-${isoDay(w.at)}`,
    cells: [[String(w.n), w.n === 1 ? 'Activity' : 'Activities'], [long(w.moving).replace(' h ', 'h ').replace(' min', 'm'), 'Moving time'], ...(w.gain ? [[w.gain + ' m', 'Climb']] : [])],
    art(x, b, [, line, ink, soft, off]) {
      const step = b.w / 7, wide = step - 26, base = b.y + b.h - 58, room = b.h - 58 - 62; x.textAlign = 'center';
      days.forEach((d, i) => {
        const h = d ? Math.max(14, d / top * room) : 6, mid = b.x + step * i + step / 2;
        x.fillStyle = d ? line : off; x.beginPath(); x.roundRect(mid - wide / 2, base - h, wide, h, Math.min(12, h / 2)); x.fill();
        if (d) { x.fillStyle = ink; x.font = `600 46px ${F}`; x.fillText(Core.km(d, 1), mid, base - h - 16); }
        x.fillStyle = soft; x.font = `400 34px ${B}`; x.fillText('MTWTFSS'[i], mid, base + 48);
      });
      x.textAlign = 'left';
    },
  });
}

/* ---------- Progress ---------- */
let view = null;
function progress() {
  const mine = real(); view ??= 'all'; const list = view === 'all' ? mine : mine.filter(a => a.sport === view), ws = Core.weeks(list, Date.now(), 12), top = Math.max(1, ...ws.map(w => w.dist)), rec = Core.records(list), now = new Date(), W = Math.max(240, page.clientWidth - 68), B = W / 12;
  const sum = l => ({ n: l.length, d: l.reduce((s, a) => s + a.sum.dist, 0), t: l.reduce((s, a) => s + a.sum.moving, 0) });
  const m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), y0 = new Date(now.getFullYear(), 0, 1).getTime(), totals = [['This month', sum(list.filter(a => a.start >= m0))], ['This year', sum(list.filter(a => a.start >= y0))], ['All time', sum(list)]];
  const best = view === 'all' ? [] : Core.EFFORTS.filter(e => rec.best[e[0]] && (view !== 'ride' || e[0] >= 5000));
  page.innerHTML = `<header class="top"><h1>Progress</h1></header>${pick('view', [['all', 'All'], ...sportOpts], view, 'four')}
  ${list.length ? `<section class="card"><h2>Last 12 weeks</h2><p class="readout" id="wkText"></p><svg class="chart" viewBox="0 0 ${W} 190" role="group" aria-label="Distance per week">${ws.map((w, i) => { const h = w.dist / top * 150; return `<g class="wk ${i === 11 ? 'on' : ''}" data-i="${i}" tabindex="0" role="button" aria-label="${weekText(w)}"><rect x="${i * B}" y="0" width="${B}" height="190" fill="transparent"/><rect x="${i * B + B * .1}" y="164" width="${B * .8}" height="2" fill="var(--line)"/><rect class="b" x="${i * B + B * .1}" y="${164 - h}" width="${B * .8}" height="${h}" rx="3"/></g>`; }).join('')}<text x="${B * .1}" y="185">${short(ws[0].at)}</text><text x="${W - B * .1}" y="185" text-anchor="end">This week</text></svg><div class="row gap"><button type="button" class="btn plain" id="shareWeek">Share picture of this week</button></div></section>
  <section class="card"><h2 style="margin-bottom:6px">Totals</h2><table>${totals.map(([l, t]) => `<tr><th scope="row">${l}<br><span class="soft small">${t.n} ${t.n === 1 ? 'activity' : 'activities'}, ${long(t.t)}</span></th><td><b class="num">${Core.km(t.d, 1)}</b> km</td></tr>`).join('')}</table></section>
  <section class="card"><h2 style="margin-bottom:6px">Your records</h2><table>${best.map(e => `<tr><th scope="row"><a href="#/a/${esc(rec.best[e[0]].a.id)}">${e[1]}</a><br><span class="soft small">${day(rec.best[e[0]].a.start)}</span></th><td><b class="num">${Core.clock(rec.best[e[0]].s)}</b></td></tr>`).join('')}
    ${rec.longest ? `<tr><th scope="row"><a href="#/a/${esc(rec.longest.id)}">Longest</a><br><span class="soft small">${day(rec.longest.start)}</span></th><td><b class="num">${Core.km(rec.longest.sum.dist)}</b> km</td></tr>` : ''}${rec.climb ? `<tr><th scope="row"><a href="#/a/${esc(rec.climb.id)}">Most climbing</a><br><span class="soft small">${day(rec.climb.start)}</span></th><td><b class="num">${rec.climb.sum.gain}</b> m</td></tr>` : ''}</table>${view === 'all' ? '<p class="soft small gap">Choose Run, Ride or Walk to see your fastest times.</p>' : ''}</section>`
    : `<section class="card empty"><h2>${mine.length ? `No ${view}s yet` : 'Nothing to compare yet'}</h2><p class="soft">Save an activity, and your weeks, totals and records show here.</p><div class="row"><a class="btn" href="#/record">Record</a></div></section>`}`;
  wirePick($('[data-pick=view]'), v => { view = v; progress(); $(`[data-pick=view] [data-v=${v}]`).focus(); });
  const txt = $('#wkText'); if (!txt) return; let cur = 11; const show = i => { cur = i; txt.textContent = weekText(ws[i]); const b = $('#shareWeek'); b.disabled = !ws[i].n; b.textContent = ws[i].n ? 'Share picture of this week' : 'Nothing to share for this week'; $$('.wk').forEach((g, j) => g.classList.toggle('on', i === j)); }; show(11);
  $('#shareWeek').onclick = () => shareWeek(ws[cur], list, view === 'all' ? '' : view);
  $$('.wk').forEach((g, i) => { g.onclick = () => show(i); g.onfocus = () => show(i); });
}
const short = ms => new Date(ms).toLocaleDateString('en', { month: 'short', day: 'numeric' });
const weekText = w => `${short(w.at)} to ${short(new Date(w.at).setDate(new Date(w.at).getDate() + 6))}: ${Core.km(w.dist, 1)} km${w.n ? `, ${long(w.moving)}` : ''}`;

/* ---------- Settings ---------- */
let installer = null; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer = e; });
function settingsPage() {
  const sw = (k, t) => `<label class="sw">${t}<input type="checkbox" role="switch" name="${k}" ${settings[k] ? 'checked' : ''}></label>`;
  page.innerHTML = `<header class="top"><a class="icon" href="#/" aria-label="Back" style="margin-left:-12px">${ICON.back}</a><h1>Settings</h1></header>
  <section class="card"><label class="f">Weekly goal in km<input id="goal" inputmode="decimal" value="${settings.goal || ''}" placeholder="No goal"></label>${sw('voice', 'Say each kilometer out loud')}${sw('tiles', 'Show streets on the map')}
    <label class="f gap" style="margin-bottom:0">Leave out of shared pictures<select id="hide">${[[200, 'First and last 200 m'], [500, 'First and last 500 m'], [1000, 'First and last 1 km'], [0, 'Nothing, show the whole route']].map(o => `<option value="${o[0]}" ${o[0] === settings.hide ? 'selected' : ''}>${o[1]}</option>`).join('')}</select></label></section>
  <section class="card"><h2>Backup</h2><p class="soft gap">Your activities are only on this device. Save a backup file now and then, and keep it somewhere safe. It contains your full routes.</p><div class="row gap"><button type="button" class="btn" id="out">Save backup</button><button type="button" class="btn plain" id="in">Restore backup</button></div></section>
  ${installer ? '<section class="card"><h2>Install Tara</h2><p class="soft gap">Put Tara with your other apps.</p><div class="row gap"><button type="button" class="btn" id="inst">Install</button></div></section>' : IOS && !INSTALLED ? '<section class="card"><h2>Install Tara</h2><p class="soft gap">In Safari, tap Share, then Add to Home Screen. The installed app starts empty, so save a backup here first and restore it there.</p></section>' : ''}
  <section class="card"><h2>Good to know</h2><p class="soft gap">Keep Tara open and the screen on while you record. A website cannot follow you with the screen off, so that part of the route becomes a straight line. The lock button on the Record screen stops accidental touches in your pocket.</p><p class="soft gap">The street map comes from OpenStreetMap, which can see which area you look at. Your activities are never sent anywhere.</p></section>
  <section class="card"><h2>Delete everything</h2><p class="soft gap">Removes all activities from this device.</p><div class="row gap"><button type="button" class="btn bad" id="wipe">Delete all activities</button></div></section>`;
  $('#goal').onchange = e => { const v = Number(e.target.value.trim().replace(',', '.') || 0); if (!(v >= 0 && v <= 2000)) { note('Type a number of km, such as 20.'); e.target.value = settings.goal || ''; return; } settings.goal = Math.round(v * 10) / 10; saveSettings(); note(v ? 'Goal saved' : 'Goal removed'); };
  $$('.sw input').forEach(i => { i.onchange = () => { settings[i.name] = i.checked; saveSettings(); }; });
  $('#hide').onchange = e => { settings.hide = +e.target.value; saveSettings(); };
  $('#out').onclick = () => { if (!real().length) return note('There is nothing to back up yet.'); give(new Blob([JSON.stringify({ app: 'tara', v: 1, made: new Date().toISOString(), settings, acts: real() })], { type: 'application/json' }), `tara-backup-${isoDay(Date.now())}.json`); };
  $('#in').onclick = () => chooseFile('', restore);
  $('#inst') && ($('#inst').onclick = async () => { await installer.prompt(); installer = null; settingsPage(); });
  $('#wipe').onclick = async () => { if (!acts.length) return note('There are no activities.'); if (await ask('Delete all activities?', `${acts.length} ${acts.length === 1 ? 'activity' : 'activities'} will be gone from this device. Without a backup you cannot get them back.`, 'Delete all', true)) { try { await write('acts', s => s.clear()); acts = []; note('All activities deleted'); } catch { note('They could not be deleted.'); } } };
}
// A backup is just a file, so check every part before it goes in
function cleanAct(a) {
  if (!a || typeof a !== 'object' || !/^[a-z0-9]{6,40}$/.test(a.id) || !Object.hasOwn(Core.SPORTS, a.sport) || !Number.isFinite(a.start) || !Number.isFinite(a.end) || Math.abs(a.start) > 8e15 || !Array.isArray(a.segs)) return null;
  const segs = []; for (const s of a.segs) { if (!Array.isArray(s)) return null; const g = []; for (const p of s) { if (!Array.isArray(p) || ![p[0], p[1], p[2]].every(Number.isFinite) || Math.abs(p[1]) > 90 || Math.abs(p[2]) > 180) return null; g.push([p[0], p[1], p[2], Number.isFinite(p[3]) ? p[3] : null, Number.isFinite(p[4]) ? p[4] : 0]); } if (g.length > 1) segs.push(g); }
  const o = { id: a.id, name: String(a.name || '').slice(0, 80) || autoName(a.start, a.sport), sport: a.sport, start: a.start, end: a.end, segs, note: String(a.note || '').slice(0, 2000), feel: Object.hasOwn(FEEL, a.feel) ? a.feel : '', src: ['rec', 'gpx', 'hand'].includes(a.src) ? a.src : 'rec' };
  if (segs.length) o.sum = Core.summarize(segs, o.sport, o.start, o.end);
  else { const d = a.sum?.dist, m = a.sum?.moving; if (!(d > 0 && m > 0 && Number.isFinite(d + m))) return null; o.src = 'hand'; o.sum = { dist: d, moving: m, elapsed: m, gain: 0, hasAlt: false, top: 0, best: {} }; }
  return o;
}
async function restore(file) {
  try {
    if (file.size > 200e6) throw 0; const x = JSON.parse(await file.text()); if (x.app !== 'tara' || !Array.isArray(x.acts)) throw 0;
    const have = new Set(acts.map(a => a.id)), all = x.acts.map(cleanAct), good = all.filter(a => a && !have.has(a.id)), bad = all.filter(a => !a).length;
    await write('acts', s => good.forEach(a => s.put(a))); acts.push(...good); sortActs();
    note(`${good.length} ${good.length === 1 ? 'activity' : 'activities'} restored${bad ? `, ${bad} could not be read` : ''}${all.length - bad - good.length ? `, ${all.length - bad - good.length} already here` : ''}.`, 7000);
  } catch (e) { note(e === 0 || e instanceof SyntaxError ? 'This is not a Tara backup file.' : 'The backup could not be restored. The device may be full.', 6000); }
}

/* ---------- Moving between screens ---------- */
function tabs() {
  const h = location.hash, t = h === '#/record' ? 'record' : h === '#/progress' ? 'progress' : 'home', on = live.state !== 'idle';
  $$('#tabs a').forEach(a => a.dataset.tab === t ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  $('.rec').classList.toggle('busy', live.state === 'on'); const s = live.state === 'on' ? 'Recording' : on ? 'Paused' : 'Record'; if ($('#recTab').textContent !== s) $('#recTab').textContent = s;
}
function route() {
  if (dlg.open) dlg.close(); dropMap(); document.body.classList.remove('recording'); const h = location.hash;
  if (h !== '#/record' && live.state !== 'on') watchOff();      // GPS is only on when it is needed
  if (h === '#/record') showRecord(); else if (h === '#/progress') progress(); else if (h === '#/settings') settingsPage(); else if (h.startsWith('#/a/')) detail(h.slice(4)); else home();
  tabs(); scrollTo(0, 0); page.focus({ preventScroll: true });
}
addEventListener('hashchange', route);
(async () => {
  try { db = await openDb(); acts = await done(db.transaction('acts').objectStore('acts').getAll()); sortActs(); const s = await kvGet('settings'); for (const k in settings) if (s && typeof s[k] === typeof settings[k]) settings[k] = s[k]; if (!Core.SPORTS[settings.sport]) settings.sport = 'run'; }
  catch { storeBad = true; }
  if (db) await recover(); route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
