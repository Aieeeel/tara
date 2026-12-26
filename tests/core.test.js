const { test } = require('node:test'); const A = require('node:assert'); const C = require('../app/core.js');
const M = 1 / 111194.93;                       // degrees of latitude per metre
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5; const gauss = () => rnd() + rnd() + rnd() + rnd();
const T0 = Date.parse('2026-12-21T06:00:00+08:00');
const pt = (s, m, o = {}) => [T0 + s * 1000, 14.6 + m * M + (o.n || 0) * M, 121 + (o.e || 0) * M, o.alt ?? null, o.acc ?? 5];
const near = (a, b, pct) => A.ok(Math.abs(a - b) <= Math.abs(b) * pct / 100, `${a} is not within ${pct}% of ${b}`);
const run = (sport, pts) => { const t = new C.Tracker(sport); const r = pts.map(p => t.add(p)); return { t, r }; };
const line = (secs, v, o = {}) => Array.from({ length: secs + 1 }, (_, s) => pt(s, s * v, typeof o === 'function' ? o(s) : o));

test('steady 5 km at 5:00/km', () => {
  const { t } = run('run', line(1500, 1000 / 300)); const s = C.summarize(t.segs, 'run', T0, T0 + 1500e3);
  near(s.dist, 5000, 0.2); near(s.moving, 1500, 0.3); near(s.best[1000], 300, 0.5); near(s.top, 1000 / 300, 1);
  const sp = C.splits(C.flatten(t.segs, 'run')); for (const x of sp.filter(x => !x.part)) near(x.s, 300, 0.5);
  A.equal(C.pace(s.dist / s.moving), '5:00');
});
test('noisy GPS stays within 4%', () => { for (const [sp, v] of [['run', 3.2], ['ride', 7], ['walk', 1.4]]) { const { t } = run(sp, line(1200, v, () => ({ n: gauss() * 1.2, e: gauss() * 1.2, acc: 6 }))); near(t.dist, 1200 * v, 4); } });
test('standing still adds next to nothing', () => { const { t } = run('run', line(600, 0, () => ({ n: gauss() * 1.5, e: gauss() * 1.5, acc: 8 }))); A.ok(t.dist < 40, 'drift ' + t.dist); });
test('a stop does not count as moving time', () => { const a = line(300, 3), b = Array.from({ length: 301 }, (_, i) => pt(300 + i, 900)), c = Array.from({ length: 300 }, (_, i) => pt(601 + i, 900 + (i + 1) * 3)); const { t } = run('run', [...a, ...b, ...c]); near(t.dist, 1800, 1); near(t.moving, 600, 2); });
test('one wild position is dropped', () => { const p = line(100, 3); p[50] = pt(50, 150, { e: 800 }); const { t, r } = run('run', p); A.equal(r[50], 'jump'); near(t.dist, 300, 1.5); });
test('a wrong first position heals itself', () => { const p = line(200, 3); p[0] = pt(0, -3000); const { t, r } = run('run', p); A.ok(r.includes('restart')); near(t.dist, 580, 3); });
test('weak positions are not used', () => { const { t, r } = run('run', line(50, 3, { acc: 90 })); A.ok(r.every(x => x === 'weak')); A.equal(t.segs.length, 0); });
test('moving while paused is not counted', () => { const t = new C.Tracker('run'); line(100, 3).forEach(p => t.add(p)); t.pause(); Array.from({ length: 100 }, (_, i) => pt(400 + i, 2000 + 3 * i)).forEach(p => t.add(p)); near(t.dist, 597, 2); A.equal(t.segs.length, 2); });
test('a screen-off gap is a straight line and is marked', () => { const p = line(300, 3).filter((_, i) => i < 100 || i > 200); const { t } = run('run', p); near(t.dist, 900, 1); A.equal(t.gaps, 1); });
test('saved and reopened gives the same totals', () => { const { t } = run('ride', line(500, 6)); const u = new C.Tracker('ride', JSON.parse(JSON.stringify(t.save()))); near(u.dist, t.dist, 0.001); near(u.moving, t.moving, 0.001); A.equal(u.add(pt(501, 3010)), 'ok'); });
test('fastest kilometre is found inside a longer run', () => { const p = []; let m = 0; for (let s = 0; s <= 1600; s++) { p.push(pt(s, m)); m += s >= 500 && s < 750 ? 4 : 2.8; } const { t } = run('run', p); near(C.bestEffort(C.flatten(t.segs, 'run'), 1000), 250, 1); });
test('a pause counts against a fastest time', () => { const t = new C.Tracker('run'); line(200, 3).forEach(p => t.add(p)); t.pause(); Array.from({ length: 201 }, (_, i) => pt(300 + i, 600 + 3 * i)).forEach(p => t.add(p)); near(C.bestEffort(C.flatten(t.segs, 'run'), 1000), 333 + 100, 2); });
test('too short for a record', () => { const { t } = run('run', line(300, 3)); A.equal(C.bestEffort(C.flatten(t.segs, 'run'), 1000), null); });
test('climbing: a 50 m hill, and none on noisy flat ground', () => {
  const hill = line(600, 3, s => ({ alt: 20 + (s < 300 ? s / 6 : (600 - s) / 6) + gauss() })); near(C.climb(C.smoothAlt(C.flatten(run('run', hill).t.segs, 'run'))), 50, 12);
  const flat = line(1200, 3, () => ({ alt: 20 + gauss() * 2 })); A.ok(C.climb(C.smoothAlt(C.flatten(run('run', flat).t.segs, 'run'))) <= 8);
  A.equal(C.summarize(run('run', line(100, 3)).t.segs, 'run', T0, T0 + 1e5).hasAlt, false);
});
test('GPX out and back in', () => { const { t } = run('ride', line(600, 7, s => ({ alt: 10 + s / 60 }))); const a = { name: 'Ako & <b>"ikaw"</b>', sport: 'ride', segs: t.segs }; const g = C.fromGPX(C.toGPX(a)); A.equal(g.name, a.name); A.equal(g.sport, 'ride'); near(C.summarize(g.segs, 'ride', g.start, g.end).dist, t.dist, 0.3); A.equal(g.start, T0); });
test('GPX problems are explained', () => { A.throws(() => C.fromGPX('hello'), /not a GPX/); A.throws(() => C.fromGPX('<gpx><trk></trk></gpx>'), /no recorded track/); A.throws(() => C.fromGPX('<gpx><trk><trkseg><trkpt lat="1" lon="2"></trkpt></trkseg></trk></gpx>'), /no times/); });
test('GPX without a sport is guessed from speed', () => { const { t } = run('run', line(600, 3)); const x = C.toGPX({ name: 'x', sport: 'run', segs: t.segs }).replace(/<type>.*<\/type>/, ''); A.equal(C.fromGPX(x).sport, 'run'); });
test('weeks start on Monday, streak survives an empty current week', () => {
  const act = (d, km) => ({ start: new Date(d).getTime(), sum: { dist: km * 1000, moving: 1, gain: 0 } }), now = new Date('2026-12-27T20:00:00').getTime();
  const acts = [act('2026-12-21T00:10:00', 5), act('2026-12-20T23:50:00', 3), act('2026-12-08T07:00:00', 2)];
  const w = C.weeks(acts, now); A.equal(w.length, 12); A.equal(w[11].dist, 5000); A.equal(w[10].dist, 3000); A.equal(w[9].dist, 2000);
  A.equal(C.streak(acts, now), 3); A.equal(C.streak(acts, new Date('2026-12-28T09:00:00').getTime()), 3); A.equal(C.streak(acts, new Date('2027-01-05T09:00:00').getTime()), 0); A.equal(C.streak([], now), 0);
});
test('picture hides both ends of the route', () => { const { t } = run('run', line(600, 3)); const s = C.trimEnds(t.segs, 200); A.ok(C.dist(s[0][0], t.segs[0][0]) >= 195); near(C.flatten(s, 'run').at(-1).d, t.dist - 400, 2); A.deepEqual(C.trimEnds(run('run', line(100, 3)).t.segs, 200), []); });
test('writing times and distances', () => { A.equal(C.clock(59.6), '1:00'); A.equal(C.clock(3661), '1:01:01'); A.equal(C.km(4999), '4.99'); A.equal(C.km(5000), '5.00'); A.equal(C.pace(0), '–'); A.equal(C.rate(10, 'ride').v, '36.0'); });
