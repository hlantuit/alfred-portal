/* ALFRED portal: what all pages share. Small helpers, time and sun, words, warnings and the satellite map.
   front.js (all places) and place.js (one place) build on it.
   Every page asks the public services directly, so what it shows is current even if the portal's own update job is late. */
window.ALFRED = (() => {
'use strict';

const S = JSON.parse(document.getElementById('site').textContent);
const $ = (q, r = document) => r.querySelector(q);
const $$ = (q, r = document) => [...r.querySelectorAll(q)];

/* ------------------------------------------------------------------ small helpers */
const pad = n => String(n).padStart(2, '0');
const num = (v, d = 0) => v == null || !isFinite(v) ? '–' : v.toFixed(d).replace(/^-(0(\.0+)?)$/, '$1').replace('-', '\u2212');
const plus = (v, d) => (Number(v.toFixed(d)) > 0 ? '+' : '') + num(v, d);
const big = v => Math.round(v).toLocaleString('en-CA');
const lo = a => { let m = Infinity; for (const v of a) if (v != null && v < m) m = v; return m; };
const hi = a => { let m = -Infinity; for (const v of a) if (v != null && v > m) m = v; return m; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const nb = s => s.replace(/Sentinel-\d/g, '<em>$&</em>');                 // never broken at the hyphen
const r1 = v => Math.round(v * 10) / 10;
const text = (x, y, s, c = '', a = 'start') => `<text class="${c}" x="${x}" y="${y}" text-anchor="${a}">${esc(s)}</text>`;

function getJSON(url, ms = 25000, init = {}) {
  const c = new AbortController(), h = setTimeout(() => c.abort(), ms);
  return fetch(url, { ...init, signal: c.signal }).then(r => {
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }).finally(() => clearTimeout(h));
}

/* ------------------------------------------------------------------ time
   Everything is kept as seconds UTC and shown in the clock time of the page. */
const clock = { off: S.offset };
const NOW = () => Date.now() / 1000;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const D = t => new Date((t + clock.off) * 1000);
const hm = t => pad(D(t).getUTCHours()) + ':' + pad(D(t).getUTCMinutes());
const dow = t => DAYS[D(t).getUTCDay()];
const dm = t => D(t).getUTCDate() + ' ' + MONTHS[D(t).getUTCMonth()];
const dms = t => D(t).getUTCDate() + ' ' + MONTHS[D(t).getUTCMonth()].slice(0, 3);
const stamp = t => dow(t).slice(0, 3) + ' ' + dms(t) + ', ' + hm(t);
const dayNo = t => Math.floor((t + clock.off) / 86400);
const midnight = t => dayNo(t) * 86400 - clock.off;
const utcDay = t => new Date(t * 1000).toISOString().slice(0, 10);
const sec = s => Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.slice(0, 19).replace(' ', 'T') + 'Z') / 1000;   // times without a zone are UTC
const partOfDay = t => { const h = D(t).getUTCHours(); return h < 6 ? 'in the night' : h < 12 ? 'in the morning' : h < 18 ? 'in the afternoon' : 'in the evening'; };

/* ------------------------------------------------------------------ wind and weather words */
const WIND8 = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const from8 = d => d == null ? '' : WIND8[Math.round(d / 45) % 8];
const short16 = d => d == null ? '' : ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(d / 22.5) % 16];
const arrow = (d, s = 20) => d == null ? '' : `<svg viewBox="0 0 20 20" width="${s}" height="${s}" aria-hidden="true"><g transform="rotate(${Math.round(d + 180)} 10 10)" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M10 18V3M4.4 8.8 10 2.6l5.6 6.2"/></g></svg>`;
const temps = (a, b) => Math.round(b) - Math.round(a) < 2 ? `about ${num((a + b) / 2)} °C` : `${num(a)} to ${num(b)} °C`;
const sky = c => c < 25 ? 'clear' : c < 60 ? 'partly cloudy' : 'cloudy';
const windWord = g => g >= 90 ? 'storm' : g >= 62 ? 'gale' : g >= 45 ? 'strong wind' : 'wind';

/* ------------------------------------------------------------------ sun */
const RAD = Math.PI / 180;
function sun(t, lat = S.lat, lon = S.lon) {           // elevation of the sun in degrees
  const d = t / 86400 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l));
  const ha = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(ha)) / RAD;
}
function light(t, lat, lon) {                          // the light of the day that contains t
  const a = midnight(t), e = [];
  for (let k = 0; k <= 288; k++) e.push(sun(a + k * 300, lat, lon));
  const span = lim => { const i = e.findIndex(v => v > lim); if (i < 0) return null; let j = 288; while (e[j] <= lim) j--; return [a + i * 300, a + j * 300, i === 0 && j === 288]; };
  return { top: hi(e), low: lo(e), day: span(-0.833), dusk: span(-6) };
}
function nextDay(t, test, lat, lon) { for (let k = 0; k < 370; k++) { const x = midnight(t) + k * 86400 + 43200; if (test(light(x, lat, lon))) return x; } return null; }

/* ------------------------------------------------------------------ the bulletin, filled block by block */
const lines = {};
function bulletin() {
  $('#bulletin').replaceChildren(...S.bulletin.filter(k => lines[k]).flatMap(k => {
    const [head, words, alarm] = lines[k], dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = head; dd.textContent = words; if (alarm) { dt.className = dd.className = 'alarm'; }
    return [dt, dd];
  }));
}

/* ------------------------------------------------------------------ warnings of the two weather services: [{name, until, rings}] */
async function warningsCanada(w, s, e, n) {
  const j = await getJSON(`https://api.weather.gc.ca/collections/weather-alerts/items?f=json&limit=200&bbox=${w},${s},${e},${n}`), out = [];
  for (const f of j.features || []) {
    const p = f.properties || {}, name = p.alert_name_en || p.alert_type, g = f.geometry || {};
    if (!name || /ended|cancel/i.test(p.status_en || '')) continue;
    out.push({ name: cap(name), until: Date.parse(p.event_end_datetime || p.expiration_datetime) / 1000 || null, rings: g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [] });
  }
  return out;
}
async function warningsAlaska(lat, lon) {
  const j = await getJSON(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`);
  return (j.features || []).map(f => ({ name: f.properties.event, until: Date.parse(f.properties.ends || f.properties.expires) / 1000 || null }));
}
const inside = (polys, lon, lat) => polys.some(p => { let c = false; const r = p[0]; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > lat) !== (r[j][1] > lat) && lon < (r[j][0] - r[i][0]) * (lat - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; });

/* ------------------------------------------------------------------ measurements of the weather stations
   Both return [{name, lat, lon, t, temp, wind, gust, dir}], newest first, wind in km/h. */
const STATION = ['stn_nam-value', 'date_tm-value', 'air_temp', 'avg_wnd_spd_10m_pst10mts', 'avg_wnd_dir_10m_pst10mts', 'avg_wnd_spd_10m_pst2mts', 'avg_wnd_dir_10m_pst2mts', 'max_wnd_gst_spd_10m_pst10mts'];
async function stationsCanada(w, s, e, n, hours = 2.5, limit = 400) {
  const from = new Date(Date.now() - hours * 3600e3).toISOString().slice(0, 19) + 'Z';
  const j = await getJSON(`https://api.weather.gc.ca/collections/swob-realtime/items?f=json&bbox=${w},${s},${e},${n}&datetime=${from}/..&limit=${limit}&sortby=-date_tm-value&_is-minutely_obs-value=false&properties=${STATION.join(',')}`);
  return (j.features || []).map(f => { const p = f.properties, c = (f.geometry || {}).coordinates || []; return { name: p['stn_nam-value'], lon: c[0], lat: c[1], t: Date.parse(p['date_tm-value']) / 1000, temp: p.air_temp, wind: p.avg_wnd_spd_10m_pst10mts ?? p.avg_wnd_spd_10m_pst2mts, dir: p.avg_wnd_dir_10m_pst10mts ?? p.avg_wnd_dir_10m_pst2mts, gust: p.max_wnd_gst_spd_10m_pst10mts }; }).filter(o => o.temp != null);
}
async function stationAlaska(id) {
  const j = await getJSON(`https://api.weather.gov/stations/${id}/observations?limit=8`), v = x => x && x.value != null ? x.value : null;
  return (j.features || []).map(f => { const p = f.properties, c = f.geometry.coordinates; return { name: id, lon: c[0], lat: c[1], t: Date.parse(p.timestamp) / 1000, temp: v(p.temperature), wind: v(p.windSpeed), dir: v(p.windDirection), gust: v(p.windGust) }; }).filter(o => o.temp != null);
}
/* the newest measurement near a place, not older than two and a half hours */
const nearest = (list, lat, lon, km = 25) => list.filter(o => NOW() - o.t < 9000 && o.wind != null && Math.hypot((o.lat - lat) * 111.2, (o.lon - lon) * 111.2 * Math.cos(lat * RAD)) < km).sort((a, b) => b.t - a.t || (b.gust != null) - (a.gust != null))[0] || null;

/* ------------------------------------------------------------------ the satellite map */
const GIBS = e => `https://gibs.earthdata.nasa.gov/wms/epsg${e}/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:${e}`;
const PC = 'https://planetarycomputer.microsoft.com/api';
const SAT = {
  s1: { layer: 'OPERA_L2_Radiometric_Terrain_Corrected_SAR_Sentinel-1', name: 'Sentinel-1 radar', cmr: 'OPERA_L2_RTC-S1_V1', a: 0, b: 118, g: .62 },
  ni: { layer: 'NISAR_L2_Geocoded_Polarimetric_Covariance', name: 'NISAR radar', cmr: 'NISAR_L2_GCOV_V1', a: 6, b: 92, g: .88 },
  night: { layer: 'VIIRS_NOAA21_DayNightBand', name: 'NOAA-21, night camera', cmr: 'VJ202DNB_NRT', node: 13.41, auto: 1.15 },
  night20: { layer: 'VIIRS_NOAA20_DayNightBand', name: 'NOAA-20, night camera', cmr: 'VJ102DNB_NRT', node: 13.55, auto: 1.15 },
  day: { layer: 'VIIRS_NOAA21_CorrectedReflectance_TrueColor', name: 'NOAA-21', cmr: 'VJ202IMG_NRT', node: 13.41, black: true },      // black: where the sun is too low, the image is solid black
  day20: { layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', name: 'NOAA-20', cmr: 'VJ102IMG_NRT', node: 13.55, black: true },
  pass: { layer: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor_Granule', name: 'NOAA-20', cmr: 'VJ102IMG_NRT', node: 13.55, polar: true },
  s2: { layer: 'visual', name: 'Sentinel-2' },
};
/* one calm range of blue-greys, so that all black-and-white images look alike */
const tone = (a, b, g) => { const out = new Uint8ClampedArray(768); for (let v = 0; v < 256; v++) { const k = clamp((v - a) / (b - a), 0, 1) ** g, A = [9, 20, 42], M = [94, 122, 146], Z = [250, 252, 253]; for (let c = 0; c < 3; c++) out[v * 3 + c] = k < .5 ? A[c] + (M[c] - A[c]) * k * 2 : M[c] + (Z[c] - M[c]) * (k * 2 - 1); } return out; };
const pic1 = url => new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = url; });
const pic = url => pic1(url).catch(() => new Promise(r => setTimeout(r, 1800)).then(() => pic1(url)));      // a lost request is repeated once
const sheetOf = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })]; };
const filled = (q, m, black) => q[m + 3] > 0 && !(black && Math.max(q[m], q[m + 1], q[m + 2]) < 9);           // does an image have something to show at this pixel?
const MERC = 20037508.342789244;
const merc = (lat, lon) => [lon * MERC / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * MERC / Math.PI];
/* longitude and latitude to the polar map grid (EPSG:3413) in which NASA keeps the single overpasses */
const polar = (() => { const e = .0818191908426, a = 6378137, ts = p => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2), c = 70 * RAD, k = a * Math.cos(c) / Math.sqrt(1 - (e * Math.sin(c)) ** 2) / ts(c); return (lat, lon) => { const r = k * ts(lat * RAD), l = (lon + 45) * RAD; return [r * Math.sin(l), -r * Math.cos(l)]; }; })();

const KEYS = {
  radar: '<i></i><div><span>smooth ice, calm water</span><span>rough ice, land</span></div><p>Radar sees through darkness and cloud. It shows how rough the surface is, not how thick the ice is.</p>',
  night: '<i></i><div><span>open water, new ice</span><span>snow, ice, cloud</span></div><p>Taken by moonlight and twilight. Coarser than radar, and clouds hide the ice. Bright streaks are often northern lights.</p>',
  colour: '<p>What the eye would see. White can be snow, ice or cloud.</p>',
  sharp: '<p>What the eye would see, in 10 metre detail. White can be snow, ice or cloud.</p>',
  snow: '<p class="sw"><b style="background:#5fd6ff"></b>snow on land</p><p class="sw"><b style="background:#8d979e"></b>cloud, no view</p><p>Below it the land without snow and cloud. Snow on the sea ice is left out.</p>',
};

/* o: lat, lon, bounds, min, max, snap, view(map), coast, names(L, map), find: {group: async () => passes}, tick({map, free, E}), order: [groups] */
function satMap(o) {
  if (!window.L) { $('#pass-text').textContent = 'The map could not be loaded'; return null; }
  const L = window.L, touch = matchMedia('(pointer: coarse)').matches;
  const map = L.map('mapbox', { zoomControl: false, attributionControl: false, scrollWheelZoom: false, dragging: !touch, minZoom: o.min, maxZoom: o.max, zoomSnap: o.snap || .5, maxBounds: o.bounds, maxBoundsViscosity: 1, keyboard: true });
  o.view(map);
  for (const [n, z] of [['base', 150], ['ground', 180], ['coast', 350]]) { const p = map.createPane(n); p.style.zIndex = z; p.style.pointerEvents = 'none'; }
  map.on('focus click', () => map.scrollWheelZoom.enable()); map.on('mouseout blur', () => map.scrollWheelZoom.disable());

  /* coast */
  const coast = L.layerGroup().addTo(map); let rings = null;
  const land = getJSON(o.coast).then(j => {
    rings = j.rings.map(r => { let x = r[0], y = r[1]; const q = [[y / j.scale, x / j.scale]]; for (let i = 2; i < r.length; i += 2) { x += r[i]; y += r[i + 1]; q.push([y / j.scale, x / j.scale]); } return q; });
    L.polygon(rings, { renderer: L.canvas({ pane: 'base', padding: .4 }), pane: 'base', stroke: false, fillColor: '#e8ecee', fillOpacity: 1, fillRule: 'evenodd', interactive: false }).addTo(map);
    const rc = L.canvas({ pane: 'coast', padding: .4 }), thin = o.thin || 1;
    coast.addLayer(L.polyline(rings, { renderer: rc, pane: 'coast', color: '#09142a', weight: 3 * thin, opacity: .4, interactive: false }));
    coast.addLayer(L.polyline(rings, { renderer: rc, pane: 'coast', color: '#ffffff', weight: 1.2 * thin, opacity: .85, interactive: false }));
  }).catch(() => {});
  const names = o.names(L, map);

  /* cuts an image to where it has data. A small mask tells inside from outside, and along its edge black means empty */
  function cut(g, px, mask) {
    const n = mask.width, [, k] = sheetOf(n); k.drawImage(mask, 0, 0); const a = k.getImageData(0, 0, n, n).data, zone = new Uint8Array(n * n), d = g.getImageData(0, 0, px, px), q = d.data;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let c = 0; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) c += a[(clamp(j + v, 0, n - 1) * n + clamp(i + u, 0, n - 1)) * 4 + 3] > 0; zone[j * n + i] = c === 9 ? 2 : c ? 1 : 0; }
    for (let y = 0, m = 0; y < px; y++) { const r = (y * n / px | 0) * n; for (let x = 0; x < px; x++, m += 4) { const z = zone[r + (x * n / px | 0)]; if (!z || (z === 1 && q[m] + q[m + 1] + q[m + 2] < 45)) q[m + 3] = 0; } }
    g.putImageData(d, 0, 0);
  }
  /* the strip of a camera has a ragged, bright rim: it is taken off, and the edge fades into what lies below. True if there is no edge */
  function soften(g, px, mask, black) {
    const n = mask.width, [c, k] = sheetOf(n); k.drawImage(mask, 0, 0); const d = k.getImageData(0, 0, n, n), a = d.data; let on = Uint8Array.from({ length: n * n }, (_, m) => filled(a, m * 4, black));
    const round = m => { const i = m % n, j = m / n | 0; let q = 0; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) q += on[clamp(j + v, 0, n - 1) * n + clamp(i + u, 0, n - 1)]; return q; };
    if (black) on = on.map((v, m) => v || round(m) > 4);                             // a single dark spot in the sea is no gap
    for (let k = black ? 2 : 1; k--;) on = on.map((_, m) => round(m) === 9);
    if (on.every(v => v)) return true;
    on.forEach((v, m) => { a[m * 4 + 3] = v ? 255 : 0; });
    k.putImageData(d, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(c, 0, 0, px, px); g.globalCompositeOperation = 'source-over'; return false;
  }
  /* one image as tiles */
  const colours = (g, px, lut) => { const d = g.getImageData(0, 0, px, px), q = d.data; for (let i = 0; i < q.length; i += 4) { const v = ((q[i] * 77 + q[i + 1] * 150 + q[i + 2] * 29) >> 8) * 3; q[i] = lut[v]; q[i + 1] = lut[v + 1]; q[i + 2] = lut[v + 2]; } g.putImageData(d, 0, 0); };
  async function gibsTile(g, p, a, b, px) {
    const sat = SAT[p.sat], [c, h] = sheetOf(px); let whole = false;
    if (sat.polar) {                                   // redrawn from the polar grid, pixel by pixel
      const n = 96, X = new Float64Array(px * px), Y = new Float64Array(px * px), R = new Float64Array(px); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let j = 0; j < px; j++) R[j] = Math.atan(Math.sinh((a.y + (b.y - a.y) * (j + .5) / px) / 6378137)) / RAD;
      for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) { const [x, y] = polar(R[j], (a.x + (b.x - a.x) * (i + .5) / px) / MERC * 180), m = j * px + i; X[m] = x; Y[m] = y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const u = `${GIBS(3413)}&LAYERS=${sat.layer}&TIME=${p.time}&BBOX=${x0},${y0},${x1},${y1}`, [img, mask] = await Promise.all([pic(`${u}&FORMAT=image/jpeg&WIDTH=${px}&HEIGHT=${px}`), pic(`${u}&FORMAT=image/png&TRANSPARENT=true&WIDTH=${n}&HEIGHT=${n}`)]);
      const [, s] = sheetOf(px); s.drawImage(img, 0, 0, px, px); s.globalCompositeOperation = 'destination-in'; s.drawImage(mask, 0, 0, px, px);
      const q = new Uint32Array(s.getImageData(0, 0, px, px).data.buffer), out = h.createImageData(px, px), w = new Uint32Array(out.data.buffer);
      for (let m = 0; m < w.length; m++) w[m] = q[clamp((y1 - Y[m]) / (y1 - y0) * px | 0, 0, px - 1) * px + clamp((X[m] - x0) / (x1 - x0) * px | 0, 0, px - 1)];
      h.putImageData(out, 0, 0);
    } else {
      const u = `${GIBS(3857)}&LAYERS=${sat.layer}&TIME=${p.day}&BBOX=${a.x},${b.y},${b.x},${a.y}`;
      const [img, mask] = await Promise.all([pic(`${u}&FORMAT=image/jpeg&WIDTH=${px}&HEIGHT=${px}`), pic(`${u}&FORMAT=image/png&TRANSPARENT=true&WIDTH=64&HEIGHT=64`)]);
      h.drawImage(img, 0, 0, px, px);
      if (sat.b) cut(h, px, mask); else whole = soften(h, px, mask, sat.black);
      const lut = p.lut || (sat.b ? sat.lut || (sat.lut = tone(sat.a, sat.b, sat.g)) : null); if (lut) colours(h, px, lut);
    }
    g.drawImage(c, 0, 0); return whole;
  }
  /* Sentinel-2 comes ready cut into map tiles; black means no data */
  async function pcTile(g, p, c, px, extra) { const [t, h] = sheetOf(px), img = await pic(`${PC}/data/v1/mosaic/${p.search}/tiles/WebMercatorQuad/${c.z}/${c.x}/${c.y}@2x?collection=sentinel-2-l2a&${extra}`); h.drawImage(img, 0, 0, px, px); return [t, h]; }
  const SCL = o => 'assets=SCL&asset_bidx=SCL%7C1&nodata=0&resampling=nearest&format=png&colormap=' + encodeURIComponent(JSON.stringify(o));
  const Sheet = L.GridLayer.extend({
    options: { tileSize: 512, updateWhenZooming: false, updateWhenIdle: true, keepBuffer: 1 },
    createTile(c, done) {
      const { pass: p, look } = this.options, s = this.getTileSize(), P = L.CRS.EPSG3857, wide = devicePixelRatio > 1.2 ? 1.5 : 1;
      const a = P.project(map.unproject(c.scaleBy(s), c.z)), b = P.project(map.unproject(c.add([1, 1]).scaleBy(s).add(look ? [0, 0] : [2, 2]), c.z));
      const px = look ? 512 : Math.round(514 * Math.max(wide, o.fine || 1)), [cv, g] = sheetOf(px);       // images from NASA: two pixels more than a tile, so that neighbours overlap and leave no seam
      const q = { x: c.x, y: c.y, z: c.z - 1 };                                    // a tile of 512 pixels is the normal web tile one level up, in double size
      const job = look === 'sharp' ? pcTile(g, p, q, px, 'assets=visual&nodata=0&format=jpg').then(([t, h]) => { const d = h.getImageData(0, 0, px, px), v = d.data; for (let i = 0; i < v.length; i += 4) if (v[i] + v[i + 1] + v[i + 2] < 8) v[i + 3] = 0; h.putImageData(d, 0, 0); g.drawImage(t, 0, 0); })
        : look === 'snow' ? Promise.all([pcTile(g, p, q, px, SCL({ 11: [95, 214, 255, 235] })), pcTile(g, p, q, px, SCL({ 8: [141, 151, 158, 205], 9: [141, 151, 158, 225], 10: [141, 151, 158, 120] })), land]).then(([[sn, h], [cl]]) => {
          if (rings) { h.globalCompositeOperation = 'destination-in'; h.beginPath(); for (const r of rings) r.forEach(([la, lo], i) => { const [x, y] = merc(la, lo), X = (x - a.x) / (b.x - a.x) * px, Y = (a.y - y) / (a.y - b.y) * px; i ? h.lineTo(X, Y) : h.moveTo(X, Y); }); h.fill('evenodd'); }
          g.drawImage(sn, 0, 0); g.drawImage(cl, 0, 0); })
        : p.sat && p.parts ? (async () => {            // the older image is asked for only where the newer one ends
          const [t, h] = sheetOf(px), [u, k] = sheetOf(px); if (!await gibsTile(h, p, a, b, px).catch(() => false)) await gibsTile(k, p.parts[0], a, b, px).catch(() => {});
          g.drawImage(u, 0, 0); g.drawImage(t, 0, 0); })()
        : Promise.all((p.parts || [p]).map(q => { const [t, h] = sheetOf(px); return gibsTile(h, q, a, b, px).then(() => t, () => null); })).then(l => l.forEach(t => t && g.drawImage(t, 0, 0)));
      job.then(() => done(null, cv), () => done(null, cv));
      return cv;
    },
  });
  /* the night camera is bright under the moon and dark without it: each image gets the contrast it needs */
  async function stretch(p) {
    const sat = SAT[p.sat]; if (!sat || !sat.auto || p.lut) return;
    const b = map.getBounds(), [x0, y0] = merc(b.getSouth(), b.getWest()), [x1, y1] = merc(b.getNorth(), b.getEast()), w = 160, h = 90, u = `${GIBS(3857)}&LAYERS=${sat.layer}&TIME=${p.day}&BBOX=${x0},${y0},${x1},${y1}&WIDTH=${w}&HEIGHT=${h}`;
    try {
      const m = await pic(`${u}&FORMAT=image/png&TRANSPARENT=true`), [, g] = sheetOf(w, h); g.drawImage(m, 0, 0); const q = g.getImageData(0, 0, w, h).data, v = [];
      for (let i = 0; i < q.length; i += 4) if (q[i + 3] > 200) v.push((q[i] * 77 + q[i + 1] * 150 + q[i + 2] * 29) >> 8);
      v.sort((a, b) => a - b); if (v.length > 400) { const l = v[v.length * .01 | 0], t = v[v.length * .985 | 0]; p.lut = tone(Math.max(0, l - 6), Math.max(l + 40, t + 3), sat.auto); }
    } catch {}
    p.lut = p.lut || tone(0, 255, sat.auto);
  }

  const G = {}; let cur = null, under = null, group = null, idx = 0;
  for (const k of o.order) G[k] = { key: KEYS[k] };
  const box = () => { const b = map.getBounds(); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(2)).join(','); };
  const source = p => p.sat === 's2' ? [`https://browser.dataspace.copernicus.eu/?zoom=${Math.round(map.getZoom())}&lat=${o.lat}&lng=${o.lon}&datasetId=S2_L2A_CDAS&fromTime=${p.day}T00:00:00.000Z&toTime=${p.day}T23:59:59.999Z&layerId=1_TRUE_COLOR`, 'Copernicus Browser']
    : [`https://worldview.earthdata.nasa.gov/?v=${box()}&l=${(p.sat ? [p.sat] : [...new Set(p.parts.map(q => q.sat))]).map(k => SAT[k].layer).join(',')},Coastlines_15m&t=${p.time || p.day}`, 'NASA Worldview'];
  function caption(p) {
    const n = nb(p.name || SAT[p.sat].name);
    if (p.daily) return `${dow(p.t).slice(0, 3)} ${dm(p.t)}${p.last && p.last - p.first < 1500 ? `, ${hm(p.last)}` : ''}<span>${n}${p.last && p.last - p.first >= 1500 ? `, ${hm(p.first)} to ${hm(p.last)}` : ''}${p.rest ? `, the rest from ${dayNo(p.rest) === dayNo(p.t) ? hm(p.rest) : dow(p.rest)}` : ''}</span>`;
    const e = p.all && p.all.length > 1 ? p.all[0] : null;
    return `${dow(p.t).slice(0, 3)} ${dm(p.t)}, ${hm(p.t)}<span>${n}${e ? `, also ${dayNo(e) === dayNo(p.t) ? '' : dow(e).slice(0, 3) + ' '}${hm(e)}` : ''}${p.cloud != null ? `, ${num(p.cloud)} % cloud` : ''}</span>`;
  }
  async function show() {
    const g = G[group], l = g.list || [], p = l[idx], mine = group + idx;
    $('#pass-old').disabled = !l.length || idx >= l.length - 1; $('#pass-new').disabled = idx <= 0;
    if (!p) { $('#pass-text').innerHTML = g.list ? 'No recent image' : 'Looking for images<span>one moment</span>'; return; }
    $('#pass-text').innerHTML = caption(p);
    const [url, name] = source(p); $('#layer-key').innerHTML = g.key + `<p><a href="${url}" target="_blank" rel="noopener">View at source: ${name}</a></p>`;
    neat();                                            // the legend changes the height of the panel
    if (p.need && !p.search) { try { p.search = await p.need(); } catch { $('#pass-text').innerHTML = caption(p) + '<span>does not load right now</span>'; return; } }
    await Promise.all((p.parts || [p]).map(stretch)); if (mine !== group + idx) return;
    const look = group === 'sharp' || group === 'snow' ? group : null, next = new Sheet({ pass: p, look, bounds: o.bounds }), old = cur; cur = next;
    if (look && !under) under = L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg', { pane: 'ground', bounds: o.bounds, maxNativeZoom: 13 });
    if (under) look ? under.addTo(map) : under.remove();
    next.addTo(map);
    if (old) { let gone = false; const rm = () => { if (!gone) { gone = true; map.removeLayer(old); } }; next.once('load', rm); setTimeout(rm, 9000); }
  }
  async function find(k) { const g = G[k]; if (!g.list) { g.wait = g.wait || o.find[k]().catch(() => null); const l = await g.wait; g.wait = null; g.list = l || []; g.failed = !l; } return g.list; }
  async function choose(k) {
    const was = group; group = k; idx = 0;
    if (o.zoomFor) o.zoomFor(map, k, was);
    if (!G[k].list) show();
    const l = await find(k); if (l[0]) { const lab = $(`#when-${k}`); if (lab) lab.textContent = dms(l[0].t); }
    if (group === k) await show();
    return l;
  }
  const offer = (k, on = true) => { const i = $(`input[name="layer"][value="${k}"]`); if (i) i.closest('label').hidden = !on; };
  $('#pass-old').onclick = () => { idx++; show(); }; $('#pass-new').onclick = () => { idx--; show(); };
  $$('input[name="layer"]').forEach(i => i.addEventListener('change', () => choose(i.value)));
  $('#t-names').onchange = e => e.target.checked ? names.addTo(map) : names.remove();
  $('#t-coast').onchange = e => e.target.checked ? coast.addTo(map) : coast.remove();
  $('#zin').onclick = () => map.zoomIn(1); $('#zout').onclick = () => map.zoomOut(1);
  $('#zfull').onclick = () => { const f = $('.sheet').classList.toggle('full'); document.body.style.overflow = f ? 'hidden' : ''; if (touch) f ? map.dragging.enable() : map.dragging.disable(); setTimeout(() => { map.invalidateSize(); neat(); }, 60); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && $('.sheet').classList.contains('full')) $('#zfull').click(); });

  /* the edge of the sheet: black and white steps of longitude and latitude, and a kilometre bar */
  const frame = $('.neat');
  function neat() {
    const el = $('.mapframe'), W = el.clientWidth, H = el.clientHeight, E = 10, b = map.getBounds(), sz = map.getSize(), mid = map.getCenter();
    const steps = [1 / 60, 2 / 60, 5 / 60, 10 / 60, 20 / 60, .5, 1, 2, 5], pick = (a, px) => steps.find(s => s / a * px >= 46) || 10;
    const deg = (v, p, n) => { const a = Math.abs(v), d = Math.floor(a + 1e-6), m = Math.round((a - d) * 60); return `${d}°${m ? pad(m) + '′' : ''}${v < 0 ? n : p}`; };
    let s = '', lab = '';
    const at0 = el.getBoundingClientRect(), hid = $$('.panel, .tools, .kmbar, .pass').map(q => q.getBoundingClientRect()).filter(q => q.width).map(q => [q.left - at0.left - 6, q.top - at0.top - 6, q.right - at0.left + 6, q.bottom - at0.top + 6]);
    const free = (x0, y0, x1, y1) => !hid.some(q => x1 > q[0] && x0 < q[2] && y1 > q[1] && y0 < q[3]);
    if (o.tick) o.tick({ map, free, E, W, H });
    const sx = pick(b.getEast() - b.getWest(), sz.x), sy = pick(b.getNorth() - b.getSouth(), sz.y), ry = Math.max(1, Math.round(120 / (sy / (b.getNorth() - b.getSouth()) * sz.y))), rx = Math.max(1, Math.ceil(150 / (sx / (b.getEast() - b.getWest()) * sz.x)));
    for (let k = Math.floor(b.getWest() / sx); k * sx < b.getEast(); k++) {
      const x0 = clamp(E + map.latLngToContainerPoint([mid.lat, k * sx]).x, E, W - E), x1 = clamp(E + map.latLngToContainerPoint([mid.lat, (k + 1) * sx]).x, E, W - E), f = k & 1 ? '#0f1417' : '#fff';
      s += `<rect x="${r1(x0)}" y="0" width="${r1(x1 - x0)}" height="${E}" fill="${f}"/><rect x="${r1(x0)}" y="${H - E}" width="${r1(x1 - x0)}" height="${E}" fill="${f}"/>`;
      if (k % rx === 0 && x0 > 44 && x0 < W - 44 && free(x0 - 28, E, x0 + 28, E + 24)) lab += `<line x1="${r1(x0)}" x2="${r1(x0)}" y1="${E}" y2="${E + 6}" stroke="#fff" stroke-width="1.5"/>` + text(r1(x0), E + 20, deg(k * sx, 'E', 'W'), '', 'middle');
    }
    for (let k = Math.floor(b.getSouth() / sy); k * sy < b.getNorth(); k++) {
      const y0 = clamp(E + map.latLngToContainerPoint([k * sy, mid.lng]).y, E, H - E), y1 = clamp(E + map.latLngToContainerPoint([(k + 1) * sy, mid.lng]).y, E, H - E), f = k & 1 ? '#0f1417' : '#fff';
      s += `<rect x="0" y="${r1(y1)}" width="${E}" height="${r1(y0 - y1)}" fill="${f}"/><rect x="${W - E}" y="${r1(y1)}" width="${E}" height="${r1(y0 - y1)}" fill="${f}"/>`;
      if (k % ry === 0 && y0 > 40 && y0 < H - 40 && free(W - E - 66, y0 - 10, W - E, y0 + 10)) lab += `<line x1="${W - E}" x2="${W - E - 6}" y1="${r1(y0)}" y2="${r1(y0)}" stroke="#fff" stroke-width="1.5"/>` + text(W - E - 10, r1(y0) + 4.5, deg(k * sy, 'N', 'S'), '', 'end');
    }
    s += `<rect x="0" y="0" width="${E}" height="${E}" fill="#0f1417"/><rect x="${W - E}" y="0" width="${E}" height="${E}" fill="#0f1417"/><rect x="0" y="${H - E}" width="${E}" height="${E}" fill="#0f1417"/><rect x="${W - E}" y="${H - E}" width="${E}" height="${E}" fill="#0f1417"/>`;
    s += `<rect x="${E}" y="${E}" width="${W - 2 * E}" height="${H - 2 * E}" fill="none" stroke="#0f1417" stroke-width="1.2"/>`;
    frame.setAttribute('viewBox', `0 0 ${W} ${H}`); frame.innerHTML = s + lab;
    const m = 156543.034 * Math.cos(mid.lat * RAD) / 2 ** map.getZoom(), km = [1, 2, 4, 8, 10, 20, 40, 80, 100, 200, 400].filter(k => k * 1000 / m <= (W < 600 ? 130 : 190)).pop() || 1, w = km * 1000 / m;
    $('#km').innerHTML = `<div style="width:${r1(w)}px"><span>0</span><span>${num(km / 2, km < 2 ? 1 : 0)}</span><span>${km} km</span></div><i style="width:${r1(w)}px;background:repeating-linear-gradient(90deg,#0f1417 0 ${r1(w / 4)}px,#fff ${r1(w / 4)}px ${r1(w / 2)}px)"></i>`;
  }
  map.on('move zoomend resize', neat); new ResizeObserver(() => { map.invalidateSize(); neat(); }).observe($('.mapframe')); neat();
  return { map, choose, find, offer, neat, now: () => (G[group].list || [])[idx] };
}

/* ------------------------------------------------------------------ which images exist */
/* share of a square around a point that an image really covers, 0 to 1 */
const covered = (p, lat, lon, half = 9000) => coverage(p, lat, lon, half, half).then(c => c[0]);
/* the same for a small square and for a wide one around it, from one look */
async function coverage(p, lat, lon, half, wide) {
  const sat = SAT[p.sat], n = wide > half ? 48 : 16, e = sat.polar ? 3413 : 3857, k = sat.polar ? wide : wide / Math.cos(lat * RAD), [x, y] = sat.polar ? polar(lat, lon) : merc(lat, lon), r = Math.max(1, n / 2 * half / wide);
  try {
    const m = await pic(`${GIBS(e)}&LAYERS=${sat.layer}&TIME=${p.time || p.day}&BBOX=${x - k},${y - k},${x + k},${y + k}&FORMAT=image/png&TRANSPARENT=true&WIDTH=${n}&HEIGHT=${n}`), [, g] = sheetOf(n); g.drawImage(m, 0, 0);
    const q = g.getImageData(0, 0, n, n).data; let near = 0, of = 0, all = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const on = filled(q, (j * n + i) * 4, sat.black); all += on; if (Math.abs(i + .5 - n / 2) < r && Math.abs(j + .5 - n / 2) < r) { of++; near += on; } }
    return [near / of, all / n / n];
  } catch { return [0, 0]; }
}
const cmr = (sn, lat, lon, box) => getJSON(`https://cmr.earthdata.nasa.gov/search/granules.json?short_name=${sn}&${box ? `bounding_box=${box}&page_size=200` : `point=${lon},${lat}&page_size=60`}&sort_key=-start_date`).then(j => j.feed.entry);
/* a point on the globe as a vector, and the four corners that the catalogue gives for a piece of a pass (six minutes of flight) */
const unit = (lat, lon) => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const corners = e => { const z = e.polygons[0][0].split(' ').map(Number); return [0, 2, 4, 6].map(i => unit(z[i], z[i + 1])); };
const covers = (e, lat, lon) => {
  const v = corners(e), p = unit(lat, lon);
  const side = v.map((a, i) => { const b = v[(i + 1) % 4]; return (a[1] * b[2] - a[2] * b[1]) * p[0] + (a[2] * b[0] - a[0] * b[2]) * p[1] + (a[0] * b[1] - a[1] * b[0]) * p[2] > 0; });
  return side.every(s => s === side[0]) && v.reduce((s, a) => s + a[0] * p[0] + a[1] * p[1] + a[2] * p[2], 0) > 0;
};
/* When a satellite passed a place, in which direction, and how far from overhead (off, as a sine: the strip ends at .238).
   Its orbit stands still against the sun: node is the local time, in hours, at which it crosses the equator going north. The middle of
   the piece says where it was at that moment, and a full circle takes it 6086 seconds. Against the published orbits this is right to 15 seconds */
const flight = (e, node, lat, lon) => {
  const i = 98.74 * RAD, full = 2 * Math.PI, mid = Date.parse(e.time_start) / 1000 + 180, p = unit(lat, lon), m = corners(e).reduce((s, v) => s.map((x, k) => x + v[k]));
  const on = (v, t) => { const a = (node * 15 - t / 240) * RAD, y = v[1] * Math.cos(a) - v[0] * Math.sin(a); return [v[0] * Math.cos(a) + v[1] * Math.sin(a), y * Math.cos(i) + v[2] * Math.sin(i), v[2] * Math.cos(i) - y * Math.sin(i)]; };
  const angle = v => Math.atan2(v[1], v[0]); let t = mid;
  for (let k = 0; k < 2; k++) { const d = (angle(on(p, t)) - angle(on(m, mid))) / full; t = mid + (d - Math.round(d)) * 6086; }
  const q = on(p, t); return { t, south: q[0] < 0, off: Math.abs(q[2]) };
};
const noon = day => Date.parse(day + 'T12:00:00Z') / 1000;
const passes = {
  /* the two radars over one point, from NASA's catalogue, checked against the map service */
  radar: (lat, lon) => async () => {
    const ask = async sat => { const by = {}; for (const e of await cmr(SAT[sat].cmr, lat, lon)) { const t = Date.parse(e.time_start) / 1000, d = utcDay(t); (by[d] = by[d] || []).push(t); } return Object.entries(by).map(([day, t]) => ({ sat, day, t: Math.max(...t), all: t.sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 2400) })); };
    const r = await Promise.allSettled([ask('s1'), ask('ni')]); if (r.every(x => x.status !== 'fulfilled')) throw new Error('catalogue');
    const l = r.flatMap(x => x.value || []).filter(p => p.t > NOW() - 45 * 86400).sort((a, b) => b.t - a.t).slice(0, 14);
    const ok = await Promise.all(l.map(p => covered(p, lat, lon))); return l.filter((_, i) => ok[i] > .58);
  },
  /* One image a day, put together by NASA from all passes of that day. In the night image each point shows the southbound pass
     that came closest overhead, in the colour image the last northbound one with the sun at least 8 degrees high. (Found in December 2026
     by laying the seams of the images over the computed orbits.) Of two satellites the one with the later pass is shown, and where its
     strip ends, the image before fills the rest. NASA's catalogue lists a pass up to half an hour after its image is there: until then
     there is no time. */
  daily: (sats, lat, lon, half = 9000, wide = 210000, least = .58, spots = null, days = 8) => async () => {
    const day = k => utcDay(NOW() - k * 86400), dark = !!SAT[sats[0]].auto;
    const at = spots || [{ lat, lon }], box = spots && [Math.min(...at.map(s => s.lon)), Math.min(...at.map(s => s.lat)), Math.max(...at.map(s => s.lon)), Math.max(...at.map(s => s.lat))];
    const times = (l, node) => at.map(s => { const c = l.filter(e => covers(e, s.lat, s.lon)).map(e => flight(e, node, s.lat, s.lon)).filter(q => q.south === dark && (dark || sun(q.t, s.lat, s.lon) > 8)); return (dark ? c.sort((a, b) => a.off - b.off) : c)[0]; }).filter(Boolean).map(q => q.t).sort((a, b) => a - b);
    const [seen, ok] = await Promise.all([Promise.all(sats.map(s => cmr(SAT[s].cmr, lat, lon, box).catch(() => []))), Promise.all(sats.map(sat => Promise.all([0, 1, 2].map(k => coverage({ sat, day: day(k) }, lat, lon, half, wide)))))]);
    const l = [];
    for (let k = 0; k < days; k++) {
      const c = sats.map((sat, j) => { const h = times(seen[j].filter(e => e.time_start.slice(0, 10) === day(k)), SAT[sat].node), last = h.length ? h[h.length - 1] : 0; return { sat, day: day(k), t: last || noon(day(k)), last, first: h[0], daily: true, near: k < 3 ? ok[j][k][0] : Math.max(...ok[j].map(c => c[0])), whole: k > 2 || ok[j][k][1] > .99 }; });
      const p = c.filter(p => p.near > least).sort((a, b) => b.last - a.last)[0]; if (p) l.push(p);
    }
    l.forEach((p, i) => { const q = l[i + 1]; if (!p.whole && q) { p.parts = [q, p]; p.rest = q.t; } });
    return l;
  },
  /* the radars see the region in strips: three days together make a map */
  strips: (days = 6) => async () => Array.from({ length: days }, (_, k) => { const t = NOW() - k * 86400; return { t: noon(utcDay(t)), day: utcDay(t), daily: true, name: 'Sentinel-1 and NISAR, three days together', parts: [2, 1, 0].flatMap(q => ['ni', 's1'].map(sat => ({ sat, day: utcDay(t - q * 86400) }))) }; }),
  /* single overpasses in colour, the newest first, each with its own time */
  colour: (lat, lon) => async () => {
    const l = (await cmr(SAT.pass.cmr, lat, lon)).filter(e => e.day_night_flag !== 'NIGHT').map(e => ({ sat: 'pass', time: e.time_start.slice(0, 19) + 'Z', day: e.time_start.slice(0, 10), t: flight(e, SAT.pass.node, lat, lon).t })).filter(p => sun(p.t, lat, lon) > 2).slice(0, 14);
    const ok = await Promise.all(l.map(p => covered(p, lat, lon, 60000))); return l.filter((_, i) => ok[i] > .7);
  },
  /* Sentinel-2 days of the last weeks */
  sharp: (lat, lon, days = 45) => async () => {
    const from = utcDay(NOW() - days * 86400), j = await getJSON(`${PC}/stac/v1/search`, 30000, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ collections: ['sentinel-2-l2a'], intersects: { type: 'Point', coordinates: [lon, lat] }, datetime: from + '/..', limit: 100, sortby: [{ field: 'datetime', direction: 'desc' }], fields: { include: ['id', 'properties.datetime', 'properties.eo:cloud_cover'], exclude: ['assets', 'links', 'geometry', 'bbox'] } }) });
    const by = new Map(); for (const f of j.features) { const t = Date.parse(f.properties.datetime) / 1000, day = utcDay(t), c = f.properties['eo:cloud_cover'], q = by.get(day); if (!q) by.set(day, { sat: 's2', day, t, cloud: c }); else q.cloud = Math.min(q.cloud, c); }
    const half = 3.2, kx = half / Math.cos(lat * RAD) * 1.1;
    return [...by.values()].filter(p => !(p.cloud > 94)).slice(0, 16).map(p => ({ ...p, need: () => getJSON(`${PC}/data/v1/mosaic/register`, 30000, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ 'filter-lang': 'cql2-json', filter: { op: 'and', args: [{ op: '=', args: [{ property: 'collection' }, 'sentinel-2-l2a'] }, { op: 'anyinteracts', args: [{ property: 'datetime' }, { interval: [p.day + 'T00:00:00Z', p.day + 'T23:59:59Z'] }] }, { op: 's_intersects', args: [{ property: 'geometry' }, { type: 'Polygon', coordinates: [[[lon - kx, lat - half], [lon + kx, lat - half], [lon + kx, lat + half], [lon - kx, lat + half], [lon - kx, lat - half]]] }] }] } }) }).then(r => r.searchid) }));
  },
};

/* ------------------------------------------------------------------ the page as an app */
/* Chrome, Edge and Samsung can add it with one tap. All others need two or three steps by hand, and those differ from device to device */
function install() {
  const b = $('#install'); if (!b) return; const key = 'alfred-app-' + (S.id || 'all'), have = () => { try { return localStorage.getItem(key); } catch { return null; } }, keep = v => { try { v ? localStorage.setItem(key, v) : localStorage.removeItem(key); } catch {} };      // each page can be an app of its own
  if (navigator.standalone || matchMedia('(display-mode: standalone)').matches || have()) b.hidden = true;
  let ask = null, box = null;
  const now = async () => { const a = ask; ask = null; try { await a.prompt(); if ((await a.userChoice).outcome === 'accepted') { b.hidden = true; if (box) box.close(); } } catch { steps(); } };
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; keep(null); b.hidden = false; if (box && box.open) { $('.go', box).hidden = false; $('ol', box).hidden = true; } });
  addEventListener('appinstalled', () => { keep('1'); b.hidden = true; if (box) box.close(); });
  b.onclick = () => ask ? now() : steps();
  function steps() {
    if (!box) {
      const sign = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`, share = sign('M8 9H5v13h14V9h-3M12 15V2M8 6l4-4 4 4'), plus = sign('M4 4h16v16H4zM12 8v8M8 12h8'), dots = sign('M12 4.5v.01M12 12v.01M12 19.5v.01').replace('<svg', '<svg class="dots"'), across = sign('M4.5 12v.01M12 12v.01M19.5 12v.01').replace('<svg', '<svg class="dots"'), screen = sign('M13 4H3v13h18v-4M8 21h8M18 2v8M15 7l3 3 3-3');
      const u = navigator.userAgent, pad = /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1), ios = pad || /iPhone|iPod/.test(u), other = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(u), android = /Android/.test(u), fire = /Firefox/.test(u), safari = /Safari/.test(u) && !/Chrome|Chromium|Edg/.test(u), edge = /Edg\//.test(u);
      const todo = /FBAN|FBAV|Instagram|LinkedInApp|Line\//.test(u) ? ['This page is open inside another app. Open it in your normal browser first.', 'Then press this button again.']
        : ios ? [other ? `Tap the share button ${share} next to the address.` : `Tap the share button ${share} at the ${pad ? 'top' : 'bottom'} of Safari. If you do not see it, tap the three dots ${across} first.`, `Choose <b>Add to Home Screen</b> ${plus}. You may have to scroll down a little.`, 'Tap <b>Add</b>.']
        : android ? [`Open the menu of your browser ${dots}.`, 'Choose <b>Add to home screen</b> or <b>Install app</b>.']
        : safari ? ['Open the menu <b>File</b> at the top of the screen.', 'Choose <b>Add to Dock</b>.']
        : fire ? ['Firefox can add web pages as apps only on some computers. Open this page in Chrome, Edge or Safari and press the same button there.', `Or keep it as a bookmark: ${/Mac/.test(u) ? 'Cmd' : 'Ctrl'} and D.`]
        : [`Click the install sign ${screen} at the right end of the address bar.`, edge ? `If it is not there: open the menu ${across}, then <b>More tools</b>, <b>Apps</b>, <b>Install this site as an app</b>.` : `If it is not there: open the menu ${dots}, then <b>Cast, save and share</b>, <b>Install page as app</b>.`];
      const at = S.name || 'the map with all places';
      document.body.insertAdjacentHTML('beforeend', `<dialog id="how"><h2>${ios || android ? 'Add to home screen' : 'Add the app'}</h2><button type="button" class="go" hidden>Add it now</button><ol>${todo.map(s => `<li>${s}</li>`).join('')}</ol>${fire && !android ? '' : `<p>The new icon opens ${esc(at)} like an app, also without a connection.${S.name ? ' Added from the page with all places, it opens the map.' : ' Added from the page of a place, it opens that place.'}</p>`}<form method="dialog"><button>Close</button></form></dialog>`);
      box = $('#how'); $('.go', box).onclick = now; box.onclick = e => { if (e.target === box) box.close(); };
    }
    if (!box.open) box.showModal();
  }
}

/* ------------------------------------------------------------------ every page */
/* the section in view is marked in the top bar, and a click beside the menu closes it */
function chrome() {
  if (matchMedia('(max-width: 860px)').matches) { const d = $('#source-list'); if (d) d.open = false; }
  const links = $$('.jump a'), io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) links.forEach(a => a.classList.toggle('on', a.hash === '#' + e.target.id)); }, { rootMargin: '-30% 0px -60% 0px' });
  links.forEach(a => { const e = $(a.hash); if (e) io.observe(e); });
  document.addEventListener('click', e => { const d = $('.places'); if (d.open && !d.contains(e.target)) d.open = false; });
  /* works as an app: the last copy of a page opens without a connection */
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const first = !navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').then(() => first && navigator.serviceWorker.ready).then(r => r && setTimeout(() => r.active && r.active.postMessage([location.href.split('#')[0],
      ...performance.getEntriesByType('resource').map(q => q.name).filter(n => n.startsWith(location.origin + '/') || n.startsWith('https://unpkg.com/'))]), 3000)).catch(() => {});
  }
  install();
}
/* a copy of the last answers in this browser, for when a service is down */
const copy = { get: k => { try { return JSON.parse(localStorage.getItem('alfred-' + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('alfred-' + k, JSON.stringify(v)); } catch {} } };

return { S, $, $$, pad, num, plus, big, lo, hi, clamp, esc, cap, nb, r1, text, getJSON, clock, NOW, DAYS, MONTHS, D, hm, dow, dm, dms, stamp, dayNo, midnight, utcDay, sec, partOfDay,
  from8, short16, arrow, temps, sky, windWord, RAD, sun, light, nextDay, lines, bulletin, warningsCanada, warningsAlaska, inside, stationsCanada, stationAlaska, nearest, SAT, satMap, passes, chrome, copy };
})();
