/* Tara: all the maths. No page code here, so it can be tested on its own. */
(function (root) {
  'use strict';
  // max: faster than this is a GPS mistake. min: slower than this is standing still. Metres per second.
  const SPORTS = {
    run: { name: 'Run', max: 9, min: 0.6, pace: true },
    ride: { name: 'Ride', max: 28, min: 1.0, pace: false },
    walk: { name: 'Walk', max: 4, min: 0.4, pace: true },
  };
  const WEAK = 40;          // metres; a position less certain than this is not used
  const GAP = 20;           // seconds without a position that count as a gap
  const EFFORTS = [[400, '400 m'], [1000, '1 km'], [5000, '5 km'], [10000, '10 km'], [21097.5, 'Half marathon'], [42195, 'Marathon']];
  const rad = Math.PI / 180;

  // Points are [time ms, lat, lon, altitude or null, accuracy m]
  function dist(a, b) {
    const dLat = (b[1] - a[1]) * rad, dLon = (b[2] - a[2]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
    return 12742017.6 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const okPoint = p => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]) && Math.abs(p[1]) <= 90 && Math.abs(p[2]) <= 180;

  /* Turns raw positions into a clean track. Standing still adds nothing, jumps are dropped,
     and a pause starts a new piece so the way between the pieces is never counted. */
  class Tracker {
    constructor(sport, saved) {
      this.sport = SPORTS[sport] ? sport : 'run';
      this.segs = saved ? saved.segs : [];
      this.open = saved ? !!saved.open : false;
      this.dist = 0; this.moving = 0; this.gaps = 0; this.bad = [];
      for (const s of this.segs) for (let i = 1; i < s.length; i++) this._count(s[i - 1], s[i]);
    }
    get last() { const s = this.segs[this.segs.length - 1]; return this.open && s ? s[s.length - 1] : null; }
    _count(a, b) {
      const d = dist(a, b), dt = (b[0] - a[0]) / 1000;
      this.dist += d; this.moving += moveTime(d, dt, this.sport);
      if (dt > GAP && d > 60) this.gaps++;
    }
    add(p) {
      if (!okPoint(p)) return 'bad';
      if (p[4] > WEAK) return 'weak';
      const a = this.last;
      if (!a) { this.segs.push([p]); this.open = true; this.bad = []; return 'start'; }
      const dt = (p[0] - a[0]) / 1000;
      if (dt <= 0) return 'old';
      const d = dist(a, p), max = SPORTS[this.sport].max;
      // The accuracy of both positions can explain part of the distance, so only a clear excess is a jump
      if (Math.max(0, d - (a[4] || 0) - (p[4] || 0)) / dt > max || (d / dt > max * 1.6 && d > 30)) {
        const b = this.bad[this.bad.length - 1];
        if (b && p[0] > b[0] && dist(b, p) / ((p[0] - b[0]) / 1000) <= max) this.bad.push(p); else this.bad = [p];
        if (this.bad.length >= 5) { this.segs.push([p]); this.bad = []; return 'restart'; }  // it was the old position that was wrong
        return 'jump';
      }
      this.bad = [];
      if (d < Math.min(15, Math.max(4, (p[4] || 0) * 0.7))) return 'still';
      this._count(a, p);
      this.segs[this.segs.length - 1].push(p);
      return 'ok';
    }
    pause() { this.open = false; this.bad = []; }
    speedNow(now, win = 20) {       // over about the last 20 seconds
      const s = this.segs[this.segs.length - 1];
      if (!this.open || !s || s.length < 2 || (now - s[s.length - 1][0]) / 1000 > 12) return 0;
      let d = 0, i = s.length - 1;
      while (i > 0 && (s[s.length - 1][0] - s[i][0]) / 1000 < win) { d += dist(s[i - 1], s[i]); i--; }
      const dt = (s[s.length - 1][0] - s[i][0]) / 1000;
      return dt > 0 ? d / dt : 0;
    }
    save() { return { segs: this.segs, open: this.open }; }
  }
  // A leg that includes a stop counts only the time that its distance needs at the slowest moving speed
  function moveTime(d, dt, sport) { return Math.min(dt, d / SPORTS[sport].min); }

  // One row per point: time, distance so far, moving time so far, altitude, and if a new piece starts here
  function flatten(segs, sport) {
    const out = []; let d = 0, m = 0;
    for (const s of segs) s.forEach((p, i) => {
      if (i) { const x = dist(s[i - 1], p); d += x; m += moveTime(x, (p[0] - s[i - 1][0]) / 1000, sport); }
      out.push({ t: p[0], lat: p[1], lon: p[2], alt: p[3], d, m, cut: i === 0 });
    });
    return out;
  }
  function smoothAlt(rows) {
    const n = rows.length, out = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      const w = [];
      for (let j = Math.max(0, i - 4); j <= Math.min(n - 1, i + 4); j++) if (Number.isFinite(rows[j].alt)) w.push(rows[j].alt);
      if (w.length) { w.sort((a, b) => a - b); const c = w.slice(Math.floor(w.length / 4), Math.ceil(w.length * 3 / 4)); out[i] = c.reduce((a, b) => a + b, 0) / c.length; }
    }
    return out;
  }
  function climb(alts, step = 4) {     // changes under 4 m are GPS noise
    let ref = null, up = 0;
    for (const a of alts) {
      if (a === null) continue;
      if (ref === null) { ref = a; continue; }
      if (a - ref >= step) { up += a - ref; ref = a; } else if (a < ref) ref = ref - a >= step ? a : ref;
    }
    return up;
  }
  const mix = (a, b, k) => a + (b - a) * k;
  function atDist(rows, target, key) {
    let lo = 0, hi = rows.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (rows[mid].d < target) lo = mid + 1; else hi = mid; }
    if (!lo) return rows[0][key];
    const a = rows[lo - 1], b = rows[lo];
    return b.d === a.d ? b[key] : mix(a[key], b[key], (target - a.d) / (b.d - a.d));
  }
  function splits(rows, unit = 1000) {
    if (!rows.length) return [];
    const total = rows[rows.length - 1].d, out = []; let prev = 0;
    for (let k = 1; k * unit <= total + 1e-6; k++) { const m = atDist(rows, k * unit, 'm'); out.push({ n: k, d: unit, s: m - prev }); prev = m; }
    const rest = total - out.length * unit;
    if (rest >= 50) out.push({ n: out.length + 1, d: rest, s: rows[rows.length - 1].m - prev, part: true });
    return out;
  }
  // Fastest stretch of a given length by the clock, so pauses count against it
  function bestEffort(rows, len) {
    const n = rows.length; if (n < 2 || rows[n - 1].d < len) return null;
    let i = 0, best = Infinity;
    for (let j = 1; j < n; j++) {
      const from = rows[j].d - len; if (from < 0) continue;
      while (i + 1 < j && rows[i + 1].d <= from) i++;
      const a = rows[i], b = rows[i + 1], t0 = b.d === a.d ? a.t : mix(a.t, b.t, (from - a.d) / (b.d - a.d));
      best = Math.min(best, (rows[j].t - t0) / 1000);
    }
    return best === Infinity ? null : best;
  }
  function topSpeed(rows, win = 15) {
    let i = 0, top = 0;
    for (let j = 1; j < rows.length; j++) {
      if (rows[j].cut) { i = j; continue; }
      while (i + 1 < j && (rows[j].t - rows[i + 1].t) / 1000 >= win) i++;
      const dt = (rows[j].t - rows[i].t) / 1000; if (dt >= win) top = Math.max(top, (rows[j].d - rows[i].d) / dt);
    }
    return top;
  }
  function summarize(segs, sport, start, end) {
    const rows = flatten(segs, sport), z = rows[rows.length - 1], best = {};
    for (const [len] of EFFORTS) { const s = bestEffort(rows, len); if (s) best[len] = Math.round(s * 10) / 10; }
    return { dist: z ? z.d : 0, moving: z ? z.m : 0, elapsed: Math.max(0, (end - start) / 1000), gain: Math.round(climb(smoothAlt(rows))), hasAlt: rows.some(r => Number.isFinite(r.alt)), top: topSpeed(rows), best };
  }

  // Weeks start on Monday, in the phone's own time zone
  function weekStart(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); }
  function shiftWeek(ms, n) { const d = new Date(ms); d.setDate(d.getDate() + 7 * n); return d.getTime(); }
  function weeks(acts, now, count = 12) {
    const first = shiftWeek(weekStart(now), 1 - count), out = [];
    for (let i = 0; i < count; i++) out.push({ at: shiftWeek(first, i), dist: 0, moving: 0, n: 0, gain: 0 });
    for (const a of acts) { const w = out.find(x => x.at === weekStart(a.start)); if (w) { w.dist += a.sum.dist; w.moving += a.sum.moving; w.gain += a.sum.gain || 0; w.n++; } }
    return out;
  }
  function streak(acts, now) {         // weeks in a row; this week may still be empty
    const have = new Set(acts.map(a => weekStart(a.start))); let w = weekStart(now), n = 0;
    if (!have.has(w)) w = shiftWeek(w, -1);
    while (have.has(w)) { n++; w = shiftWeek(w, -1); }
    return n;
  }
  function records(acts) {
    const out = { best: {}, longest: null, climb: null };
    for (const a of acts) {
      if (!out.longest || a.sum.dist > out.longest.sum.dist) out.longest = a;
      if (a.sum.gain && (!out.climb || a.sum.gain > out.climb.sum.gain)) out.climb = a;
      for (const [len] of EFFORTS) { const s = a.sum.best && a.sum.best[len]; if (s && (!out.best[len] || s < out.best[len].s)) out.best[len] = { s, a }; }
    }
    return out;
  }

  // For pictures: leaves out the first and last metres, so a home address does not show
  function trimEnds(segs, cut) {
    const rows = flatten(segs, 'run'), total = rows.length ? rows[rows.length - 1].d : 0;
    if (total < cut * 3) return [];
    const out = []; for (const r of rows) { if (r.d < cut || r.d > total - cut) continue; if (r.cut || !out.length) out.push([]); out[out.length - 1].push([r.t, r.lat, r.lon, r.alt, 0]); }
    return out.filter(s => s.length > 1);
  }

  function clock(s) { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; }
  function km(m, digits = 2) { return (Math.floor(m / 1000 * 10 ** digits + 1e-9) / 10 ** digits).toFixed(digits); }
  function pace(mps) { if (!(mps > 0.2)) return '–'; const s = Math.round(1000 / mps); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function rate(mps, sport) { return SPORTS[sport].pace ? { v: pace(mps), u: '/km' } : { v: mps > 0.2 ? (mps * 3.6).toFixed(1) : '–', u: 'km/h' }; }

  const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const unxml = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  function toGPX(a) {
    const type = { run: 'running', ride: 'cycling', walk: 'walking' }[a.sport];
    return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Tara" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${xml(a.name)}</name><type>${type}</type>\n` +
      a.segs.map(s => '<trkseg>\n' + s.map(p => `<trkpt lat="${p[1].toFixed(6)}" lon="${p[2].toFixed(6)}">${Number.isFinite(p[3]) ? `<ele>${p[3].toFixed(1)}</ele>` : ''}<time>${new Date(p[0]).toISOString()}</time></trkpt>`).join('\n') + '\n</trkseg>').join('\n') + '\n</trk>\n</gpx>\n';
  }
  function fromGPX(text) {
    if (!/<gpx[\s>]/i.test(text)) throw new Error('This is not a GPX file.');
    const tag = (s, n) => { const m = s.match(new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`, 'i')); return m ? unxml(m[1]).trim() : ''; };
    const trk = (text.match(/<trk[\s>][\s\S]*?<\/trk>/i) || [''])[0], raw = [];
    let timed = 0, all = 0;
    for (const s of trk.match(/<trkseg[\s>][\s\S]*?<\/trkseg>/gi) || []) {
      const seg = [];
      for (const p of s.match(/<trkpt\s[\s\S]*?(?:<\/trkpt>|\/>(?=\s*<(?:trkpt|\/trkseg)))/gi) || []) {
        const lat = (p.match(/\slat=["']([^"']+)/i) || [])[1], lon = (p.match(/\slon=["']([^"']+)/i) || [])[1], e = tag(p, 'ele'), t = Date.parse(tag(p, 'time'));
        all++; if (Number.isFinite(t)) timed++;
        const q = [t, parseFloat(lat), parseFloat(lon), e === '' || !Number.isFinite(+e) ? null : +e, 5];
        if (okPoint(q)) seg.push(q);
      }
      if (seg.length) raw.push(seg);
    }
    if (!all) throw new Error('There is no recorded track in this file.');
    if (!timed) throw new Error('This file has a route but no times, so there is no activity to read.');
    const type = tag(trk, 'type').toLowerCase(); let sport = /cycl|bik|ride/.test(type) || type === '1' ? 'ride' : /walk|hik/.test(type) || type === '10' ? 'walk' : /run/.test(type) || type === '9' ? 'run' : null;
    if (!sport) {                      // guess from the middle speed
      const v = []; for (const s of raw) for (let i = 5; i < s.length; i += 5) { const dt = (s[i][0] - s[i - 5][0]) / 1000; if (dt > 0) v.push(dist(s[i - 5], s[i]) / dt); }
      v.sort((a, b) => a - b); const m = v[v.length >> 1] || 0; sport = m > 4.8 ? 'ride' : m > 1.95 ? 'run' : 'walk';
    }
    const tr = new Tracker(sport); for (const s of raw) { for (const p of s) tr.add(p); tr.pause(); }
    const segs = tr.segs.filter(s => s.length > 1); if (!segs.length) throw new Error('This file has no movement in it.');
    return { name: tag(trk, 'name').slice(0, 80), sport, segs, start: raw[0][0][0], end: raw[raw.length - 1].slice(-1)[0][0] };
  }

  const api = { SPORTS, EFFORTS, WEAK, GAP, dist, atDist, Tracker, flatten, smoothAlt, climb, splits, bestEffort, topSpeed, summarize, weekStart, shiftWeek, weeks, streak, records, trimEnds, clock, km, pace, rate, toGPX, fromGPX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
