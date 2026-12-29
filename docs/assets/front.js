/* ALFRED portal, front page: the whole coast on one map and in one table.
   One request brings the forecast for all places. Measurements, warnings and images are asked for separately,
   and each block works without the others. */
(() => {
'use strict';
const A = window.ALFRED;
const { S, $, $$, num, plus, big, lo, hi, clamp, esc, cap, r1, text, getJSON, clock, NOW, MONTHS, D, dow, dm, dms, hm, dayNo, midnight, partOfDay, from8, arrow, sky, light, nextDay, lines, bulletin, copy } = A;
const P = S.places, by = id => P.find(p => p.id === id);
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
let SAVED = null, READY = false, REGION = null;

/* ------------------------------------------------------------------ forecast */
const at = (p, k, t) => { const f = p.f, x = (t - f.t0) / 3600, a = f[k], i = clamp(Math.floor(x), 0, a.length - 2), u = a[i], v = a[i + 1]; return u == null || v == null ? u ?? v : u + (v - u) * clamp(x - i, 0, 1); };
function sum(p, t0, t1) {                              // summary of a stretch of time at one place
  const f = p.f, o = { n: 0, tmin: Infinity, tmax: -Infinity, gust: -1, snow: 0, rain: 0, prec: 0 };
  for (let i = Math.max(0, Math.ceil((t0 - f.t0) / 3600)); i < f.temp.length && f.t0 + i * 3600 < t1; i++) {
    o.n++; const T = f.temp[i], g = f.gust[i];
    if (T != null) { if (T < o.tmin) { o.tmin = T; o.it = f.t0 + i * 3600; } if (T > o.tmax) { o.tmax = T; o.ix = f.t0 + i * 3600; } }
    if (g > o.gust) { o.gust = g; o.ig = f.t0 + i * 3600; o.dir = f.dir[i]; }
    o.snow += f.snow[i] || 0; o.rain += f.rain[i] || 0; o.prec += Math.max(0, f.prec[i] || 0);
  }
  const q = p.obs, t = NOW(), g = q ? Math.max(q.gust || 0, q.wind || 0) : 0;      // a storm can be stronger than its forecast: then the measurement counts
  if (g > o.gust && t0 <= t && t1 > t && t - q.t < 9000) Object.assign(o, { model: o.gust, gust: g, ig: q.t, dir: q.dir });
  return o;
}
const best = (get, sign = 1) => P.map(p => [get(p), p]).filter(x => x[0] != null && isFinite(x[0])).sort((a, b) => sign * (b[0] - a[0]));

/* ------------------------------------------------------------------ now: measured where there is a station, forecast elsewhere */
function nowAll() {
  const t = NOW();
  for (const p of P) {
    const o = p.obs && t - p.obs.t < 9000 ? p.obs : null;
    if (!o && !p.f) { p.now = null; continue; }
    p.now = o ? { temp: o.temp, wind: o.wind, dir: o.dir, t: o.t, measured: true } : { temp: at(p, 'temp', t), wind: at(p, 'wind', t), dir: p.f.dir[clamp(Math.round((t - p.f.t0) / 3600), 0, p.f.dir.length - 1)], t };
    p.tag.lastChild.innerHTML = `<b>${num(p.now.temp)}°</b><i>${p.now.wind < 1.5 ? 'calm' : arrow(p.now.dir, 15) + num(p.now.wind)}</i>`;
    p.tag.title = `${p.name}: ${num(p.now.temp)} °C, wind ${num(p.now.wind)} km/h from the ${from8(p.now.dir)}, ${o ? 'measured at ' + hm(o.t) : 'forecast'}`;
  }
  tagWidths();
}
async function stations() {
  const [c, ...u] = await Promise.allSettled([A.stationsCanada(-141, 67.4, -115, 73), ...P.filter(p => p.station).map(p => A.stationAlaska(p.station).then(l => { p.obs = A.nearest(l, p.lat, p.lon, 60); }))]);
  if (c.value) for (const p of P) if (p.measured && !p.station) p.obs = A.nearest(c.value, p.lat, p.lon);
  nowAll(); if (READY) { words(); table(); }
}

/* ------------------------------------------------------------------ the bulletin */
function words() {
  const t = NOW(), h48 = t + 48 * 3600, d3 = midnight(t) + 4 * 86400, long = x => `${dow(x)} ${partOfDay(x).replace('in the ', '')}`;
  { const w = best(p => p.now && p.now.temp), n = best(p => p.now && p.now.wind); const a = w[0], b = w[w.length - 1], c = n[0];
    lines.now = ['Now', `${Math.round(a[0]) - Math.round(b[0]) < 2 ? `About ${num(a[0])} °C everywhere.` : `From ${num(b[0])} °C at ${b[1].name} to ${num(a[0])} °C at ${a[1].name}.`} ${c[0] < 15 ? 'Hardly any wind.' : `Most wind at ${c[1].name}: ${num(c[0])} km/h from the ${from8(c[1].now.dir)}.`}`]; }
  { const g = best(p => (p.s = sum(p, t - 1800, h48)).gust), a = g[0], more = g.slice(1).filter(x => x[0] >= 60).slice(0, 3).map(x => x[1].name);
    lines.wind = ['Wind', a[0] < 45 ? `No strong wind until ${long(h48)}. Gusts stay below ${num(Math.ceil((a[0] + 1) / 5) * 5)} km/h everywhere.` : a[1].s.model != null ? `Strongest gusts: ${num(a[0])} km/h at ${a[1].name}, measured at ${hm(a[1].s.ig)}.${a[0] - a[1].s.model > 8 ? ` The forecast is lower there, with ${num(a[1].s.model)} km/h at most until ${long(h48)}.` : ''}${more.length ? ` Over 60 km/h also at ${list(more)}.` : ''}`
      : `Strongest gusts until ${long(h48)}: ${num(a[0])} km/h at ${a[1].name}, ${long(a[1].s.ig)}, from the ${from8(a[1].s.dir)}.${more.length ? ` Over 60 km/h also at ${list(more)}.` : ''}`]; }
  { const s = P.map(p => sum(p, t, d3)), sn = best(p => s[P.indexOf(p)].snow), ra = best(p => s[P.indexOf(p)].rain), wet = ra[0][0] >= 1, white = sn[0][0] >= 1, end = dow(d3 - 7200);
    const a = `${num(sn[0][0], sn[0][0] < 3 ? 1 : 0)} cm at ${sn[0][1].name}`, b = `${num(ra[0][0], ra[0][0] < 3 ? 1 : 0)} mm at ${ra[0][1].name}`;
    lines.wet = [wet ? white ? 'Rain and snow' : 'Rain' : 'Snow', wet || white ? `${wet ? `Most rain until ${end}: about ${b}.` : ''}${wet && white ? ' ' : ''}${white ? `Most snow until ${end}: about ${a}.` : ''}` : `Hardly any ${ra[0][0] > .2 ? 'rain or snow' : 'snow'} until ${end}, at any place.`]; }
  lines.light = ['Light', lightWords(t)];
  $('#written').textContent = `${SAVED ? `The forecast service does not answer right now. This is the forecast of ${dow(SAVED)} ${hm(SAVED)}.` : `Written automatically, ${dow(t)} ${hm(t)}.`} All times on this page are Inuvik time (UTC${num(clock.off / 3600)}).`;
  bulletin();
}
/* the sun at all places at once */
function lightWords(t) {
  const l = P.map(p => ({ p, L: light(t, p.lat, p.lon) })), dark = l.filter(x => !x.L.day), always = l.filter(x => x.L.day && x.L.day[2]);
  const when = (x, test) => nextDay(t, test, x.p.lat, x.p.lon), n = P.length;
  if (dark.length) {
    const b = dark.map(x => ({ x, d: when(x, q => q.day) })).sort((a, b) => a.d - b.d), f = b[0], z = b[b.length - 1];
    return `The sun stays below the horizon at ${dark.length === n ? 'all places' : `${dark.length} of ${n} places`}. It comes back first at ${f.x.p.name}, on ${dm(f.d)}${b.length > 1 && dms(z.d) !== dms(f.d) ? `, and last at ${z.x.p.name}, on ${dm(z.d)}` : ''}.`;
  }
  if (always.length) {
    const b = always.map(x => ({ x, d: when(x, q => !q.day || !q.day[2]) })).sort((a, b) => a.d - b.d), z = b[b.length - 1];
    return `The sun is up day and night at ${always.length === n ? 'all places' : `${always.length} of ${n} places`}. It sets again first at ${b[0].x.p.name}, on ${dm(b[0].d)}${b.length > 1 ? `, and last at ${z.x.p.name}, on ${dm(z.d)}` : ''}.`;
  }
  const h = l.map(x => [(x.L.day[1] - x.L.day[0]) / 3600, x.p]).sort((a, b) => a[0] - b[0]), a = h[0], b = h[n - 1];
  return `${num(b[0], 1)} hours of sun today at ${b[1].name}, ${num(a[0], 1)} at ${a[1].name}.`;
}
async function warnings() {
  const us = P.filter(p => p.country === 'US'), [c, ...u] = await Promise.allSettled([A.warningsCanada(-141.5, 67, -114.5, 73.5), ...us.map(p => A.warningsAlaska(p.lat, p.lon))]), all = new Map();
  const add = (w, p) => { const k = w.name, x = all.get(k) || { name: w.name, places: new Set(), until: 0 }; x.places.add(p.name); x.until = Math.max(x.until, w.until || 0); all.set(k, x); p.alarm = true; };
  for (const p of P) p.alarm = false;
  if (c.value) for (const w of c.value) for (const p of P) if (p.country === 'CA' && A.inside(w.rings, p.lon, p.lat)) add(w, p);
  us.forEach((p, i) => { if (u[i].value) for (const w of u[i].value) add(w, p); });
  for (const p of P) { p.tag.classList.toggle('alarm', p.alarm); p.dot.classList.toggle('alarm', p.alarm); }
  const quiet = [c, ...u].every(x => x.status === 'fulfilled');
  if (all.size) lines.warn = [all.size > 1 ? 'Warnings' : 'Warning', [...all.values()].map(w => `${w.name}: ${list([...w.places])}${w.until ? `, until ${dow(w.until)} ${hm(w.until)}` : ''}.`).join(' '), true];
  else lines.warn = ['Warnings', quiet ? 'No weather warnings in force at any of the places.' : 'Not every warning service answers right now. See the page of the place.'];
  bulletin();
}

/* ------------------------------------------------------------------ ten days at all places */
const mix = (a, b, k) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * clamp(k, 0, 1))).join(' ')})`;
const INK = [22, 29, 33], BLUE = [11, 112, 178], RED = [196, 50, 29], WHITE = [255, 255, 255];
const small = (v, u) => `<b>${v}</b><small>${u}</small>`;
const MODES = {
  temp: { unit: 'Highest and lowest temperature of each day in °C. Blue: frost, red: thaw.',
    now: p => p.now && [`<b>${num(p.now.temp)}</b>`, p.now.temp], day: s => [small(num(s.tmax), num(s.tmin)), (s.tmax + s.tmin) / 2], fill: v => v < 0 ? mix(INK, BLUE, -v / 38) : mix(INK, RED, v / 22),
    say() { const a = [], b = []; each((p, s) => { a.push([s.tmin, p, s.it]); b.push([s.tmax, p, s.ix]); }); a.sort((x, y) => x[0] - y[0]); b.sort((x, y) => y[0] - x[0]); return `Coldest: ${num(a[0][0])} °C at ${a[0][1].name} on ${dow(a[0][2])}. Mildest: ${num(b[0][0])} °C at ${b[0][1].name} on ${dow(b[0][2])}.`; } },
  wind: { unit: 'Strongest gust of each day in km/h. The brighter, the stronger. Arrows show where the wind blows to.',
    now: p => p.now && [`<b>${num(p.now.wind)}</b>${arrow(p.now.dir, 14)}`, p.now.wind], day: s => [`<b>${num(s.gust)}</b>${arrow(s.dir, 14)}`, s.gust], fill: v => mix(INK, WHITE, (v - 15) / 85 + (v > 50 ? .06 : 0)), flip: v => v > 50,      // the small step keeps the numbers readable
    say() { const a = []; each((p, s) => a.push([s.gust, p, s.ig])); a.sort((x, y) => y[0] - x[0]); const f = a[0], g = a.find(x => x[1] !== f[1]); return `Strongest gusts: ${num(f[0])} km/h at ${f[1].name} on ${dow(f[2])}, ${num(g[0])} km/h at ${g[1].name} on ${dow(g[2])}.`; } },
  prec: { unit: 'Snow of each day in cm, rain in mm. First column: the sky now.',
    now: p => p.f && [`<i>${sky(at(p, 'cloud', NOW()))}</i>`, 0], day: s => s.rain >= .5 && s.rain > s.snow ? [small(num(s.rain), 'mm'), s.prec] : s.snow >= .3 ? [small(num(s.snow, s.snow < 1.95 ? 1 : 0), 'cm'), s.prec] : ['', 0], fill: v => mix(INK, BLUE, Math.sqrt(v / 14)),
    say() { const a = [], b = []; each((p, s) => { a.push([s.snow, p, s.d]); b.push([s.rain, p, s.d]); }); a.sort((x, y) => y[0] - x[0]); b.sort((x, y) => y[0] - x[0]); const o = []; if (b[0][0] >= .5) o.push(`Most rain in one day: ${num(b[0][0], b[0][0] < 3 ? 1 : 0)} mm at ${b[0][1].name} on ${dow(b[0][2])}.`); if (a[0][0] >= .5) o.push(`Most snow in one day: ${num(a[0][0], a[0][0] < 3 ? 1 : 0)} cm at ${a[0][1].name} on ${dow(a[0][2])}.`); return o.join(' ') || 'Hardly any snow or rain in the next ten days.'; } },
  sea: { unit: 'Highest water of each day in cm against the yearly mean, tide and storm surge together. Only places on the sea.', only: p => p.sea,
    now: p => p.level != null && [`<b>${plus(p.level, 0)}</b>`, p.level], day: (s, p, d) => { const v = p.high && p.high[d]; return v ? [`<b>${plus(v[0], 0)}</b>`, v[0]] : ['', 0]; }, fill: v => v > 0 ? mix(INK, BLUE, v / 80) : mix(INK, [101, 112, 122], -v / 80),
    say() { const a = seaTop(); return !a ? 'The sea level forecast could not be loaded.' : a[0] < 25 ? 'No high water in sight at any place.' : `Highest water: ${num(a[0])} cm above the yearly mean at ${a[1].name}, ${dow(a[2])} ${partOfDay(a[2]).replace('in the ', '')}.`; } },
};
const DAYS10 = 10;
const dayAt = (p, d) => sum(p, d * 86400 - p.f.off, (d + 1) * 86400 - p.f.off);       // d: number of the date, in the clock of the place
const each = f => { const d0 = dayNo(NOW()); for (const p of P) for (let k = 0; k < DAYS10; k++) { const s = dayAt(p, d0 + k); if (s.n > 11) { s.d = (d0 + k) * 86400 + 43200 - clock.off; f(p, s); } } };
const seaTop = () => P.flatMap(p => Object.entries(p.high || {}).filter(([d]) => +d >= dayNo(NOW())).map(([, v]) => [v[0], p, v[1]])).filter(v => v[2] > NOW() - 3600).sort((a, b) => b[0] - a[0])[0];
let MODE = 'temp';
function table() {
  const m = MODES[MODE], d0 = dayNo(NOW()), days = Array.from({ length: DAYS10 }, (_, k) => d0 + k), mid = d => d * 86400 + 43200 - clock.off;
  const cell = (v, cls = '') => { if (!v || v[0] === '') return `<td class="${cls}"></td>`; return `<td class="${cls}${m.flip && m.flip(v[1]) ? ' lit' : ''}" style="background:${m.fill(v[1])}">${v[0]}</td>`; };
  $('#grid').innerHTML = `<thead><tr><th scope="col"><span class="off">Place</span></th><th scope="col" class="cur">Now</th>${days.map((d, k) => `<th scope="col">${k ? dow(mid(d)).slice(0, 3) : 'Today'}<small>${D(mid(d)).getUTCDate()}</small></th>`).join('')}</tr></thead><tbody>`
    + P.filter(p => !m.only || m.only(p)).map(p => `<tr><th scope="row"><a href="${p.id}/">${esc(p.name)}</a></th>${cell(m.now(p), 'cur')}${days.map(d => { const s = p.f && dayAt(p, d); return cell(s && s.n > 5 && m.day(s, p, d)); }).join('')}</tr>`).join('') + '</tbody>';
  $('#grid-said').textContent = m.say(); $('#grid-unit').textContent = m.unit;
}
$('#mode').addEventListener('click', e => { const b = e.target.closest('button'); if (!b || !READY) return; MODE = b.dataset.m; $$('#mode button').forEach(x => x.setAttribute('aria-pressed', x === b)); table(); });
$('#grid').addEventListener('click', e => { const r = e.target.closest('tbody tr'); if (r && !e.target.closest('a')) location.href = $('a', r).getAttribute('href'); });

/* ------------------------------------------------------------------ the map with all places */
const tags = $('#tags'), wires = $('#wires');
for (const p of P) {
  const d = document.createElement('a'), a = document.createElement('a');
  d.href = a.href = p.id + '/'; d.className = 'pt'; d.tabIndex = -1; d.setAttribute('aria-hidden', 'true'); d.title = p.name;
  a.className = 'tag'; a.innerHTML = `<span>${esc(p.name)}</span><span class="v"></span>`;
  tags.append(d, a); p.dot = d; p.tag = a;
}
let sheet = null;
function tagWidths() { for (const p of P) p.w = p.tag.offsetWidth; if (sheet) sheet.neat(); }
/* Names stand beside their dots. On a large map crowded names move apart and keep a line to their dot,
   on a small one the less important ones wait until there is room. */
function place({ map, free, W, H, E }) {
  const tight = W < 760, small = W < 1250, gap = tight ? 9 : small ? 15 : 18, h = small ? 22 : 27; let s = '';
  if (tags.className !== (tight ? 'tight few' : small ? 'tight' : '')) { tags.className = tight ? 'tight few' : small ? 'tight' : ''; for (const p of P) p.w = p.tag.offsetWidth; }
  const q = P.map(p => { const c = map.latLngToContainerPoint([p.lat, p.lon]), o = { p, x: c.x + E, y: c.y + E, w: p.w || 120, h }; o.on = o.x > E + 3 && o.x < W - E - 3 && o.y > E + 3 && o.y < H - E - 3 && free(o.x - 3, o.y - 3, o.x + 3, o.y + 3); return o; });
  const seen = q.filter(o => o.on), hit = (l, X, Y, w, k) => l.X < X + w && l.X + l.w > X && l.Y < Y + k && l.Y + l.h > Y;
  const put = (l, side) => { l.side = side; l.X = side === 'r' ? l.x + gap : l.x - gap - l.w; l.Y = l.y - h / 2; }, ok = l => l.X > E + 2 && l.X + l.w < W - E - 2 && l.Y > E + 2 && l.Y + h < H - E - 2 && free(l.X, l.Y, l.X + l.w, l.Y + h);
  const put2 = [];
  if (tight) {
    for (const l of [...seen].sort((a, b) => a.p.rank - b.p.rank)) for (const [side, dy] of [[l.p.side, 0], [l.p.side === 'r' ? 'l' : 'r', 0], [l.p.side, -11], [l.p.side, 11]]) {
      put(l, side); l.Y += dy; if (ok(l) && !put2.some(m => hit(l, m.X - 2, m.Y - 1, m.w + 4, m.h + 2)) && !seen.some(m => m !== l && hit(l, m.x - 6, m.y - 6, 12, 12))) { put2.push(l); break; }
    }
  } else {
    for (const l of seen) { put(l, l.p.side); if (!ok(l)) { put(l, l.side === 'r' ? 'l' : 'r'); if (!ok(l)) put(l, l.p.side); } }
    for (let k = 0; k < 260; k++) {
      let moved = false;
      for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
        const a = seen[i], b = seen[j]; if (a.X + a.w + 5 < b.X || b.X + b.w + 5 < a.X) continue;
        const need = h + 3 - Math.abs(a.Y - b.Y); if (need < .5) continue;
        const u = a.Y < b.Y || (a.Y === b.Y && a.y <= b.y) ? a : b, d = u === a ? b : a; u.Y -= need / 2; d.Y += need / 2; moved = true;
      }
      for (const l of seen) for (const o of seen) if (o !== l && hit(l, o.x - 8, o.y - 8, 16, 16)) { const up = l.Y + h - (o.y - 8), dn = o.y + 8 - l.Y; l.Y += up < dn ? -up / 2 - .6 : dn / 2 + .6; moved = true; }
      if (!moved) break;
    }
    for (const l of [...seen].sort((a, b) => a.p.rank - b.p.rank)) if (ok(l) && !put2.some(m => hit(l, m.X, m.Y, m.w, m.h)) && !seen.some(m => m !== l && hit(l, m.x - 5, m.y - 5, 10, 10))) put2.push(l);
    for (const l of put2) { const x = l.side === 'r' ? l.X : l.X + l.w; s += `<path d="M${r1(l.x)} ${r1(l.y)}L${r1(x + (l.side === 'r' ? -7 : 7))} ${r1(l.Y + h / 2)}H${r1(x)}"/>`; }
  }
  for (const o of q) {
    o.p.dot.style.cssText = o.on ? `left:${r1(o.x)}px;top:${r1(o.y)}px` : 'visibility:hidden';
    o.p.tag.style.cssText = put2.includes(o) ? `left:${r1(o.X)}px;top:${r1(o.Y)}px` : 'visibility:hidden';
  }
  wires.setAttribute('viewBox', `0 0 ${W} ${H}`); wires.innerHTML = s;
}
function names(L, map) {
  const g = L.layerGroup().addTo(map);
  for (const l of S.lines) g.addLayer(L.polyline([[l[0], l[1]], [l[2], l[3]]], { color: '#fff', weight: 1.3, opacity: .85, dashArray: '7 5', interactive: false })).addLayer(L.marker([l[2] - 2.05, l[3]], { interactive: false, keyboard: false, icon: L.divIcon({ className: 'border', html: '<span>Alaska</span><span>Yukon</span>', iconSize: null }) }));
  return { addTo() { tags.hidden = wires.hidden = false; g.addTo(map); return this; }, remove() { tags.hidden = wires.hidden = true; g.remove(); } };
}
function startMap() {
  const noonSun = light(NOW(), 70, -137), bright = noonSun.top > 9, dark = noonSun.low < -8, order = ['night', 'colour', 'radar'];
  sheet = A.satMap({
    lat: 70, lon: -137, bounds: [[62.5, -179.9], [76.5, -98]], min: 3.5, max: 9, snap: .25, coast: 'data/coast.json', thin: .8, fine: 1.5, order, names, tick: place,
    view(map) {
      const box = $('#mapbox').getBoundingClientRect(), fit = (l, t, r, b) => map.fitBounds([[67.7, -157.4], [72.1, -117.4]], { paddingTopLeft: [l, t], paddingBottomRight: [r, b], animate: false });
      if (box.width < 760) return fit(16, 30, 16, 30);
      fit(120, 60, 130, 80);
      const k = $('.layers').getBoundingClientRect(), west = map.latLngToContainerPoint([71.29, -156.79]);      // the panel must not hide the westernmost place
      if (box.left + west.x < k.right + 14 && box.top + west.y > k.bottom - Math.max(k.height, 408) - 18) fit(k.right - box.left + 22, 50, 66, 70);
    },
    find: { night: A.passes.daily(['night', 'night20'], 70, -137, 480000, 800000, .3, S.places), colour: A.passes.daily(['day', 'day20'], 70, -137, 480000, 800000, .3, S.places), radar: A.passes.strips() },
  });
  if (!sheet) return;
  const { map } = sheet; map.on('zoomstart', () => tags.parentElement.classList.add('moving')); map.on('zoomend', () => tags.parentElement.classList.remove('moving'));
  const pick = k => { $(`input[name="layer"][value="${k}"]`).checked = true; return sheet.choose(k).then(l => l.length); };
  sheet.offer('night', dark); sheet.offer('colour', bright);
  pick(bright ? 'colour' : 'night').then(n => n || (bright && dark && pick('night'))).then(n => n || pick('radar'));
  if (!bright && noonSun.top > 5) sheet.find('colour').then(l => sheet.offer('colour', l.length > 0));      // in February and October only the south is lit
}

/* ------------------------------------------------------------------ what the portal's own update job adds: sea level, webcams, season */
function region(j) {
  REGION = j; const t = NOW();
  for (const p of P) {
    const q = j.sea && j.sea[p.id]; if (!q) continue;
    p.high = {}; q.v.forEach((v, i) => { if (v == null) return; const T = q.t + i * q.step, d = Math.floor((T + (p.f ? p.f.off : clock.off)) / 86400); if (!p.high[d] || v > p.high[d][0]) p.high[d] = [v, T]; });
    const x = (t - q.t) / q.step, i = Math.floor(x); p.level = i >= 0 && i < q.v.length - 1 ? q.v[i] + (q.v[i + 1] - q.v[i]) * (x - i) : null;
  }
  const a = seaTop(), n = P.filter(p => p.sea).length;
  if (a) { lines.sea = ['Sea level', a[0] < 25 ? `No high water in sight: at most ${num(Math.max(0, a[0]))} cm above the yearly mean at the ${n} places on the sea.` : `Highest water in the next days: ${num(a[0])} cm above the yearly mean at ${a[1].name}, ${dow(a[2])} ${partOfDay(a[2]).replace('in the ', '')}.`]; bulletin(); }
  if (READY) table();
  if (j.season) season(j.season); else $('#season').hidden = true;
}
function webcams(j) {
  const t = NOW(), shots = S.cams.map(c => c.cams.map(q => { const [d, ms] = ((j.cams[q.id] || [])[0] || '/').split('/'); return { ...c, cam: q.id, looks: q.looks, d, ms, t: ms / 1000 }; }).find(q => q.ms && t - q.t < 36 * 3600)).filter(Boolean);     // of each place the first camera that works
  if (!shots.length) { $('#cams').hidden = true; return; }
  $('#cam-row').innerHTML = shots.map(c => `<figure><a href="${c.place}/#cams"><img src="https://images.wcams-static.faa.gov/webimages/${c.site}/${c.d}/${c.cam}-${c.ms}.jpg" alt="${esc(by(c.place).name)}, looking ${c.looks}" loading="lazy" width="640" height="480"></a><figcaption><b>${esc(by(c.place).name)}</b><span>${dow(c.t)} ${hm(c.t)}, looking ${c.looks}</span></figcaption></figure>`).join('');
  $$('#cam-row img').forEach(i => { i.onerror = () => { i.closest('figure').remove(); if (!$('#cam-row figure')) $('#cams').hidden = true; }; });
}

/* ------------------------------------------------------------------ this season against all earlier ones, place by place */
function season(j) {
  const rows = k => P.map(p => ({ p, v: j[k][p.id] })).filter(r => r.v), draws = [];
  const count = (r, f) => r.filter(x => f(x.v)).length, words = (r, a, b) => { const m = count(r, v => v.now < v.mid), n = r.length; const at = q => q === n ? `at all ${n} places` : `at ${q} of ${n} places`; return m * 2 >= n ? `${a} ${at(m)}` : `${b} ${at(n - m)}`; };
  const chart = (host, r, colour, label) => {
    const draw = () => {
      const W = host.clientWidth, L = W < 420 ? 104 : 132, R = 66, rh = 27, T = 24, Hh = T + r.length * rh + 6, a = lo(r.map(x => x.v.lo)), b = hi(r.map(x => Math.max(x.v.hi, x.v.now))), pad2 = (b - a) * .04, x = v => L + (v - a + pad2) / (b - a + 2 * pad2) * (W - L - R);
      const step = [100, 200, 250, 500, 1000].find(q => (b - a) / q <= (W < 420 ? 4 : 6)) || 1000; let g = '';
      for (let v = Math.ceil((a - pad2) / step) * step; v <= b + pad2; v += step) g += `<line class="grid" x1="${r1(x(v))}" x2="${r1(x(v))}" y1="${T - 4}" y2="${Hh - 4}"/>` + text(r1(x(v)), 13, big(v), '', 'middle');
      host.innerHTML = `<svg viewBox="0 0 ${W} ${Hh}" height="${Hh}" role="img" aria-label="${label}">${g}` + r.map(({ p, v }, i) => { const y = T + i * rh + rh / 2, few = v.mid < 100, d = few ? v.now - v.mid : Math.round((v.now / v.mid - 1) * 100);      // early in the season a percentage says nothing
        return `<a href="${p.id}/#season"><title>${esc(p.name)}: ${big(v.now)}, middle ${big(v.mid)}, ${big(v.lo)} to ${big(v.hi)} in ${v.n} years</title><rect x="0" y="${y - rh / 2}" width="${W}" height="${rh}" fill="transparent"/>${text(0, y + 4.5, p.name, 'nm')}<rect x="${r1(x(v.lo))}" y="${y - 5}" width="${r1(x(v.hi) - x(v.lo))}" height="10" fill="var(--night)"/><rect x="${r1(x(v.p25))}" y="${y - 5}" width="${r1(x(v.p75) - x(v.p25))}" height="10" fill="#b9c4cc"/><line class="base" x1="${r1(x(v.mid))}" x2="${r1(x(v.mid))}" y1="${y - 8}" y2="${y + 8}"/><circle cx="${r1(x(v.now))}" cy="${y}" r="6" fill="${colour}" stroke="#fff" stroke-width="2"/>${text(W, y + 4.5, d ? plus(d, 0) + (few ? '' : ' %') : 'as usual', 'v', 'end')}</a>`; }).join('') + '</svg>';
    };
    host.classList.add('stack'); draws.push(draw); draw();
  };
  const f = rows('frost'), h = rows('thaw'), day = Date.parse(j.to + 'T12:00:00Z') / 1000, date = `${+j.until.slice(8)} ${MONTHS[+j.until.slice(5, 7) - 1]}`;
  $('#frost-say').textContent = `Degree-days of frost from 1 September to ${date}. ${words(f, 'Milder than the middle winter', 'Colder than the middle winter')}.`;
  $('#thaw-head').textContent = `Warmth of summer ${j.year}`; $('#thaw-say').textContent = `Degree-days of thaw in the whole year. ${words(h, 'Cooler than the middle summer', 'Warmer than the middle summer')}.`;
  chart($('#frost'), f, 'var(--blue)', 'Frost of this winter at each place compared with all winters since 1991'); chart($('#thaw'), h, 'var(--red)', 'Warmth of the last summer at each place compared with all summers since 1991');
  if (NOW() - day > 25 * 86400) $('#season').hidden = true;
  new ResizeObserver(() => draws.forEach(d => d())).observe($('#frost'));
}

/* ------------------------------------------------------------------ start */
let tries = 0;
function useForecast(places, saved) {
  const t = NOW(), a = places[P[0].id]; if (!a || a.t0 > t || a.t0 + a.temp.length * 3600 < t + 36 * 3600) throw new Error('forecast for other days');
  SAVED = saved; for (const p of P) p.f = places[p.id] || p.f; if (P.some(p => !p.f)) return;
  READY = true; nowAll(); words(); if (REGION) region(REGION); table();
}
async function forecast() {
  try {
    const l = await getJSON(S.url), o = {};
    P.forEach((p, i) => { const h = l[i].hourly; o[p.id] = { off: l[i].utc_offset_seconds, t0: h.time[0], temp: h.temperature_2m, wind: h.wind_speed_10m, dir: h.wind_direction_10m, gust: h.wind_gusts_10m, prec: h.precipitation, rain: h.rain, snow: h.snowfall, cloud: h.cloud_cover }; });
    clock.off = o.inuvik ? o.inuvik.off : clock.off; tries = 0; useForecast(o, null); copy.set('front', { t: NOW(), places: o });
  } catch {
    if (!READY) {
      const c = [copy.get('front'), await getJSON('data/forecast.json').catch(() => null)].filter(x => x && x.places && NOW() - x.t < 4 * 86400).sort((a, b) => b.t - a.t)[0];
      let shown = false; if (c) try { useForecast(c.places, c.t); shown = true; } catch {}
      if (!shown) $('#written').textContent = $('#grid-said').textContent = 'The forecast service does not answer right now. This page keeps trying.';
    }
    if (tries < 7) setTimeout(forecast, 5000 * 2 ** tries++);
  }
}
const own = (f, use, none) => getJSON(`data/${f}.json?${Math.floor(NOW() / 600)}`).then(use).catch(e => { console.warn(f, e.message); none(); });
startMap(); forecast(); stations(); warnings();
lines.light = ['Light', lightWords(NOW())]; bulletin();
own('region', region, () => { $('#season').hidden = true; }); own('webcams', webcams, () => { $('#cams').hidden = true; });
document.fonts.ready.then(tagWidths);
setInterval(() => { if (!document.hidden) { tries = 0; forecast(); stations(); warnings(); own('region', region, () => {}); own('webcams', webcams, () => {}); } }, 20 * 60000);
A.chrome();
})();
