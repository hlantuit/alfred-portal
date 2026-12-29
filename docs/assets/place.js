/* ALFRED portal: the page of one place.
   Forecasts, measurements, warnings, rivers and images come straight from the public services. Only the sea level
   models, river history, webcam addresses and the season come from files that the portal's update job writes.
   Each block loads and fails on its own. */
(() => {
'use strict';
const A = window.ALFRED;
const { S, $, $$, num, plus, big, lo, hi, clamp, esc, cap, nb, r1, text, getJSON, clock, NOW, MONTHS, D, hm, dow, dm, dms, stamp, dayNo, midnight, utcDay, sec, partOfDay,
  from8, short16, arrow, temps, sky, windWord, RAD, sun, light, nextDay, lines, bulletin, SAT, passes, copy } = A;
const fail = (q, msg) => $$(q).forEach(e => { e.innerHTML = `<p class="fine">${msg}</p>`; });
const fresh = n => `?${Math.floor(NOW() / n)}`;        // a new address every n seconds, so that no old copy is shown

/* ------------------------------------------------------------------ forecast */
/* The two requests are written by scripts/build_pages.py: first GEM of Environment Canada (gaps filled by the
   best local model), then five other models for the range. */
const [URL_MAIN, URL_RANGE] = S.urls;
let SAVED = null;                                      // set when an older copy is shown
let OBS = null;                                        // the newest measurement of the station
let F = null;                                          // the forecast, one array per quantity, one value per hour

function fromService(a) {
  const h = a.hourly, own = h.temperature_2m_gem_seamless || []; let n = own.length; while (n && own[n - 1] == null) n--;
  if (n < 48) n = h.time.length;                       // the main model ends some hours before day ten does: stop there, another model would make a jump
  const pick = v => { const g = h[v + '_gem_seamless'] || [], m = h[v + '_best_match'] || []; return h.time.slice(0, n).map((_, i) => g[i] ?? m[i] ?? null); };
  return { off: a.utc_offset_seconds, t0: h.time[0], temp: pick('temperature_2m'), rh: pick('relative_humidity_2m'), rain: pick('rain'), snow: pick('snowfall'), prec: pick('precipitation'),
    pres: pick('pressure_msl'), cloud: pick('cloud_cover'), vis: pick('visibility'), wind: pick('wind_speed_10m'), dir: pick('wind_direction_10m'), gust: pick('wind_gusts_10m'),
    depth: pick('snow_depth'), depth2: (h.snow_depth_best_match || []).slice(0, n) };
}
function build(q, b) {
  clock.off = q.off;
  const T = q.temp.map((_, i) => q.t0 + i * 3600), f = { ...q, t: T, prec: q.prec.map(v => v == null ? null : Math.max(0, v)) }, skip = b ? Math.round((T[0] - b.hourly.time[0]) / 3600) : 0;
  f.chill = f.temp.map((v, i) => windChill(v, f.wind[i]));
  f.fog = f.vis.map(fogRisk);
  const range = (own, v) => {
    const all = [f[own]], least = own === 'temp' ? -Infinity : 0; if (b) for (const k in b.hourly) if (k.startsWith(v + '_')) all.push(skip > 0 ? b.hourly[k].slice(skip) : b.hourly[k]);
    return { lo: T.map((_, i) => Math.max(least, lo(all.map(x => x[i])))), hi: T.map((_, i) => hi(all.map(x => x[i]))), n: all.length };
  };
  f.rTemp = range('temp', 'temperature_2m'); f.rWind = range('wind', 'wind_speed_10m'); f.rGust = range('gust', 'wind_gusts_10m'); f.rPrec = range('prec', 'precipitation');
  f.models = f.rTemp.n;
  return f;
}
/* Canadian wind chill index (Environment Canada), only defined at or below 0 degrees and from 5 km/h */
const windChill = (t, v) => t == null || v == null ? null : t > 0 || v < 5 ? t : 13.12 + 0.6215 * t - 11.37 * v ** 0.16 + 0.3965 * t * v ** 0.16;
/* fog risk 0 to 1 from the forecast visibility in metres */
function fogRisk(v) {
  if (v == null) return null;
  const k = [[10000, .02], [5000, .05], [2000, .15], [1000, .30], [500, .50], [200, .70], [0, 1]];
  if (v >= 10000) return 0;
  for (let i = 1; i < k.length; i++) if (v >= k[i][0]) return k[i - 1][1] + (k[i - 1][0] - v) / (k[i - 1][0] - k[i][0]) * (k[i][1] - k[i - 1][1]);
  return 1;
}
const FOG = [[.08, 'clear'], [.20, 'possible'], [.40, 'likely'], [9, 'dense']];
const fogClass = p => p == null ? null : FOG.findIndex(f => p <= f[0]);
const drifting = (wind, temp) => wind >= 28 && temp < -3;      // poor visibility in cold wind is blowing snow, not fog

const near = t => clamp(Math.round((t - F.t[0]) / 3600), 0, F.t.length - 1);
function at(arr, t) {                                  // value between two hours
  const x = (t - F.t[0]) / 3600, i = clamp(Math.floor(x), 0, arr.length - 2), a = arr[i], b = arr[i + 1];
  return a == null || b == null ? a ?? b : a + (b - a) * clamp(x - i, 0, 1);
}
function span(t0, t1) {                                // summary of a stretch of time
  const I = []; F.t.forEach((t, i) => { if (t >= t0 && t < t1) I.push(i); });
  const g = a => I.map(i => a[i]), top = a => { let k = -1; for (const i of I) if (a[i] != null && (k < 0 || a[i] > a[k])) k = i; return k; };
  const s = a => g(a).reduce((x, v) => x + (v || 0), 0);
  const iw = top(F.wind), ig = top(F.gust), ifo = top(F.fog);
  return {
    I, tmin: lo(g(F.temp)), tmax: hi(g(F.temp)), rmin: lo(g(F.rTemp.lo)), rmax: hi(g(F.rTemp.hi)), wind: F.wind[iw], iw, gust: F.gust[ig], ig, gustMax: hi(g(F.rGust.hi)), gustLo: F.rGust.lo[ig],
    dir: F.dir[iw], snow: s(F.snow), rain: s(F.rain), prec: s(F.prec), pLo: s(F.rPrec.lo), pHi: s(F.rPrec.hi), cloud: g(F.cloud).reduce((x, v) => x + (v || 0), 0) / (I.length || 1), chill: lo(g(F.chill)),
    fog: ifo < 0 ? 0 : F.fog[ifo], ifo, foggy: I.filter(i => F.fog[i] > .4).length, misty: I.filter(i => F.fog[i] > .2).length,
  };
}

/* ------------------------------------------------------------------ words */
const freeze = w => w > -28 ? '' : w > -40 ? 'skin freezes in 10 to 30 minutes' : w > -48 ? 'skin freezes in 5 to 10 minutes' : w > -55 ? 'skin freezes in 2 to 5 minutes' : 'skin freezes in under 2 minutes';

/* a storm can be stronger than its forecast: then the measurement comes first */
const stronger = p => { const top = OBS ? Math.max(OBS.gust || 0, OBS.wind || 0) : 0; return OBS && NOW() - OBS.t < 9000 && OBS.dir != null && top >= 40 && (top > p.gust + 8 || OBS.wind > p.wind + 12) ? { ...OBS, top } : null; };
function weatherSentence(p, t0, t1) {
  const out = [], long = t1 - t0 > 30 * 3600;
  const when = i => long ? `${dow(F.t[i])} ${partOfDay(F.t[i]).replace('in the ', '')}` : `around ${hm(F.t[i])}`;
  out.push(cap(temps(p.tmin, p.tmax)) + (long ? '.' : `, ${sky(p.cloud)}.`));
  if (p.rain >= 0.5 && p.snow >= 0.5) out.push(`Rain and snow, about ${num(p.prec)} mm in all.`);
  else if (p.rain >= 0.5) out.push(`Rain, about ${num(p.rain, p.rain < 3 ? 1 : 0)} mm.`);
  else if (p.snow >= 0.5) out.push(`About ${num(p.snow, p.snow < 2 ? 1 : 0)} cm of snow.`);
  const o = t0 <= NOW() ? stronger(p) : null;
  if (o) out.push(`${cap(windWord(o.top))} from the ${from8(o.dir)}: ${num(o.wind)} km/h${o.top > o.wind + 4 ? `, gusts ${num(o.top)}` : ''}, measured at ${hm(o.t)}. The forecast is lower: up to ${num(p.wind)} km/h, gusts ${num(p.gust)}.`);
  else if (p.gust < 25) out.push('Little wind.');
  else out.push(`${cap(windWord(p.gust))} from the ${from8(p.dir)}, up to ${num(p.wind)} km/h, gusts ${num(p.gust)}, strongest ${when(p.ig)}.`);
  const w = o ? o.wind : p.wind, drift = drifting(F.wind[p.ifo], F.temp[p.ifo]);
  if (w >= 38 && p.tmax < -3 && F.depth[p.iw] > (w >= 60 ? .005 : .05)) out.push(`Blowing snow ${w >= 60 ? 'likely' : 'possible'}.`);
  if (drift) { if (p.misty > 2 && !out[out.length - 1].startsWith('Blowing')) out.push(`Poor visibility in blowing snow ${when(p.ifo)}.`); }
  else if (p.foggy > 2) out.push(`Dense fog possible ${when(p.ifo)}.`);
  else if (p.misty > 2) out.push(`Fog likely ${when(p.ifo)}.`);
  if (p.chill <= -28) out.push(`Wind chill down to ${num(p.chill)}: ${freeze(p.chill)}.`);
  return out.join(' ');
}
function lightSentence(t) {
  const L = light(t);
  const dusk = L.dusk ? `twilight today from ${hm(L.dusk[0])} to ${hm(L.dusk[1])}` : 'no twilight today';
  if (!L.day) return `The sun stays below the horizon until ${dm(nextDay(t, x => x.day))}. ${cap(dusk)}.`;
  if (L.day[2]) return `The sun is up day and night until ${dm(nextDay(t, x => !x.day || !x.day[2]))}.`;
  return `Sun up from ${hm(L.day[0])} to ${hm(L.day[1])}` + (L.dusk && !L.dusk[2] ? `, twilight from ${hm(L.dusk[0])} to ${hm(L.dusk[1])}.` : ', and it does not get dark at night.');
}
function weatherLines() {
  const t = NOW(), m = midnight(t), late = D(t).getUTCHours() >= 17;
  const first = late ? [t - 1800, m + 30 * 3600, 'Tonight'] : [t - 1800, m + 86400, 'Today'];
  lines.a = [first[2], weatherSentence(span(first[0], first[1]), first[0], first[1])];
  const d1 = m + 86400;
  lines.b = [dow(d1), weatherSentence(span(d1, d1 + 86400), d1, d1 + 86400)];
  lines.c = [`${dow(d1 + 86400)} to ${dow(d1 + 3 * 86400)}`, weatherSentence(span(d1 + 86400, d1 + 4 * 86400), d1 + 86400, d1 + 4 * 86400)];
  lines.light = ['Light', lightSentence(t)];
  $('#written').textContent = (SAVED ? `The forecast service does not answer right now. This is the forecast of ${dow(SAVED)} ${hm(SAVED)}.` : `Written automatically from the forecasts below, ${dow(t)} ${hm(t)}.`) + ` All times on this page are ${S.clock} time (UTC${num(clock.off / 3600)}).`;
  bulletin();
}

/* ------------------------------------------------------------------ now panel */
let SEA = null, RIVER = null;
const trend = d => d > 1 ? 'rising' : d < -1 ? 'falling' : 'steady';

function nowPanel() {
  if (!F && !OBS) return;
  const t = NOW(), o = OBS && t - OBS.t < 9000 ? OBS : null, L = light(t), v = k => F ? at(F[k], t) : null, i = F ? near(t) : 0;
  const temp = o ? o.temp : v('temp'), wind = o ? o.wind : v('wind'), gust = o && o.gust != null ? o.gust : v('gust'), dir = o && o.dir != null ? o.dir : F && F.dir[i], chill = windChill(temp, wind);
  $('#now-time').textContent = hm(t);
  $('#now-temp').innerHTML = `${num(temp)}<sup>°C</sup>`;
  $('#now-sky').textContent = [F && cap(sky(v('cloud'))), chill < temp - 1 && `wind chill ${num(chill)}`].filter(Boolean).join(', ');
  $('#now-src').textContent = o ? `Temperature and wind measured at ${S.station.name}, ${hm(o.t)}.` : SAVED ? `Forecast of ${dow(SAVED)} ${hm(SAVED)}.` : S.noStation;
  const facts = [['Wind', `${num(wind)}<small>km/h</small>${wind < 1.5 ? '' : arrow(dir)}`, wind < 1.5 ? 'calm' : `from the ${from8(dir)}${gust != null ? `, gusts ${num(Math.max(gust, wind))}` : ''}`]];
  if (F) {
    const vis = v('vis'), dep = [F.depth[i], F.depth2[i]].filter(x => x != null).map(x => x * 100).sort((a, b) => a - b), a = Math.round(dep[0]), b = Math.round(dep[dep.length - 1]);
    facts.push(['Visibility', vis == null ? '–' : vis >= 10000 ? '10+<small>km</small>' : vis >= 1000 ? `${num(vis / 1000, vis < 5000 ? 1 : 0)}<small>km</small>` : `${num(Math.round(vis / 50) * 50)}<small>m</small>`, (drifting(wind, temp) ? ['no fog expected', 'blowing snow possible', 'blowing snow likely', 'blowing snow likely'] : ['no fog expected', 'fog possible', 'fog likely', 'dense fog possible'])[fogClass(v('fog'))] || ''],
      ['Pressure', `${num(v('pres'))}<small>hPa</small>`, trend(v('pres') - at(F.pres, t - 3 * 3600))],
      ['Snow on the ground', dep.length ? (a === b ? num(a) : `${num(a)}–${num(b)}`) + '<small>cm</small>' : '–', dep.length ? 'model estimates' : '']);
  }
  if (SEA) facts.push(['Sea level', `${plus(SEA.now, 2)}<small>m</small>`, SEA.measured ? `measured at ${SEA.measured}` : 'against the yearly mean']);
  else if (RIVER) facts.push(['River level', `${num(RIVER.now, 2)}<small>m</small>`, RIVER.change]);
  facts.push(L.day ? ['Daylight', L.day[2] ? '24<small>h</small>' : `${num((L.day[1] - L.day[0]) / 3600)}<small>h</small>`, L.day[2] ? 'sun up all day' : `${hm(L.day[0])} to ${hm(L.day[1])}`]
    : ['Twilight', L.dusk ? `${num((L.dusk[1] - L.dusk[0]) / 3600, 0)}<small>h</small>` : 'none', L.dusk ? `${hm(L.dusk[0])} to ${hm(L.dusk[1])}` : 'polar night']);
  if (facts.length % 2 && F) facts.splice(4, 0, ['Humidity', `${num(v('rh'))}<small>%</small>`, 'of the air']);
  $('#now-facts').innerHTML = facts.map(f => `<div><dt>${f[0]}</dt><dd>${f[1]}<p class="sub">${esc(f[2])}</p></dd></div>`).join('');
}
async function station() {
  if (!S.station) return;
  try { const l = S.station.id ? await A.stationAlaska(S.station.id) : await A.stationsCanada(S.lon - .5, S.lat - .2, S.lon + .5, S.lat + .2); OBS = A.nearest(l, S.lat, S.lon, 60) || OBS; } catch {}
  nowPanel(); if (F && stronger({ gust: 0, wind: 0 })) { weatherLines(); strip(); fortyEight(); }
}
async function warnings() {
  const box = $('#now-warn'); let l;
  try {
    l = S.country === 'CA' ? (await A.warningsCanada(S.lon - .12, S.lat - .12, S.lon + .12, S.lat + .12)).filter(w => !w.rings.length || A.inside(w.rings, S.lon, S.lat)) : await A.warningsAlaska(S.lat, S.lon);
    l = [...new Map(l.map(w => [w.name, w])).values()];
  } catch { box.innerHTML = `<a href="${S.warnUrl}">Weather warnings: see ${S.warnName}</a>`; return; }
  box.classList.toggle('alarm', !!l.length); delete lines.warn;
  if (!l.length) box.innerHTML = `No <a href="${S.warnUrl}">weather warnings</a> in force.`;
  else {
    box.innerHTML = l.map(w => `<b>${esc(w.name)}</b>${w.until ? ', until ' + stamp(w.until) : ''}`).join('<br>') + `<br><a href="${S.warnUrl}">Full text at ${S.warnName}</a>`;
    lines.warn = ['Warning', l.map(w => w.name + (w.until ? `, until ${stamp(w.until)}` : '')).join('. ') + '.', true];
  }
  bulletin();
}

/* ------------------------------------------------------------------ charts */
const NS = 'http://www.w3.org/2000/svg';
const line = (x1, y1, x2, y2, c) => `<line class="${c}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
function ticks(a, b, n) {
  const raw = (b - a) / n, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 5, 10].map(k => k * p).find(k => k >= raw * .999), out = [];
  for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + 1e-9; v += s) out.push(Math.abs(v) < 1e-9 ? 0 : +v.toFixed(6));
  return out;
}
function path(pts) { let s = '', pen = false; for (const [x, y] of pts) { if (y == null || !isFinite(y)) { pen = false; continue; } s += (pen ? 'L' : 'M') + r1(x) + ' ' + r1(y); pen = true; } return s; }
function band(xs, a, b) { const k = xs.map((x, i) => [x, a[i], b[i]]).filter(p => isFinite(p[1]) && isFinite(p[2])); return k.length ? 'M' + k.map(p => r1(p[0]) + ' ' + r1(p[1])).join('L') + 'L' + k.reverse().map(p => r1(p[0]) + ' ' + r1(p[2])).join('L') + 'Z' : ''; }

/* rows of charts that share one time axis, one pointer line and one strip of daylight */
class Stack {
  constructor(host, o) {
    Object.assign(this, { host, L: 46, R: 14, hours: 6 }, o);
    const shut = host.stack ? host.stack.rows.filter(r => r.node && !r.node.open).map(r => r.title) : [], off = new AbortController();
    if (host.stack) host.stack.stop(); host.stack = this;
    host.classList.add('stack'); host.replaceChildren();
    this.top = this.svg(host);
    for (const r of this.rows) {
      if (r.none) { const p = document.createElement('p'); p.className = 'none'; p.innerHTML = `<b>${r.title}</b>${r.none}`; host.append(p); continue; }
      const d = document.createElement('details'); d.open = !shut.includes(r.title);
      d.innerHTML = `<summary><h3>${r.title}</h3><span class="unit">${r.unit || ''}</span><output></output></summary>`;
      r.out = $('output', d); r.node = d;
      if (r.opts) { const q = document.createElement('div'); q.className = 'opts'; r.opts(q, () => this.draw(true)); d.append(q); }
      r.svg = this.svg(d); host.append(d);
    }
    if (!this.dates) this.end = this.svg(host);
    const move = e => { const b = host.getBoundingClientRect(); this.point(this.inv(e.clientX - b.left)); };
    host.addEventListener('pointermove', move, { signal: off.signal }); host.addEventListener('pointerdown', move, { signal: off.signal });
    host.addEventListener('pointerleave', () => this.point(null), { signal: off.signal });
    const ro = new ResizeObserver(() => this.draw()); ro.observe(host);
    this.stop = () => { off.abort(); ro.disconnect(); };
    this.draw();
  }
  svg(p) { const s = document.createElementNS(NS, 'svg'); p.append(s); return s; }
  x(t) { return this.L + (t - this.from) / (this.to - this.from) * (this.W - this.L - this.R); }
  inv(px) { return clamp(this.from + (px - this.L) / (this.W - this.L - this.R) * (this.to - this.from), this.from, this.to); }
  shade(h) {
    if (this.dates) return '';
    if (!this.light) {
      this.light = []; const st = this.to - this.from > 4 * 86400 ? 1800 : 600;
      for (let t = this.from; t < this.to; t += st) { const e = sun(t), k = e > -.833 ? 0 : e > -6 ? 1 : 2, z = this.light[this.light.length - 1]; if (z && z.k === k) z.b = t + st; else this.light.push({ a: t, b: Math.min(this.to, t + st), k }); }
    }
    return this.light.filter(s => s.k).map(s => `<rect x="${r1(this.x(s.a))}" y="0" width="${r1(this.x(Math.min(s.b, this.to)) - this.x(s.a) + .3)}" height="${h}" fill="var(--${s.k === 1 ? 'dusk' : 'night'})"/>`).join('');
  }
  midnights() { const o = []; for (let t = midnight(this.from) + 86400; t < this.to; t += 86400) o.push(t); return o; }
  draw(force) {
    const W = this.host.clientWidth; if (!W || (W === this.W && !force)) return; this.W = W;
    const set = (s, h, inner) => { s.setAttribute('viewBox', `0 0 ${W} ${h}`); s.setAttribute('height', h); s.innerHTML = inner; };
    const all = this.midnights(), t = NOW(), xn = this.x(t), inside = t >= this.from && t <= this.to;
    let a = '', mids = all;
    if (this.dates) {                                  // a long time axis: only some dates
      const w = (W - this.L - this.R) / all.length, n = [1, 2, 3, 5, 7, 10, 14].find(k => k * w >= 62) || 14; mids = all.filter((_, i) => (all.length - 1 - i) % n === 0);
      mids.forEach((m, i) => { a += line(this.x(m), 4, this.x(m), 24, 'mid') + (this.x(m) < W - this.R - 34 ? text(this.x(m) + 6, 17, D(m).getUTCDate() < 8 || !i || n > 6 ? dms(m) : D(m).getUTCDate(), 'day') : ''); });
    } else {
      const starts = [this.from, ...all];
      starts.forEach((m, i) => { const x0 = this.x(m), x1 = this.x(starts[i + 1] ?? this.to), w = x1 - x0; if (w > 24) a += text(x0 + (i ? (w > 34 ? 6 : 3) : 0), 17, w > 128 ? `${dow(m + 7200)} ${dms(m + 7200)}` : w > 62 ? `${dow(m + 7200).slice(0, 3)} ${D(m + 7200).getUTCDate()}` : dow(m + 7200).slice(0, 2), 'day'); if (i) a += line(x0, 4, x0, 24, 'mid'); });
    }
    set(this.top, 24, a);
    for (const r of this.rows) {
      if (r.none) continue;
      const h = r.h, body = r.draw({ x: s => this.x(s), W, L: this.L, R: this.R, h, px: (this.W - this.L - this.R) / ((this.to - this.from) / 3600) });
      set(r.svg, h, this.shade(h) + mids.map(m => line(this.x(m), 0, this.x(m), h, this.dates ? 'grid' : 'mid')).join('') + body + (inside ? line(xn, 0, xn, h, 'nowline') : '') + `<line class="cross" y1="0" y2="${h}" visibility="hidden"/>`);
    }
    if (!this.dates) {
      let b = '';
      for (const s of this.light || []) b += `<rect x="${r1(this.x(s.a))}" y="1" width="${r1(this.x(s.b) - this.x(s.a))}" height="8" fill="${['#fff', '#8b979f', '#0f1417'][s.k]}"/>`;
      b += `<rect x="${this.L}" y="1" width="${W - this.L - this.R}" height="8" fill="none" stroke="#0f1417"/>`;
      const every = this.hours * ((W - this.L - this.R) / (this.to - this.from) * this.hours * 3600 < 46 ? 2 : 1) * 3600;
      if (this.hours) for (let q = Math.ceil((this.from + clock.off) / every) * every - clock.off; q <= this.to; q += every) { const x = this.x(q); if (Math.abs(x - xn) > 26 || !inside) b += text(x, 25, hm(q), '', 'middle'); }
      if (inside) b += line(xn, 0, xn, 11, 'nowline') + text(xn, 25, 'now', 'now', 'middle');
      set(this.end, this.hours ? 30 : 28, b);
    }
    this.point(null);
  }
  point(t) {
    for (const s of $$('.cross', this.host)) { if (t == null) s.setAttribute('visibility', 'hidden'); else { s.setAttribute('x1', this.x(t)); s.setAttribute('x2', this.x(t)); s.setAttribute('visibility', 'visible'); } }
    const q = t ?? clamp(NOW(), this.from, this.to);
    for (const r of this.rows) if (r.out) r.out.innerHTML = r.read(q, t == null);
  }
}
const label = (t, live) => live ? 'now ' : `${dow(t).slice(0, 3)} ${hm(t)}&ensp;`;
const grid = (c, tk, y, f) => tk.map(v => line(c.L, r1(y(v)), c.W - c.R, r1(y(v)), v === 0 ? 'mid' : 'grid') + text(c.L - 8, y(v) + 4.5, f ? f(v) : num(v), '', 'end')).join('');

/* the forecast rows, used for 48 hours and for ten days */
function weatherRows(from, to, long) {
  const I = F.t.map((_, i) => i).filter(i => F.t[i] >= from - 1 && F.t[i] <= to + 1), T = I.map(i => F.t[i]), g = a => I.map(i => a[i]);
  const mark = (c, i, y, s, up) => { const x = clamp(c.x(F.t[i]), c.L + 16, c.W - c.R - 16); return text(x, up ? y - 7 : y + 16, s, 'v', 'middle'); };
  const ends = (a, up) => { let k = I[0]; for (const i of I) if (a[i] != null && (a[k] == null || (up ? a[i] > a[k] : a[i] < a[k]))) k = i; return k; };
  const rows = [];
  { const a = lo(g(F.rTemp.lo)), b = hi(g(F.rTemp.hi));
    rows.push({ title: 'Temperature', unit: F.models > 1 ? `°C, shaded: range of ${F.models} models` : '°C', h: long ? 158 : 176,
      draw(c) {
        const y = v => c.h - 20 - (v - a + 1) / (b - a + 2) * (c.h - 40), xs = T.map(c.x), p = path(I.map((i, k) => [xs[k], F.temp[i] == null ? null : y(F.temp[i])]));
        const y0 = clamp(y(0), 0, c.h), id = 'z' + Math.random().toString(36).slice(2, 8), i0 = ends(F.temp, false), i1 = ends(F.temp, true);
        return grid(c, ticks(a - 1, b + 1, 5), y) + `<path d="${band(xs, g(F.rTemp.lo).map(y), g(F.rTemp.hi).map(y))}" fill="var(--band)"/>`
          + `<clipPath id="${id}a"><rect x="0" y="0" width="${c.W}" height="${y0}"/></clipPath><clipPath id="${id}b"><rect x="0" y="${y0}" width="${c.W}" height="${c.h - y0}"/></clipPath>`
          + `<path d="${p}" clip-path="url(#${id}a)" fill="none" stroke="var(--red)" stroke-width="2.4"/><path d="${p}" clip-path="url(#${id}b)" fill="none" stroke="var(--blue)" stroke-width="2.4"/>`
          + mark(c, i0, y(F.temp[i0]), num(F.temp[i0]), false) + mark(c, i1, y(F.temp[i1]), num(F.temp[i1]), true);
      },
      read(t, live) { const i = near(t); return `${label(t, live)}<b>${num(live ? at(F.temp, t) : F.temp[i])} °C</b>${F.models > 1 ? `, models ${num(F.rTemp.lo[i])} to ${num(F.rTemp.hi[i])}` : ''}, wind chill ${num(live ? windChill(at(F.temp, t), at(F.wind, t)) : F.chill[i])}`; } }); }
  { const top = hi([...g(F.gust), ...g(F.rWind.hi)]), b = Math.max(30, top * 1.02);
    rows.push({ title: 'Wind and gusts', unit: 'km/h, thin line: gusts', h: long ? 142 : 150,
      draw(c) {
        const y = v => c.h - 6 - v / b * (c.h - 44), xs = T.map(c.x), k = ends(F.gust, true); let s = '', last = -99;
        for (const i of I) { const x = c.x(F.t[i]); if (D(F.t[i]).getUTCHours() % (long ? 6 : 3) || x - last < 27 || x < c.L + 9 || x > c.W - c.R - 8 || F.dir[i] == null) continue; last = x; s += `<g transform="translate(${r1(x)} 13) rotate(${Math.round(F.dir[i] + 180)})" stroke="var(--ink)" stroke-width="1.7" fill="none"><path d="M0 7V-7M-3.8-2.6 0-7 3.8-2.6"/></g>`; }
        return grid(c, ticks(0, b, 4), y) + `<path d="${band(xs, g(F.rWind.lo).map(y), g(F.rWind.hi).map(y))}" fill="var(--band)"/><path d="${path(I.map((i, n) => [xs[n], F.gust[i] == null ? null : y(F.gust[i])]))}" fill="none" stroke="var(--ink-3)" stroke-width="1.2"/><path d="${path(I.map((i, n) => [xs[n], F.wind[i] == null ? null : y(F.wind[i])]))}" fill="none" stroke="var(--ink)" stroke-width="2.4"/>` + s + mark(c, k, y(F.gust[k]), num(F.gust[k]), true);
      },
      read(t, live) { const i = near(t); return `${label(t, live)}<b>${num(live ? at(F.wind, t) : F.wind[i])} km/h</b> from the ${from8(F.dir[i])}, gusts ${num(F.gust[i])}`; } }); }
  { const st = long ? 6 : 1, bins = [], tot = I.reduce((s, i) => s + (F.prec[i] || 0), 0);
    for (let k = 0; k < I.length; k++) { const i = I[k], q = Math.floor((F.t[i] - 1 + clock.off) / (st * 3600)); let b = bins[bins.length - 1]; if (!b || b.q !== q) bins.push(b = { q, r: 0, s: 0, a: (q * st * 3600) - clock.off }); const p = F.prec[i] || 0, rn = Math.min(p, F.rain[i] || 0); b.r += rn; b.s += p - rn; }
    const m = Math.max(long ? 2 : 1, hi(bins.map(b => b.r + b.s)));
    if (tot < 0.2) rows.push({ title: 'Snow and rain', none: tot > 0.05 ? 'hardly any, less than 0.2 mm in all.' : 'none expected.' });
    else rows.push({ title: 'Snow and rain', unit: `mm of water per ${long ? '6 hours' : 'hour'}, open bars: snow`, h: 92,
      draw(c) {
        const y = v => c.h - 5 - v / m * (c.h - 16), w = Math.max(2, c.px * st - 2);
        return grid(c, ticks(0, m, 2), y, v => num(v, m < 2 && v % 1 ? 1 : 0)) + bins.map(b => { const x = c.x(b.a) + 1; if (x < c.L - 2) return ''; const a = y(b.r), z = y(b.r + b.s); return (b.r > .02 ? `<rect x="${r1(x)}" y="${r1(a)}" width="${r1(w)}" height="${r1(y(0) - a)}" fill="var(--blue)"/>` : '') + (b.s > .02 ? `<rect x="${r1(x + .7)}" y="${r1(z)}" width="${r1(w - 1.4)}" height="${r1(a - z)}" fill="#fff" stroke="var(--blue)" stroke-width="1.4"/>` : ''); }).join('');
      },
      read(t, live) { const i = near(t + 1800); return `${label(t, live)}<b>${num(F.prec[i], 1)} mm</b>${F.snow[i] > 0 ? ' of snow' : ''} in the hour`; } }); }
  rows.push({ title: 'Cloud', unit: 'dark: overcast', h: 26,
    draw(c) { return I.map(i => { const x = c.x(F.t[i]), v = F.cloud[i]; return v == null || x > c.W - c.R - 1 ? '' : `<rect x="${r1(x)}" y="4" width="${r1(Math.min(c.px + .4, c.W - c.R - x))}" height="16" fill="#36424a" fill-opacity="${Math.round(v * .85) / 100}"/>`; }).join('') + `<rect x="${c.L}" y="4" width="${c.W - c.L - c.R}" height="16" fill="none" stroke="var(--ink-3)"/>`; },
    read(t, live) { return `${label(t, live)}<b>${num(F.cloud[near(t)])} %</b> of the sky`; } });
  { const row = { title: 'Fog', step: long ? 6 : 3, h: 34, unit: `highest risk in each ${long ? 6 : 3} hours`,
      opts(q, redraw) {
        const dots = [['#fff', 'clear'], ['#b4bec5', 'possible'], ['#6c7880', 'likely'], ['#0f1417', 'dense']];
        q.innerHTML = dots.map(d => `<span class="key-inline"><svg viewBox="0 0 12 12" style="width:12px"><circle cx="6" cy="6" r="5" fill="${d[0]}" stroke="#6c7880"/></svg>${d[1]}</span>`).join('') + (long ? '<button type="button">Every 2 hours</button>' : '');
        const b = $('button', q); if (b) b.onclick = () => { row.step = row.step === 6 ? 2 : 6; b.textContent = row.step === 6 ? 'Every 2 hours' : 'Every 6 hours'; $('.unit', row.node).textContent = `highest risk in each ${row.step} hours`; redraw(); };
      },
      draw(c) { const r = Math.min(8, c.px * row.step / 2 - 1.2); return I.filter(i => D(F.t[i]).getUTCHours() % row.step === 0).map(i => { const v = F.fog.slice(i, i + row.step).filter(q => q != null), k = v.length ? fogClass(hi(v)) : null, x = c.x(F.t[i] + row.step * 1800); return k == null || x > c.W - c.R - r + 1 ? '' : `<circle cx="${r1(x)}" cy="15" r="${r1(r)}" fill="${['#fff', '#b4bec5', '#6c7880', '#0f1417'][k]}" stroke="#6c7880"/>`; }).join(''); },
      read(t, live) { const i = near(t), v = F.vis[i]; return `${label(t, live)}<b>${(drifting(F.wind[i], F.temp[i]) ? ['clear', 'blowing snow possible', 'blowing snow likely', 'dense blowing snow'] : ['clear', 'fog possible', 'fog likely', 'dense fog'])[fogClass(F.fog[i])] || '–'}</b>, visibility ${v == null ? '–' : v >= 10000 ? 'over 10 km' : v >= 1000 ? num(v / 1000, 1) + ' km' : num(Math.round(v / 10) * 10) + ' m'}`; } };
    rows.push(row); }
  { const a = lo(g(F.pres)), b = hi(g(F.pres));
    rows.push({ title: 'Pressure', unit: 'hPa at sea level', h: 104,
      draw(c) { const y = v => c.h - 20 - (v - a) / Math.max(4, b - a) * (c.h - 40), i0 = ends(F.pres, false), i1 = ends(F.pres, true); return grid(c, ticks(a - 1, b + 1, 3), y) + `<path d="${path(I.map(i => [c.x(F.t[i]), F.pres[i] == null ? null : y(F.pres[i])]))}" fill="none" stroke="var(--ink)" stroke-width="2"/>` + mark(c, i0, y(F.pres[i0]), num(F.pres[i0]), false) + mark(c, i1, y(F.pres[i1]), num(F.pres[i1]), true); },
      read(t, live) { return `${label(t, live)}<b>${num(F.pres[near(t)])} hPa</b>, ${trend(F.pres[near(t)] - (F.pres[Math.max(0, near(t) - 3)] ?? F.pres[near(t)]))}`; } }); }
  return rows;
}

function fortyEight() {
  const t = NOW(), p = span(t, t + 48 * 3600), from = Math.floor(t / 3600) * 3600 - 6 * 3600, o = stronger(p);
  let ic = p.I[0]; for (const i of p.I) if (F.temp[i] < F.temp[ic]) ic = i;
  const many = F.models > 1, f = [
    ['Coldest', `${num(p.tmin)}<small>°C</small>`, `${dow(F.t[ic])} ${hm(F.t[ic])}.${many ? ` Models: ${num(p.rmin)} at the lowest.` : ''}`],
    ['Strongest gusts', `${num(p.gust)}<small>km/h</small>`, `${dow(F.t[p.ig])} ${hm(F.t[p.ig])}, from the ${from8(F.dir[p.ig])}.${many ? ` Models: up to ${num(p.gustMax)}.` : ''}${o ? ` Measured at ${hm(o.t)}: ${num(o.top)}.` : ''}`],
    p.rain >= .5 ? ['Rain', `${num(p.rain, p.rain < 3 ? 1 : 0)}<small>mm</small>`, many ? `Models: ${num(p.pLo)} to ${num(p.pHi)} mm.` : ''] : ['Fresh snow', `${num(p.snow, p.snow > 0 && p.snow < 2 ? 1 : 0)}<small>cm</small>`, !many ? '' : p.pHi < .3 ? 'All models agree: hardly any.' : `Models: ${num(p.pLo * .7, 1)} to ${num(p.pHi * .7, 1)} cm.`],
    ['Lowest visibility', (() => { let k = p.I[0]; for (const i of p.I) if (F.vis[i] != null && F.vis[i] < F.vis[k]) k = i; p.iv = k; const v = F.vis[k]; return v == null ? '–' : v >= 10000 ? '10+<small>km</small>' : v >= 1000 ? `${num(v / 1000, 1)}<small>km</small>` : `${num(Math.round(v / 50) * 50)}<small>m</small>`; })(), `${dow(F.t[p.iv])} ${hm(F.t[p.iv])}.`],
  ];
  $('#h48-figs').innerHTML = figs(f);
  new Stack($('#h48-chart'), { from, to: from + 54 * 3600, rows: weatherRows(from, from + 54 * 3600, false) });
  const rows = []; for (let i = near(t); i < F.t.length && F.t[i] < t + 48 * 3600; i++) if (D(F.t[i]).getUTCHours() % 3 === 0) rows.push(i);
  $('#h48-table').innerHTML = '<thead><tr><th>Time</th><th>°C</th><th>Wind chill</th><th>Wind km/h</th><th>From</th><th>Gusts</th><th>Snow cm</th><th>Rain mm</th><th>Cloud %</th><th>hPa</th></tr></thead><tbody>'
    + rows.map(i => `<tr><td>${dow(F.t[i]).slice(0, 3)} ${hm(F.t[i])}</td><td>${num(F.temp[i])}</td><td>${num(F.chill[i])}</td><td>${num(F.wind[i])}</td><td>${short16(F.dir[i])}</td><td>${num(F.gust[i])}</td><td>${num(F.snow[i], 1)}</td><td>${num(F.rain[i], 1)}</td><td>${num(F.cloud[i])}</td><td>${num(F.pres[i])}</td></tr>`).join('') + '</tbody>';
}
const figs = l => l.map(x => `<div><dt>${x[0]}</dt><dd>${x[1]}</dd><p>${x[2]}</p></div>`).join('');
function tenDays() {
  const from = midnight(NOW()), to = Math.min(from + 10 * 86400, F.t[F.t.length - 1]);
  new Stack($('#d10-chart'), { from, to, hours: 0, rows: weatherRows(from, to, true) });
}

/* ------------------------------------------------------------------ ten days in a row */
const CLOUD = 'M9.4 21.5h14.9a4.9 4.9 0 0 0 .5-9.77A7.1 7.1 0 0 0 11 10.2a5.7 5.7 0 0 0-1.6 11.3z';
const flake = (x, y) => `<path d="M${x} ${y - 2.6}v5.2M${x - 2.3} ${y - 1.3}l4.6 2.6M${x - 2.3} ${y + 1.3}l4.6-2.6"/>`;
const ICON = {
  sun: '<circle cx="17" cy="15" r="5.4"/><path d="M17 3v3.4M17 23.6V27M5 15h3.4M25.6 15H29M8.5 6.5l2.4 2.4M23.1 21.1l2.4 2.4M25.5 6.5l-2.4 2.4M10.9 21.1l-2.4 2.4"/>',
  moon: '<path d="M21.8 5.4A10.2 10.2 0 1 0 27.6 18 8.8 8.8 0 0 1 21.8 5.4z"/>',
  cloud: `<path d="${CLOUD}"/>`,
  part: `<path d="M12 7.6a5 5 0 0 1 8.4-2.9M9.2 2.2l1.2 2M4 7.4l2.2.8M15.6.6v2"/><path d="${CLOUD}" transform="translate(1 3)"/>`,
  partn: `<path d="M24 2.6a5.6 5.6 0 0 0 4.9 7.7"/><path d="${CLOUD}" transform="translate(-1 3)"/>`,
  fog: '<path d="M6 9h22M4 14h18M12 19h18M7 24h16"/>',
  rain: `<path d="${CLOUD}" transform="translate(0 -4)"/><path d="M12 21l-1.6 5M18 21l-1.6 5M24 21l-1.6 5"/>`,
  snow: `<path d="${CLOUD}" transform="translate(0 -5)"/>${flake(11, 23)}${flake(17.5, 26)}${flake(24, 23)}`,
};
const icon = k => `<svg class="ico" viewBox="0 0 34 30" fill="none" stroke="currentColor" stroke-width="1.9" aria-hidden="true">${ICON[k]}</svg>`;
let MODE = 'temp', PICK = 0;
function strip() {
  const t = NOW(), m0 = midnight(t), days = [];
  for (let k = 0; k < 10; k++) { const a = m0 + k * 86400, p = span(k ? a : t - 1800, a + 86400); if (p.I.length > (k ? 5 : 0)) days.push(Object.assign(p, { a, k, sunup: light(a + 43200).day })); }
  const T0 = lo(days.map(d => d.rmin)), T1 = hi(days.map(d => d.rmax)), G = Math.max(40, hi(days.map(d => d.gustMax))), P = Math.max(5, hi(days.map(d => d.pHi)));
  const kind = d => d.rain >= 1 ? 'rain' : d.snow >= .7 ? 'snow' : d.foggy * 2 > d.I.length ? 'fog' : d.cloud < 25 ? (d.sunup ? 'sun' : 'moon') : d.cloud < 60 ? (d.sunup ? 'part' : 'partn') : 'cloud';
  const say = { sun: 'clear', moon: 'clear', part: 'partly cloudy', partn: 'partly cloudy', cloud: 'cloudy', fog: 'fog', rain: 'rain', snow: 'snow' };
  const bars = (d, on) => {
    const c = on ? '#0f1417' : '#fff', soft = on ? '#b8c2c9' : '#4d5b64', y = (v, a, b) => 68 - (v - a) / (b - a || 1) * 62;
    if (MODE === 'temp') { const f = v => y(v, T0, T1); return `<rect x="33" y="${f(d.rmax)}" width="14" height="${Math.max(2, f(d.rmin) - f(d.rmax))}" fill="${soft}"/><rect x="33" y="${f(d.tmax)}" width="14" height="${Math.max(3, f(d.tmin) - f(d.tmax))}" fill="${c}"/>`; }
    if (MODE === 'wind') { const f = v => y(v, 0, G); return `<rect x="33" y="${f(d.gustMax)}" width="14" height="${68 - f(d.gustMax)}" fill="${soft}"/><rect x="33" y="${f(d.gust)}" width="14" height="${68 - f(d.gust)}" fill="${c}"/>`; }
    const f = v => y(v, 0, P); return `<rect x="33" y="${f(d.pHi)}" width="14" height="${68 - f(d.pHi)}" fill="${soft}"/><rect x="33" y="${f(d.prec)}" width="14" height="${68 - f(d.prec)}" fill="${c}"/><rect x="26" y="67.4" width="28" height="1.4" fill="${c}"/>`;
  };
  const labels = d => MODE === 'temp' ? [num(d.tmax) + '°', num(d.tmin) + '°'] : MODE === 'wind' ? [num(d.gust), arrow(d.dir, 17)] : [d.rain >= .5 ? num(d.rain) : num(d.snow, d.snow > 0 && d.snow < 2 ? 1 : 0), d.rain >= .5 ? 'mm' : 'cm'];
  PICK = Math.min(PICK, days.length - 1);
  $('#days').innerHTML = days.map((d, i) => { const l = labels(d); return `<button type="button" aria-pressed="${i === PICK}" data-i="${i}" title="${dow(d.a + 7200)}: ${say[kind(d)]}"><b>${i ? dow(d.a + 7200).slice(0, 3) : 'Today'}</b><small>${D(d.a + 7200).getUTCDate()}</small>${icon(kind(d))}<svg class="bars" viewBox="0 0 80 74" aria-hidden="true">${bars(d, i === PICK)}</svg><span class="lab">${l[0]}</span><small>${l[1]}</small></button>`; }).join('');
  const d = days[PICK], many = F.models > 1;
  $('#day-said').innerHTML = `<b>${PICK ? dow(d.a + 7200) + ' ' + dm(d.a + 7200) : 'Today'}.</b> ${esc(weatherSentence(d, d.a, d.a + 86400))}${d.k >= 6 ? ' This far ahead, take it as a trend.' : ''}`;
  $('#strip-unit').textContent = (many ? 'Pale: range of the models. ' : '') + { temp: 'Numbers: highest and lowest, °C', wind: 'Numbers: strongest gust, km/h', prec: 'Numbers: snow in cm or rain in mm' }[MODE];
}
$('#days').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { PICK = +b.dataset.i; strip(); $(`#days button[data-i="${PICK}"]`).focus({ preventScroll: true }); } });
$('#strip-mode').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !F) return; MODE = b.dataset.m; $$('#strip-mode button').forEach(x => x.setAttribute('aria-pressed', x === b)); strip(); });

/* ------------------------------------------------------------------ sea level: two models, a gauge where there is one, tides, waves, marine forecast */
const M = { A: [], B: [], G: [], H: [], W: undefined, first: true };   // TOPAZ6, Environment Canada, gauge, high and low tide, waves
/* two models, so two numbers: say so instead of quoting one of them */
function seaWords(a, b) {
  const v = [a, b ?? a].map(x => Math.round(x * 100)).sort((x, y) => x - y), one = v[0] === v[1];
  if (v[0] > -10 && v[1] < 10) return 'close to the yearly mean';
  if (v[0] >= 0) return `${one ? v[0] : v[0] + ' to ' + v[1]} cm above the yearly mean`;
  if (v[1] <= 0) return `${one ? -v[0] : -v[1] + ' to ' + -v[0]} cm below the yearly mean`;
  return `between ${-v[0]} cm below and ${v[1]} cm above the yearly mean`;
}
const valueAt = (s, q) => { if (!s.length || q < s[0].t || q > s[s.length - 1].t) return null; if (s.length < 2) return s[0].m; let k = 0; while (k < s.length - 2 && s[k + 1].t <= q) k++; const n = s[k + 1]; return n.t - s[k].t > 4 * 3600 ? null : s[k].m + (n.m - s[k].m) * (q - s[k].t) / (n.t - s[k].t); };
function seaLevel() {
  const { A, B, G, H, W } = M, t = NOW(); if (!A.length) return;
  const end = Math.min(A[A.length - 1].t, midnight(t) + 9 * 86400), ahead = A.filter(p => p.t >= t - 3600 && p.t <= end), last = G[G.length - 1];
  if (ahead.length < 12) { delete lines.sea; bulletin(); fail('#sea-chart', 'The sea level forecast is out of date. It comes back with the next update.'); return; }
  const top = ahead.reduce((x, p) => p.m > x.m ? p : x), low = ahead.reduce((x, p) => p.m < x.m ? p : x), model = valueAt(A, t) ?? A[0].m, live = last && t - last.t < 3 * 3600;
  const other = (q, f) => { const l = B.filter(p => Math.abs(p.t - q) < 6 * 3600).map(p => p.m); return l.length ? f(l) : null; }, topB = other(top.t, hi), lowB = other(low.t, lo), nowB = valueAt(B, t);
  SEA = { now: live ? last.m : model, top, low, measured: live ? S.tide.name : null };
  const high = seaWords(top.m, topB);
  lines.sea = ['Sea level', `${live ? `${cap(seaWords(last.m))}, measured at ${S.tide.name} at ${hm(last.t)}.` : `${cap(seaWords(model, nowB))} now.`} ` + (high.startsWith('close') ? 'No high water in sight for the next nine days.' : `Highest on ${dow(top.t)} around ${hm(Math.round(top.t / 3600) * 3600)}: ${high}${topB == null ? '' : ', depending on the model'}.`)];
  bulletin(); nowPanel();
  /* how well did the model do in the last two days? */
  const miss = G.map(p => { const v = valueAt(A, p.t); return v == null ? 0 : p.m - v; }).reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0), judged = Math.abs(miss) < .15 ? '' : ` In the last two days the water stood up to ${num(Math.abs(miss) * 100)} cm ${miss > 0 ? 'higher' : 'lower'} than the model said.`;
  const second = v => v == null ? '' : ` Second model: ${plus(v, 2)}\u00a0m.`, m = '<small>m</small>';
  $('#sea-figs').innerHTML = figs([live ? ['Measured', plus(last.m, 2) + m, `${S.tide.name}, ${hm(last.t)}. The model says ${plus(valueAt(A, last.t) ?? model, 2)}\u00a0m.${judged}`] : ['Now', plus(model, 2) + m, 'Against the yearly mean.' + second(nowB)],
    ['Highest ahead', plus(top.m, 2) + m, `${dow(top.t)} ${dms(top.t)}, ${hm(top.t)}.${second(topB)}`], ['Lowest ahead', plus(low.m, 2) + m, `${dow(low.t)} ${dms(low.t)}, ${hm(low.t)}.${second(lowB)}`], ['Range', num(top.m - low.m, 2) + m, 'Between the highest and the lowest.']]);

  const from = Math.max(A[0].t, t - 2 * 86400), show = q => q.filter(p => p.t >= from && p.t <= end), all = [...show(A), ...show(B), ...show(G)].map(p => p.m), y0 = Math.floor((lo(all) - .05) * 10) / 10, y1 = Math.ceil((hi(all) + .05) * 10) / 10;
  const level = { title: 'Water level', unit: `m, blue: TOPAZ6, grey: Environment Canada${G.length ? ', black: measured' : ''}`, h: 270,
    draw(c) {
      const y = v => c.h - 8 - (v - y0) / (y1 - y0) * (c.h - 16), pl = q => path(show(q).map((p, i, l) => [c.x(p.t), i && p.t - l[i - 1].t > 4 * 3600 ? null : y(p.m)])); let s = '', staff = '';
      for (let k = Math.round(y0 * 10); k < Math.round(y1 * 10); k++) staff += `<rect x="${c.L - 13}" y="${r1(y((k + 1) / 10))}" width="10" height="${r1(y(k / 10) - y((k + 1) / 10))}" fill="${k & 1 ? '#0f1417' : '#fff'}"/>`;
      const st = y1 - y0 > 1.6 ? 5 : 2; for (let k = Math.ceil(y0 * 10 / st - 1e-9); k <= y1 * 10 / st + 1e-9; k++) { const v = k * st / 10; s += line(c.L, y(v), c.W - c.R, y(v), k ? 'grid' : 'base') + text(c.L - 19, y(v) + 4.5, k ? plus(v, 1) : 'mean', '', 'end'); }
      staff += `<rect x="${c.L - 13}" y="${r1(y(y1))}" width="10" height="${r1(y(y0) - y(y1))}" fill="none" stroke="#0f1417"/>`;
      const pk = clamp(c.x(top.t), c.L + 66, c.W - c.R - 66);
      return s + staff + `<path d="${pl(B)}" fill="none" stroke="var(--ink-3)" stroke-width="1.5"/><path d="${pl(A)}" fill="none" stroke="var(--blue)" stroke-width="2.6"/>${G.length ? `<path d="${pl(G)}" fill="none" stroke="var(--ink)" stroke-width="2.6"/>` : ''}`
        + text(pk, Math.max(13, y(top.m) - 8), `${plus(top.m, 2)} m, ${dow(top.t).slice(0, 3)} ${hm(top.t)}`, 'v', 'middle');
    },
    read(q, on) { const a = valueAt(A, q), b = valueAt(B, q), g = valueAt(G, q); return `${label(q, on)}<b>${a == null ? '–' : plus(a, 2)} m</b>, second model ${b == null ? '–' : plus(b, 2)} m${g != null ? `, measured <b>${plus(g, 2)} m</b>` : ''}`; } };

  const w = W && W.hourly, h = w ? w.wave_height : [], P = w ? w.wave_period : [], Q = w ? w.wave_direction : [], tall = Math.max(.5, hi(h)), wi = q => clamp(Math.round((q - w.time[0]) / 3600), 0, h.length - 1);
  const waves = W === undefined ? null : !w || !h.some(v => v != null) ? { title: 'Waves', none: 'the wave forecast does not answer right now.' }
    : !(hi(h) > .05) ? { title: 'Waves', none: 'none. The wave model has the sea frozen here for the next ten days.' }
    : { title: 'Waves', unit: 'm, significant height off the coast', h: 116,
      draw(c) {
        const y = v => c.h - 6 - v / tall * (c.h - 26), k = h.indexOf(hi(h)), q = w.time.map((x, i) => [x, h[i]]).filter(p => p[0] >= from && p[0] <= end);
        return grid(c, ticks(0, tall, 3), y, v => num(v, tall < 2 ? 1 : 0)) + `<path d="${path(q.map(p => [c.x(p[0]), p[1] == null ? null : y(p[1])]))}" fill="none" stroke="var(--blue)" stroke-width="2.4"/>` + (w.time[k] <= end ? text(clamp(c.x(w.time[k]), c.L + 20, c.W - c.R - 20), y(h[k]) - 7, num(h[k], 1), 'v', 'middle') : '');
      },
      read(q, on) { const i = wi(q); return `${label(q, on)}<b>${num(h[i], 1)} m</b>${h[i] > .1 ? `, every ${num(P[i])} s from the ${from8(Q[i])}` : ''}`; } };
  const next = H.filter(p => p.t > t - 600).slice(0, 4);
  const tide = next.length ? { title: 'Tide', none: next.map((p, i) => `${p.top ? 'high' : 'low'} ${i && dayNo(p.t) === dayNo(next[i - 1].t) ? '' : dayNo(p.t) === dayNo(t) ? 'today ' : dow(p.t).slice(0, 3) + ' '}${hm(p.t)} (${plus(p.m * 100, 0)} cm)`).join(', ') + `. The tide alone, without wind, <a href="${S.tide.url}">predicted for ${esc(S.tide.name)}</a>.` } : null;
  new Stack($('#sea-chart'), { L: 58, from, to: end, hours: 0, rows: [level, tide, waves].filter(Boolean) });
}
async function sea() {
  const G = S.tide, iso = t => new Date(t * 1000).toISOString().slice(0, 19) + 'Z', t = NOW();
  const get = q => q ? q.v.map((m, i) => ({ t: q.t + i * q.step, m: m == null ? null : m / 100 })).filter(p => p.m != null) : [];
  const part = (job, f) => job.then(f).then(seaLevel).catch(() => {});
  getJSON('sea.json' + fresh(600)).then(j => { M.A = get(j.topaz); M.B = get(j.gdsps); if (!M.A.length) { M.A = M.B; M.B = []; } if (!M.A.length) throw 0; seaLevel(); }).catch(() => fail('#sea-chart', 'Sea level could not be loaded.'));
  getJSON(`https://marine-api.open-meteo.com/v1/marine?latitude=${S.wave[0]}&longitude=${S.wave[1]}&timezone=${encodeURIComponent(S.tz)}&timeformat=unixtime&forecast_days=10&models=ecmwf_wam025&hourly=wave_height,wave_period,wave_direction`).then(j => { M.W = j; }, () => { M.W = null; }).then(seaLevel);
  if (!G) return;
  if (G.service === 'CHS') {
    const u = `https://api-iwls.dfo-mpo.gc.ca/api/v1/stations/${G.id}/data?time-series-code=`, row = r => ({ t: sec(r.eventDate), m: r.value - G.mean });
    if (G.gauge) part(getJSON(`${u}wlo&from=${iso(t - 2.2 * 86400)}&to=${iso(t)}&resolution=SIXTY_MINUTES`), r => { M.G = r.map(row); });
    part(getJSON(`${u}wlp-hilo&from=${iso(t - 8 * 3600)}&to=${iso(t + 40 * 3600)}`), r => { const l = r.map(row); M.H = l.map((p, i) => ({ ...p, top: p.m > (l[i + 1] || l[i - 1] || { m: 0 }).m })); });
  } else {
    const u = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station=${G.code}&datum=MSL&units=metric&time_zone=gmt&format=json&product=`;
    if (G.gauge) part(getJSON(`${u}water_level&range=54`), r => { M.G = (r.data || []).filter((q, i) => q.v !== '' && i % 5 === 0).map(q => ({ t: sec(q.t + ':00'), m: +q.v })); });
    part(getJSON(`${u}predictions&interval=hilo&begin_date=${utcDay(t).replaceAll('-', '')}&range=60`), r => { M.H = (r.predictions || []).map(q => ({ t: sec(q.t + ':00'), m: +q.v, top: q.type === 'H' })); });
  }
}
/* the official forecast for ships and boats, word for word */
async function marine() {
  const box = $('#marine'), m = S.marine, link = `<a href="${m.url}">${esc(m.name)}, Environment Canada</a>`, en = q => q && q.en ? q.en.replace(/\s+/g, ' ').trim() : '', of = l => (l || []).find(q => !m.part || en(q.name).includes(m.part)) || (l || [])[0] || {};
  if (!m.area) { box.innerHTML = `<p class="none"><b>Marine forecast</b>read it at the source: ${link}</p>`; return; }
  try {
    const p = (await getJSON(`https://api.weather.gc.ca/collections/marineweather-realtime/items/${m.area}?f=json`)).properties, r = of(p.regularForecast.locations), w = r.weatherCondition, rows = [];
    for (const e of of((p.warnings || {}).locations).events || []) if (!/ended/i.test(en(e.status))) rows.push([cap(en(e.type) || 'Warning'), en(e.name), true]);
    if (w) for (const [k, n] of [['wind', 'Wind'], ['weatherVisibility', 'Weather and visibility'], ['airTemperature', 'Air temperature'], ['freezingSpray', 'Freezing spray']]) if (en(w[k])) rows.push([n, en(w[k])]);
    const waves = en((of((p.waveForecast || {}).locations).weatherCondition || {}).textSummary); if (waves && w) rows.push(['Waves', waves]);
    if (w) for (const q of (of((p.extendedForecast || {}).locations).weatherCondition || {}).forecastPeriods || []) if (en(q.value)) rows.push([en(q.name), en(q.value)]);
    const t = Date.parse(p.regularForecast.issuedDatetimeUTC) / 1000;
    box.innerHTML = rows.length ? `<h3>Marine forecast</h3><p class="fine">${link}${t ? `, issued ${dow(t)} ${hm(t)}` : ''}${w && en(w.periodOfCoverage) ? `. ${esc(en(w.periodOfCoverage))}` : ''}</p><table class="list">${rows.map(q => `<tr${q[2] ? ' class="alarm"' : ''}><td>${esc(q[0])}</td><td>${esc(q[1])}</td></tr>`).join('')}</table>`
      : `<p class="none"><b>Marine forecast</b>${/season/i.test(en(r.statusStatement)) ? 'none until the next season' : 'none issued at the moment'}. ${link}</p>`;
  } catch { box.innerHTML = `<p class="none"><b>Marine forecast</b>it could not be loaded. Read it here: ${link}</p>`; }
}

/* ------------------------------------------------------------------ rivers */
const median = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2; };
/* readings every five minutes become one value per hour. Single wrong readings are dropped by comparing with the hours around
   them, not with a fixed range, because a real flood can be far outside of what is usual */
function hourly(raw) {
  const h = new Map(); for (const [t, v] of raw) { const k = Math.round(t / 3600); if (!h.has(k)) h.set(k, []); h.get(k).push(v); }
  const l = [...h].sort((a, b) => a[0] - b[0]).map(([k, v]) => ({ t: k * 3600, m: median(v) }));
  return l.filter((p, i) => Math.abs(p.m - median(l.slice(Math.max(0, i - 12), i + 13).map(q => q.m))) < .6);
}
const cm = d => Math.abs(d) < .005 ? 'unchanged' : `${num(Math.abs(d) * 100)} cm ${d > 0 ? 'higher' : 'lower'}`;
async function rivers() {
  const past = getJSON('rivers.json' + fresh(3600)).catch(() => null);
  await Promise.all(S.rivers.map(async (r, i) => {
    const box = $(`#river-${r.id}`), from = new Date((NOW() - 30 * 86400) * 1000).toISOString().slice(0, 19) + 'Z'; let l = null;
    try {
      const j = await getJSON(`https://api.weather.gc.ca/collections/hydrometric-realtime/items?f=json&STATION_NUMBER=${r.id}&datetime=${from}/..&limit=10000&sortby=-DATETIME&skipGeometry=true&properties=DATETIME,LEVEL`, 45000);
      l = hourly(j.features.map(f => [Date.parse(f.properties.DATETIME) / 1000, f.properties.LEVEL]).filter(p => p[1] != null && isFinite(p[0])));
    } catch {}
    const year = ((await past) || { stations: {} }).stations[r.id];
    if (!l || l.length < 3) { $('.river-month', box).innerHTML = `<p class="fine">${l ? 'The gauge has sent no readings for 30 days.' : 'The river service does not answer right now.'} <a href="${r.url}">See the station</a>.</p>`; if (year) riverYear($('.river-year', box), year, null); return; }
    const last = l[l.length - 1], back = d => { const q = valueAt(l, last.t - d * 86400); return q == null ? null : last.m - q; }, d1 = back(1), d7 = back(7), old = NOW() - last.t > 12 * 3600, v = l.map(p => p.m), n = year && year.mid.length - 1;
    const usual = !year || year.mid[n] == null ? '' : last.m > year.hi[n] / 100 ? `higher than on this date in any of ${year.n} earlier years` : last.m > year.p75[n] / 100 ? 'higher than usual for the date' : last.m < year.lo[n] / 100 ? `lower than on this date in any of ${year.n} earlier years` : last.m < year.p25[n] / 100 ? 'lower than usual for the date' : 'usual for the date';
    $('.figs', box).innerHTML = figs([[old ? 'Last reading' : 'Now', `${num(last.m, 2)}<small>m</small>`, `${stamp(last.t)}${usual ? `, ${usual}` : ''}.`], ['Since yesterday', d1 == null ? '–' : `${plus(d1 * 100, 0)}<small>cm</small>`, d1 == null ? '' : `${num(last.m - d1, 2)} m a day earlier.`],
      ['In seven days', d7 == null ? '–' : `${plus(d7 * 100, 0)}<small>cm</small>`, d7 == null ? '' : `${num(last.m - d7, 2)} m a week earlier.`], ['Range', `${num((hi(v) - lo(v)) * 100)}<small>cm</small>`, `${num(lo(v), 2)} to ${num(hi(v), 2)} m in ${Math.round((last.t - l[0].t) / 86400)} days.`]]);
    if (!i) {
      if (!old) RIVER = { now: last.m, change: d1 == null ? '' : `${cm(d1)}${Math.abs(d1) < .005 ? ' since' : ' than'} yesterday` };
      lines.river = ['River', `${r.name}: ${num(last.m, 2)} m${old ? `, last reading ${stamp(last.t)}` : `${d1 == null ? '' : `, ${RIVER.change}`}${usual ? `, ${usual}` : ''}`}.`]; bulletin(); nowPanel();
    }
    const a = Math.floor((lo(v) - .02) * 20) / 20, b = Math.ceil((hi(v) + .02) * 20) / 20;
    new Stack($('.river-month', box), { from: NOW() - 30 * 86400, to: NOW(), dates: true, L: 48, rows: [{ title: 'Last 30 days', unit: 'm, hour by hour', h: 230,
      draw(c) { const y = q => c.h - 8 - (q - a) / (b - a) * (c.h - 20), k = hi(v), p = l.find(q => q.m === k); return grid(c, ticks(a, b, 5), y, q => num(q, 2)) + `<path d="${path(l.map((q, j) => [c.x(q.t), j && q.t - l[j - 1].t > 6 * 3600 ? null : y(q.m)]))}" fill="none" stroke="var(--blue)" stroke-width="2.4"/>` + text(clamp(c.x(p.t), c.L + 20, c.W - c.R - 20), Math.max(12, y(k) - 7), num(k, 2), 'v', 'middle'); },
      read(q, live) { const m = valueAt(l, live ? last.t : q); return `${live ? 'now ' : `${dow(q).slice(0, 3)} ${dms(q)} ${hm(q)}&ensp;`}<b>${num(m, 2)} m</b>`; } }] });
    if (year) riverYear($('.river-year', box), year, last); else $('.river-year', box).innerHTML = '<p class="fine">The history of this gauge could not be loaded.</p>';
  }));
}
/* the last twelve months against the same dates in earlier years */
function riverYear(host, y, last) {
  const n = y.last.length, t0 = Date.parse(y.from + 'T12:00:00Z') / 1000, tt = i => t0 + i * 86400, m = a => a.map(v => v == null ? null : v / 100), now = m(y.last); if (last && now[n - 1] == null) now[n - 1] = last.m;
  const H = { lo: m(y.lo), p25: m(y.p25), mid: m(y.mid), p75: m(y.p75), hi: m(y.hi) }, all = [...H.lo, ...H.hi, ...now].filter(v => v != null), a = Math.floor(lo(all) * 2) / 2, b = Math.ceil(hi(all) * 2) / 2;
  host.classList.add('stack'); host.innerHTML = `<div class="head"><h3>Last twelve months</h3><span class="unit">m, day by day. Pale: ${y.years}, darker: the middle half</span><output></output></div><div class="plot"></div>`;
  const plot = $('.plot', host), out = $('output', host), geo = () => ({ w: plot.clientWidth, h: 256, L: 48, R: 14, T: 12, B: 24 });
  const X = (i, g) => g.L + i / (n - 1) * (g.w - g.L - g.R), read = i => { const v = now[i]; out.innerHTML = `${dayNo(tt(i)) === dayNo(NOW()) ? 'today ' : dms(tt(i)) + '&ensp;'}<b>${v == null ? '–' : num(v, 2) + ' m'}</b>${H.mid[i] == null ? '' : `, usually ${num(H.p25[i], 2)} to ${num(H.p75[i], 2)}`}`; };
  const draw = () => {
    const g = geo(); if (!g.w) return; const Y = v => g.h - g.B - (v - a) / (b - a) * (g.h - g.T - g.B), xs = now.map((_, i) => X(i, g)); let s = '';
    for (const v of ticks(a, b, 5)) s += line(g.L, r1(Y(v)), g.w - g.R, r1(Y(v)), 'grid') + text(g.L - 8, Y(v) + 4.5, num(v, b - a < 3 ? 1 : 0), '', 'end');
    let skip = g.w < 460; for (let i = 0, k = 0; i < n; i++) { const d = new Date(tt(i) * 1000); if (d.getUTCDate() === 1) { s += line(xs[i], g.h - g.B, xs[i], g.h - g.B + 5, 'base'); if (!(skip && k++ % 2) && xs[i] < g.w - g.R - 22) s += text(xs[i] + 3, g.h - 5, MONTHS[d.getUTCMonth()].slice(0, 3)); } }
    const f = q => q.map(v => v == null ? NaN : Y(v));
    s += `<path d="${band(xs, f(H.lo), f(H.hi))}" fill="var(--night)"/><path d="${band(xs, f(H.p25), f(H.p75))}" fill="#c3ccd3"/><path d="${path(H.mid.map((v, i) => [xs[i], v == null ? null : Y(v)]))}" fill="none" stroke="var(--ink-3)" stroke-width="1.4"/><path d="${path(now.map((v, i) => [xs[i], v == null ? null : Y(v)]))}" fill="none" stroke="var(--blue)" stroke-width="2.8"/>${line(g.L, g.h - g.B, g.w - g.R, g.h - g.B, 'base')}<line class="cross" y1="${g.T}" y2="${g.h - g.B}" visibility="hidden"/>`;
    plot.innerHTML = `<svg viewBox="0 0 ${g.w} ${g.h}" height="${g.h}" role="img" aria-label="River level in the last twelve months compared with earlier years">${s}</svg>`; read(n - 1);
  };
  const move = e => { const g = geo(), i = Math.round(clamp((e.clientX - plot.getBoundingClientRect().left - g.L) / (g.w - g.L - g.R), 0, 1) * (n - 1)), c = $('.cross', plot); c.setAttribute('x1', X(i, g)); c.setAttribute('x2', X(i, g)); c.setAttribute('visibility', 'visible'); read(i); };
  plot.onpointermove = plot.onpointerdown = move; plot.onpointerleave = () => { $('.cross', plot).setAttribute('visibility', 'hidden'); read(n - 1); };
  new ResizeObserver(draw).observe(plot); draw();
}

/* ------------------------------------------------------------------ webcams: the newest picture, and back through the last day */
function webcams(j) {
  const w = S.webcams, box = $('#cam-row'), cams = w.cameras.map(c => ({ ...c, l: (j.cams[c.id] || []).map(s => { const [d, ms] = String(s).split('/'); return { d, ms, t: ms / 1000 }; }) }));
  const good = cams.filter(c => c.l.length && NOW() - c.l[0].t < 48 * 3600), off = cams.filter(c => !good.includes(c));
  if (!good.length) { box.innerHTML = `<p class="fine">No recent pictures. See them <a href="${w.url}">at the source</a>.</p>`; $('#cam-step').hidden = true; return; }
  box.dataset.n = good.length; const newest = Math.max(...good.map(c => c.l[0].t)), oldest = Math.min(...good.map(c => c.l[c.l.length - 1].t)), max = Math.floor((newest - oldest) / 3600); let k = 0;
  box.innerHTML = good.map(c => `<figure><a href="${w.url.replace('CAM', c.id)}" target="_blank" rel="noopener"><img alt="${esc(w.place)}, looking ${c.looks}" width="640" height="480"></a><figcaption><b>Looking ${c.looks}</b><span></span></figcaption></figure>`).join('');
  const show = () => {
    const t = newest - k * 3600; $('#cam-time').innerHTML = `${dow(t)} ${dm(t)}, ${hm(t)}<span>${k ? `${k} hour${k > 1 ? 's' : ''} earlier` : 'the newest pictures'}</span>`; $('#cam-old').disabled = k >= max; $('#cam-new').disabled = !k;
    $$('figure', box).forEach((f, i) => { const c = good[i], p = k ? c.l.reduce((a, b) => Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a) : c.l[0]; $('img', f).src = `https://images.wcams-static.faa.gov/webimages/${w.site}/${p.d}/${c.id}-${p.ms}.jpg`; $('span', f).textContent = `${dow(p.t).slice(0, 3)} ${hm(p.t)}`; });
  };
  $('#cam-old').onclick = () => { k = Math.min(max, k + 1); show(); }; $('#cam-new').onclick = () => { k = Math.max(0, k - 1); show(); };
  if (off.length) $('#cam-off').textContent = `No recent picture from the camera${off.length > 1 ? 's' : ''} looking ${off.map(c => c.looks).join(' and ')}.`;
  show();
}

/* ------------------------------------------------------------------ season */
function season(c) {
  const f = c.frost, h1 = $('#frost'), n = f.now.length;
  $('#frost-say').textContent = f.say; $('#thaw-say').textContent = c.thaw.say;
  const ms = [[0, 'Sep'], [30, 'Oct'], [61, 'Nov'], [91, 'Dec'], [122, 'Jan'], [153, 'Feb'], [181, 'Mar'], [212, 'Apr'], [242, 'May']];
  const draw1 = () => {
    const w = h1.clientWidth, h = 290, L = 52, R = 12, B = 24, top = Math.max(hi(f.hi), hi(f.now)) * 1.04, x = d => L + d / 272 * (w - L - R), y = v => h - B - v / top * (h - B - 12), X = f.days, right = x(n - 1) > w - 130; if (!w) return;
    h1.innerHTML = `<svg viewBox="0 0 ${w} ${h}" height="${h}" role="img" aria-label="Frost accumulated since 1 September compared with earlier winters">`
      + ticks(0, top, 5).map(v => line(L, y(v), w - R, y(v), v ? 'grid' : 'base') + text(L - 8, y(v) + 4.5, big(v), '', 'end')).join('')
      + ms.map(m => line(x(m[0]), y(0), x(m[0]), y(0) + 5, 'base') + (w > 380 || !(ms.indexOf(m) % 2) ? text(x(m[0]) + 3, h - 5, m[1]) : '')).join('')
      + `<path d="${band(X.map(x), f.lo.map(y), f.hi.map(y))}" fill="var(--night)"/><path d="${band(X.map(x), f.p25.map(y), f.p75.map(y))}" fill="#c3ccd3"/><path d="${path(f.mid.map((v, i) => [x(X[i]), y(v)]))}" fill="none" stroke="var(--ink-3)" stroke-width="1.4"/>`
      + `<path d="${path(f.now.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="var(--blue)" stroke-width="3"/><circle cx="${x(n - 1)}" cy="${y(f.now[n - 1])}" r="4.5" fill="var(--blue)" stroke="#fff" stroke-width="2"/>`
      + text(x(n - 1) + (right ? -9 : 9), y(f.now[n - 1]) + (right ? -9 : 15), `${f.label}: ${big(f.now[n - 1])}`, 'v', right ? 'end' : 'start') + (right ? '' : text(x(236), y(f.mid[f.mid.length - 4]) - 8, 'middle winter', '', 'end')) + '</svg>';
  };
  const h2 = $('#thaw'), Y = c.thaw.years, V = c.thaw.v, mean = V.slice(0, -1).reduce((a, b) => a + b, 0) / (V.length - 1);
  const draw2 = () => {
    const w = h2.clientWidth, h = 290, L = 46, R = 4, B = 24, top = hi(V) * 1.08, bw = (w - L - R) / V.length, y = v => h - B - v / top * (h - B - 12), k = V.indexOf(hi(V)); if (!w) return;
    h2.innerHTML = `<svg viewBox="0 0 ${w} ${h}" height="${h}" role="img" aria-label="Summer warmth by year">` + ticks(0, top, 4).map(v => line(L, y(v), w - R, y(v), v ? 'grid' : 'base') + text(L - 8, y(v) + 4.5, big(v), '', 'end')).join('')
      + V.map((v, i) => `<rect data-i="${i}" x="${r1(L + i * bw + 1)}" y="${r1(y(v))}" width="${r1(bw - 2)}" height="${r1(y(0) - y(v))}" fill="${i === V.length - 1 ? 'var(--red)' : '#9aa7b0'}"/>`).join('')
      + line(L, y(mean), w - R, y(mean), 'base') + Y.map((q, i) => (q % 5 === 0 || i === Y.length - 1) && !(i === Y.length - 1 && q % 5 === 1) ? text(L + (i + .5) * bw, h - 5, w < 460 ? "'" + String(q).slice(2) : q, '', 'middle') : '').join('')
      + text(L + (k + .5) * bw, y(V[k]) - 6, big(V[k]), 'v', 'middle') + (k === V.length - 1 || V[V.length - 1] < top * .02 ? '' : text(L + (V.length - .5) * bw - 2, y(V[V.length - 1]) - 6, big(V[V.length - 1]), 'v', 'middle')) + text(L + 6, y(mean) - 6, `mean ${big(mean)}`, 'v') + '</svg>';
  };
  h2.addEventListener('pointermove', e => { const i = e.target.dataset && e.target.dataset.i; $('#thaw-read').textContent = i ? `${Y[i]}: ${big(V[i])} degree-days, ${plus(V[i] - mean, 0)} against the mean.` : '\u00a0'; });
  h1.classList.add('stack'); h2.classList.add('stack');
  new ResizeObserver(() => { draw1(); draw2(); }).observe(h1.parentElement.parentElement); draw1(); draw2();
}

/* ------------------------------------------------------------------ the map */
function startMap() {
  const wide = matchMedia('(min-width: 861px)').matches, kx = 111320 * Math.cos(S.lat * RAD), reach = 210000, coarse = k => k === 'night' || k === 'colour'; let back = null;
  const L0 = light(NOW()), before = light(NOW() - 45 * 86400), m = A.satMap({
    lat: S.lat, lon: S.lon, bounds: [[S.lat - reach / 111320, S.lon - reach / kx], [S.lat + reach / 111320, S.lon + reach / kx]], min: 8, max: 14, coast: 'coast.json', order: ['radar', 'night', 'colour', 'sharp', 'snow'],
    view(map) {
      map.setView([S.lat, S.lon], S.zoom - (innerWidth < 1200 ? .5 : 0), { animate: false });
      if (wide) { const m = $('.mapframe').getBoundingClientRect(), a = $('.tools').getBoundingClientRect().right, b = $('.layers').getBoundingClientRect().left; map.panBy([(m.left + m.right - a - b) / 2, 0], { animate: false }); }
    },
    names(L, map) {
      const g = L.layerGroup().addTo(map);
      for (const l of S.lines || []) g.addLayer(L.polyline([[l[0], l[1]], [l[2], l[3]]], { color: '#fff', weight: 1.4, opacity: .9, dashArray: '7 5', interactive: false })).addLayer(L.marker([l[2] - .12, l[3]], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'name bare', html: `<span>${esc(l[4])}</span>`, iconSize: null }) }));
      for (const p of S.places) g.addLayer(L.marker([p[0], p[1]], { interactive: !!p[4], keyboard: false, icon: L.divIcon({ className: 'name ' + (p[3] || ''), html: `<i></i>${p[4] ? `<a href="../${p[4]}/">${esc(p[2])}</a>` : `<span>${esc(p[2])}</span>`}`, iconSize: null }) }));
      return g;
    },
    tick({ map, free, E }) {                           // a name moves to the other side of its dot where it would not fit
      const sz = map.getSize();
      $$('.name.bare', map.getPane('markerPane')).forEach(e => { const c = map.layerPointToContainerPoint(L.DomUtil.getPosition(e)), w = e.lastElementChild.offsetWidth + 8; e.style.visibility = free(E + c.x, c.y + E - 12, E + c.x + w, c.y + E + 12) ? '' : 'hidden'; });
      $$('.name:not(.bare)', map.getPane('markerPane')).forEach(e => { const q = L.DomUtil.getPosition(e), c = map.layerPointToContainerPoint(q), w = e.lastElementChild.offsetWidth + 14; e.classList.toggle('left', c.x < sz.x + 8 && (c.x + w > sz.x || !free(E + c.x + 8, c.y + E - 12, E + c.x + w, c.y + E + 12))); });
    },
    zoomFor(map, k, was) { if (coarse(k) && !coarse(was) && map.getZoom() > 8.5) { back = map.getZoom(); map.setZoom(8.5); } else if (!coarse(k) && coarse(was) && back) { map.setZoom(back); back = null; } },
    find: { radar: passes.radar(S.lat, S.lon), night: passes.daily(['night', 'night20'], S.lat, S.lon), colour: passes.colour(S.lat, S.lon), sharp: passes.sharp(S.lat, S.lon), snow: () => m.find('sharp').then(l => l.map(p => ({ ...p }))) },
  });
  if (!m) return;
  m.choose('radar').then(l => {
    const a = l[0], b = l.find(p => a && p.sat !== a.sat), n = p => SAT[p.sat].name.replace(' radar', '');
    if (a) { lines.ice = [S.sea ? 'Ice' : 'Radar', `Newest radar image from ${dow(a.t)} ${dm(a.t)} at ${hm(a.t)} (${n(a)})${b ? `, before that ${dow(b.t)} ${dm(b.t)} (${n(b)})` : ''}. It is on the map below.`]; bulletin(); }
  });
  /* layers that need darkness or daylight are offered only while they exist */
  const when = (k, wanted) => { m.offer(k, false); return !wanted ? Promise.resolve([]) : m.find(k).then(l => { if (l[0]) { m.offer(k); $(`#when-${k}`).textContent = dms(l[0].t); m.neat(); } return l; }); };
  const bright = L0.top > 5 || before.top > 5;
  Promise.all([when('night', L0.low < -7), when('colour', L0.top > 2), when('sharp', bright).then(l => { if (l.length) { m.offer('snow'); $('#when-snow').textContent = dms(l[0].t); } else m.offer('snow', false); m.neat(); return l; })]).then(([, c, s]) => {
    const back = L0.top < 6 && !(c.length && s.length) ? nextDay(NOW(), q => q.top >= 6) : null; $('#later').textContent = back ? `Colour images and snow cover need daylight. Back around ${dm(back)}.` : ''; m.neat();
  });
}

/* ------------------------------------------------------------------ start */
startMap(); station(); warnings();
lines.light = ['Light', lightSentence(NOW())]; bulletin();

/* The forecast comes straight from the service. If the service does not answer, the page shows the last
   copy it can find (this browser's own, or the one saved with the portal), says how old it is, and keeps asking. */
let tries = 0;
function useForecast(q, b, saved) {
  const f = build(q, b), t = NOW(); if (f.t[0] > t || f.t[f.t.length - 1] < t + 36 * 3600) throw new Error('forecast for other days');
  SAVED = saved; F = f; weatherLines(); nowPanel(); strip(); fortyEight(); tenDays(); }
async function forecast() {
  const [a, b] = await Promise.allSettled([getJSON(URL_MAIN), getJSON(URL_RANGE)]);
  if (a.status === 'fulfilled') {
    let q; try { q = fromService(a.value); useForecast(q, b.value, null); } catch (e) { console.warn(e.message); b.value = q = null; }
    if (q && b.value) { tries = 0; copy.set(S.id, { t: NOW(), q, b: b.value }); return; }
  } else if (!F) {
    const all = await getJSON('../data/forecast.json').catch(() => null), c = [copy.get(S.id), all && all.places[S.id] && { t: all.t, q: all.places[S.id] }].filter(x => x && x.q && NOW() - x.t < 4 * 86400).sort((x, y) => y.t - x.t)[0];
    let shown = false; if (c) try { useForecast(c.q, c.b, c.t); shown = true; } catch {}
    if (!shown) {
      fail('#h48-chart, #d10-chart, #now-facts', 'The forecast service does not answer right now. This page keeps trying.');
      $('#written').textContent = 'The forecast service does not answer right now. This page keeps trying.';
    }
  }
  if (tries < 7) setTimeout(forecast, 5000 * 2 ** tries++);
}
forecast();
if (S.sea) sea();
if (S.marine) marine();
if (S.rivers) rivers();
if (S.webcams) getJSON('../data/webcams.json' + fresh(600)).then(webcams).catch(() => { $('#cam-row').innerHTML = `<p class="fine">The pictures could not be loaded. See them <a href="${S.webcams.url}">at the source</a>.</p>`; });
getJSON('climate.json' + fresh(43200)).then(season).catch(() => { $('#season').hidden = true; });
setInterval(() => { if (!document.hidden) { tries = 0; forecast(); station(); warnings(); } }, 20 * 60000);
A.chrome();
})();
