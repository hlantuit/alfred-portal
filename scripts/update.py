"""The portal's own update job. It fetches the few things a browser cannot ask for itself and writes small files:

    docs/data/webcams.json      addresses of the webcam pictures of the last 30 hours   every run
    docs/<place>/sea.json       sea level of two models                                 when there is a new run
    docs/<place>/rivers.json    river level of the last twelve months and earlier years once a day
    docs/<place>/climate.json   this winter and summer against all others since 1991    once a day
    docs/data/region.json       sea level and season of all places, for the front page
    docs/data/forecast.json     a spare copy of the forecast, for when the service is down   twice a day
    docs/data/status.json       when each part last worked, read by scripts/check.py

    py scripts/update.py                what is due
    py scripts/update.py webcams sea    these parts, due or not

No pictures are stored. A part that fails keeps its old file and does not stop the others.
"""
import io
import json
import math
import re
import sys
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import numpy as np
import requests

from build_pages import DOCS, PLACES, ROOT, front_url

DATA = DOCS / "data"
NOW = int(time.time())
HOUR, DAY = 3600, 86400
net = requests.Session()
net.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=16))
MONTHS = "January February March April May June July August September October November December".split()


def get(url, tries=4, wait=60, **k):
    """A request that is repeated when the other side is busy."""
    for i in range(tries):
        try:
            r = net.get(url, timeout=wait, **k)
            if r.status_code == 429 or r.status_code >= 500:
                raise requests.HTTPError(f"{r.status_code} {url[:90]}")
            r.raise_for_status()
            return r
        except requests.RequestException:
            if i == tries - 1:
                raise
            time.sleep(3 * 3 ** i)


def read(path, default=None):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8", newline="\n")


def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def stamp(s):
    return int(datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())


def cm(v):
    return None if v is None or not math.isfinite(v) else round(v * 100)


# ---------------------------------------------------------------- webcams
def webcams():
    """The service lists only the last hour, so the list of the day is put together here. The pictures stay where they are."""
    old = (read(DATA / "webcams.json") or {}).get("cams", {})
    cams = [c["id"] for p in PLACES.values() if "webcams" in p for c in p["webcams"]["cameras"]]
    head = {"Origin": "https://weathercams.faa.gov", "Referer": "https://weathercams.faa.gov/"}

    def one(cam):
        j = get(f"https://weathercams.faa.gov/api/cameras/{cam}/images", tries=3, wait=30, headers=head).json()
        found = [re.search(r"/(\d\d)/\d+-(\d{13})\.jpg$", x["imageUri"]) for x in j.get("payload") or []]
        return [f"{m[1]}/{m[2]}" for m in found if m]

    out, failed = {}, 0
    with ThreadPoolExecutor(5) as pool:
        jobs = {c: pool.submit(one, c) for c in cams}
    for c, job in jobs.items():
        try:
            new = job.result()
        except Exception as e:
            new, failed = [], failed + 1
            print("  camera", c, type(e).__name__)
        when = lambda s: int(s.split("/")[1]) / 1000
        l = sorted({*old.get(str(c), []), *new}, key=when)
        l = [s for s in l if NOW - when(s) < 30 * HOUR]
        keep = []
        for s in l:                                    # about one picture an hour, and always the newest
            if s == l[-1] or not keep or when(s) - when(keep[-1]) > 50 * 60:
                keep.append(s)
        out[str(c)] = keep[::-1]
    if failed == len(cams):
        raise RuntimeError("no camera answers")
    write(DATA / "webcams.json", {"t": NOW, "cams": out})
    return f"{sum(map(len, out.values()))} pictures of {sum(1 for v in out.values() if v)} of {len(cams)} cameras"


# ---------------------------------------------------------------- sea level
TOPAZ = "https://thredds.met.no/thredds/dodsC/cmems/topaz6/dataset-topaz6-arc-15min-3km-be.ncml"
GEOMET = "https://geo.weather.gc.ca/geomet"
SEA = [k for k, p in PLACES.items() if "sea" in p]


def topaz(known):
    """TOPAZ6, Arctic Ocean model with tide and storm surge: one cell per place, one value per hour, from two days back to ten days ahead."""
    n = int(re.search(r"time = (\d+)\]", get(TOPAZ + ".dds").text)[1])      # steps of 15 minutes since 2018
    if n == known:
        return n, None
    t0, a, b = 1514764800, 0, n - 1
    a = max(0, (NOW - 2 * DAY - t0) // 900 // 4 * 4)
    if a >= b:
        raise RuntimeError("TOPAZ6 is out of date")

    def part(k, i):
        s, last = PLACES[k]["sea"]["topaz"], min(b, i + 4 * 95)
        body = get(f"{TOPAZ}.ascii?zos[{i}:4:{last}][{s['y']}][{s['x']}]", wait=90).text.split("---\n")[-1]
        v = [float(m) for m in re.findall(r"^\[\d+\]\[\d+\], (\S+)$", body, re.M)]
        if len(v) != (last - i) // 4 + 1:
            raise RuntimeError(f"TOPAZ6 sent {len(v)} values")
        return [None if q < -1e10 else cm(q - s["mean"]) for q in v]

    with ThreadPoolExecutor(5) as pool:
        jobs = {k: [pool.submit(part, k, i) for i in range(a, b + 1, 4 * 96)] for k in SEA}
        return n, {k: {"t": t0 + a * 900, "step": HOUR, "v": [v for j in l for v in j.result()]} for k, l in jobs.items()}


def gdsps(known):
    """Storm surge model of Environment Canada, one small map of the region per hour, read at the nearest sea cell."""
    from PIL import Image
    cap = get(f"{GEOMET}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities&LAYERS=GDSPS_15km_SeaSfcHeight").text
    first, last, _ = re.search(r'<Dimension name="time"[^>]*>([^<]+)<', cap)[1].strip().split("/")
    if first == known:
        return first, None
    t0, n = stamp(first), (stamp(last) - stamp(first)) // HOUR + 1

    def grid(i):
        u = (f"{GEOMET}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=GDSPS_15km_SeaSfcHeight&SUBSETTINGCRS=EPSG:4326&OUTPUTCRS=EPSG:4326"
             f"&SUBSET=x(-160,-115)&SUBSET=y(67,73)&FORMAT=image/tiff&TIME={iso(t0 + i * HOUR)}")
        im = Image.open(io.BytesIO(get(u).content))
        sx, sy = im.tag_v2[33550][:2]
        return np.array(im), (im.tag_v2[33922][3], im.tag_v2[33922][4], sx, sy)

    with ThreadPoolExecutor(6) as pool:
        got = list(pool.map(grid, range(n)))
    a, (x0, y0, sx, sy) = np.stack([g[0] for g in got]), got[0][1]
    wet = (a != 0).all(axis=0) & (np.abs(a) < 20).all(axis=0)               # land is exactly zero
    lat, lon = y0 - (np.arange(a.shape[1]) + .5) * sy, x0 + (np.arange(a.shape[2]) + .5) * sx
    out = {}
    for k in SEA:
        p = PLACES[k]
        d = np.hypot((lat[:, None] - p["lat"]) * 111.2, (lon[None, :] - p["lon"]) * 111.2 * math.cos(math.radians(p["lat"])))
        j, i = np.unravel_index(np.where(wet, d, np.inf).argmin(), d.shape)
        if d[j, i] > 80:
            raise RuntimeError(f"no sea cell near {k}")
        out[k] = {"t": t0, "step": HOUR, "v": [cm(float(v)) for v in a[:, j, i]]}
    return first, out


def sea():
    old = {k: read(DOCS / k / "sea.json", {}) for k in SEA}
    runs = read(DATA / "status.json", {}).get("runs", {})
    said, good = [], 0
    for name, job in (("topaz", topaz), ("gdsps", gdsps)):
        try:
            complete = all(name in o for o in old.values())
            run, new = job(runs.get(name) if complete else None)
        except Exception as e:
            said.append(f"{name} failed ({type(e).__name__}: {str(e)[:80]})")
            continue
        good += 1
        if new:
            runs[name] = run
            for k in SEA:
                old[k][name] = new[k]
        said.append(f"{name} {'new run' if new else 'as before'}")
    if not good:
        raise RuntimeError("; ".join(said))
    for k in SEA:
        write(DOCS / k / "sea.json", {q: old[k][q] for q in ("topaz", "gdsps") if q in old[k]})
    STATUS["runs"] = runs
    return "; ".join(said)


# ---------------------------------------------------------------- rivers
def river_history(ids):
    """Highest, lowest and usual level on each day of the year, from the archive of the Water Survey of Canada. Made once per gauge."""
    path = ROOT / "data" / "rivers.json"
    done = read(path, {})
    for s in ids:
        if s in done:
            continue
        v = {}
        while True:
            f = get("https://api.weather.gc.ca/collections/hydrometric-daily-mean/items", params={
                "f": "json", "STATION_NUMBER": s, "limit": 10000, "offset": len(v), "skipGeometry": "true", "properties": "DATE,LEVEL", "sortby": "DATE"}).json()["features"]
            v.update({q["properties"]["DATE"][:10]: q["properties"].get("LEVEL") for q in f})
            if len(f) < 10000:
                break
        v = {date.fromisoformat(d): x for d, x in v.items() if x is not None}
        place = lambda d: date(2000, d.month, d.day).timetuple().tm_yday - 1
        by = [[] for _ in range(366)]
        for d, x in v.items():
            by[place(d)].append(x)
        off = {y: float(np.median([x - np.median(by[place(d)]) for d, x in v.items() if d.year == y])) for y in {d.year for d in v}}
        other = sorted(y for y, m in off.items() if abs(m) > 3)              # years counted from another zero, such as 1997 and 1998 at 10MC023
        if other:
            print("  ", s, "left out, other zero:", other)
            v = {d: x for d, x in v.items() if d.year not in other}
            by = [[] for _ in range(366)]
            for d, x in v.items():
                by[place(d)].append(x)
        days = []
        for i in range(366):
            week = [x for k in range(-3, 4) for x in by[(i + k) % 366]]     # the quartiles from the week around the date, so that they are not jagged
            days.append([cm(min(by[i])), *[cm(float(q)) for q in np.percentile(week, [25, 50, 75])], cm(max(by[i])), len(by[i])] if len(by[i]) >= 8 else None)
        years = sorted({d.year for d in v})
        done[s] = {"years": f"{years[0]} to {years[-1]}", "days": days}
    write(path, done)
    return done


def rivers():
    ids = sorted({r["id"] for p in PLACES.values() for r in p.get("rivers", [])})
    past, today = river_history(ids), date.today()
    start = today - timedelta(days=365)
    now, failed = {}, []
    for s in ids:
        try:
            r = get("https://wateroffice.ec.gc.ca/services/real_time_graph/json/inline", headers={"User-Agent": "Mozilla/5.0"}, params={
                "station": s, "start_date": str(start), "end_date": str(today), "param1": 46, "param2": 3})
            j, day = r.json(), {}
            for part in ("final", "provisional"):
                for row in (j.get("46") or {}).get(part) or []:
                    if row[1] is not None:
                        day.setdefault(row[0][:10], []).append(row[1])
            last = [cm(float(np.median(day[d]))) if (d := str(start + timedelta(days=i))) in day else None for i in range(366)]
            if sum(v is not None for v in last) < 5:
                raise RuntimeError("no readings")
            h = [past[s]["days"][date(2000, (d := start + timedelta(days=i)).month, d.day).timetuple().tm_yday - 1] for i in range(366)]
            now[s] = {"from": str(start), "years": past[s]["years"], "n": h[-1][5] if h[-1] else 0, "last": last,
                      **{q: [x[m] if x else None for x in h] for m, q in enumerate(("lo", "p25", "mid", "p75", "hi"))}}
        except Exception as e:
            failed.append(f"{s} {type(e).__name__}: {str(e)[:80]}")
    for k, p in PLACES.items():
        if "rivers" in p:
            old = (read(DOCS / k / "rivers.json") or {}).get("stations", {})
            write(DOCS / k / "rivers.json", {"stations": {r["id"]: now.get(r["id"]) or old[r["id"]] for r in p["rivers"] if r["id"] in now or r["id"] in old}})
    if len(failed) == len(ids):
        raise RuntimeError("; ".join(failed))
    return f"{len(now)} of {len(ids)} gauges" + (f", failed: {'; '.join(failed)}" if failed else "")


# ---------------------------------------------------------------- season
FIRST, SEASON = 1991, 273                              # 1 September to 31 May


def temperatures():
    """Daily mean temperature since 1991 from ERA5: old years from data/temperature.json, the rest from the archive service."""
    path = ROOT / "data" / "temperature.json"
    kept = read(path, {"from": f"{FIRST}-01-01", "places": {}})
    begin, end = date.fromisoformat(kept["from"]), date.today() - timedelta(days=1)

    def one(k):
        p, old = PLACES[k], kept["places"].get(k, [])
        d = get("https://archive-api.open-meteo.com/v1/archive", params={
            "latitude": p["lat"], "longitude": p["lon"], "timezone": p["tz"], "models": "era5_seamless", "start_date": str(begin + timedelta(days=len(old))), "end_date": str(end), "daily": "temperature_2m_mean"}).json()["daily"]
        v = [None if x is None else round(x * 10) for x in d["temperature_2m_mean"]]
        while v and v[-1] is None:
            v.pop()
        return k, old + v

    with ThreadPoolExecutor(3) as pool:
        got = dict(pool.map(one, PLACES))
    if any(len(got[k]) - len(kept["places"].get(k, [])) > 550 for k in got):  # once a year the finished months move into the file
        upto = (date(end.year - 1, 12, 31) - begin).days + 1
        write(path, {"from": kept["from"], "about": "Daily mean temperature in tenths of a degree, ERA5 via Open-Meteo", "places": {k: v[:upto] for k, v in got.items()}})
    return {k: {begin + timedelta(days=i): x / 10 for i, x in enumerate(v) if x is not None} for k, v in got.items()}


def ordinal(n):
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def winters(T):
    last = max(T)
    start = last.year if last >= date(last.year, 9, 1) else last.year - 1

    def frost(year):                                   # running sum from 1 September
        out, s = [], 0.0
        for k in range(SEASON):
            d = date(year, 9, 1) + timedelta(days=k)
            if d not in T:
                break
            s += max(0.0, -T[d])
            out.append(s)
        return out

    past = np.array([w for y in range(FIRST, start) if len(w := frost(y)) == SEASON])
    return last, start, past, frost(start)


def climate():
    season = {"frost": {}, "thaw": {}}
    five = lambda v: dict(zip(("lo", "p25", "mid", "p75", "hi"), (int(round(q)) for q in np.percentile(v, [0, 25, 50, 75, 100]))))
    for k, T in temperatures().items():
        last, start, past, now = winters(T)
        until = date(start, 9, 1) + timedelta(days=len(now) - 1)
        days = list(range(0, SEASON, 7)) + [SEASON - 1]
        q = np.percentile(past[:, days], [0, 25, 50, 75, 100], axis=0).round().astype(int)
        here = past[:, len(now) - 1]
        milder, mid, diff = int((here < now[-1]).sum()), float(np.median(here)), now[-1] - float(np.median(here))
        word = ("the season has only just begun" if mid < 60 else "close to the middle winter" if abs(diff) < 0.04 * mid
                else f"{abs(diff):,.0f} {'more' if diff > 0 else 'less'} than in the middle winter")
        say = f"{now[-1]:,.0f} degree-days of frost from 1 September to {until.day} {MONTHS[until.month - 1]}, {word}."
        if mid >= 60:
            say += (f" No winter since {FIRST} had so little frost by this date." if not milder else f" No winter since {FIRST} had so much frost by this date." if milder == len(here)
                    else f" By this date {milder} of the {len(here)} winters since {FIRST} were milder, {len(here) - milder} were colder.")

        years = list(range(FIRST, last.year + 1))
        thaw = [round(sum(max(0.0, v) for d, v in T.items() if d.year == y)) for y in years]
        done = last >= date(last.year, 10, 25)
        full = thaw if done else thaw[:-1]             # finished summers only
        rank, usual = sorted(full, reverse=True).index(full[-1]) + 1, float(np.mean(full[:-1]))
        off, n = full[-1] / usual - 1, len(full)
        place = "the warmest" if rank == 1 else f"the {ordinal(rank)} warmest" if rank <= n / 2 else f"the {ordinal(n - rank + 1)} coolest" if rank < n else "the coolest"
        tell = (f"{thaw[-1]:,} thawing degree-days so far in {last.year}. The mean of a whole summer since {FIRST} is {float(np.mean(full)):,.0f}." if not done
                else f"{full[-1]:,} thawing degree-days in {last.year}, close to the mean of {usual:,.0f} since {FIRST}." if abs(off) < 0.1
                else f"{full[-1]:,} thawing degree-days in {last.year}, {abs(off) * 100:.0f}\u00a0% {'more' if off > 0 else 'less'} than the mean since {FIRST}: {place} of {n} summers.")
        write(DOCS / k / "climate.json", {
            "to": str(last),
            "frost": {"label": f"{start}–{(start + 1) % 100:02d}", "days": days, **{m: q[i].tolist() for i, m in enumerate(("lo", "p25", "mid", "p75", "hi"))}, "now": [round(v) for v in now], "say": say},
            "thaw": {"years": years, "v": thaw, "done": done, "say": tell}})
        season["frost"][k] = {**five(here), "now": round(now[-1]), "n": len(here)}
        season["thaw"][k] = {**five(full[:-1]), "now": full[-1], "n": n - 1}
        season.update({"to": str(last), "until": str(until), "year": last.year if done else last.year - 1})
    region = read(DATA / "region.json", {})
    write(DATA / "region.json", {**region, "season": season})
    return f"{len(season['frost'])} places, to {season['to']}"


def region():
    """The sea level of all places in one file for the front page."""
    old = read(DATA / "region.json", {})
    write(DATA / "region.json", {"sea": {k: s["topaz"] for k in SEA if "topaz" in (s := read(DOCS / k / "sea.json", {}))}, "season": old.get("season")})
    return "written"


# ---------------------------------------------------------------- spare copy of the forecast
def forecast():
    names = ("temperature_2m relative_humidity_2m rain snowfall precipitation pressure_msl cloud_cover visibility wind_speed_10m wind_direction_10m wind_gusts_10m snow_depth").split()
    short = "temp rh rain snow prec pres cloud vis wind dir gust depth".split()
    got = get(front_url("gem_seamless,best_match", ",".join(names)), wait=90).json()
    if len(got) != len(PLACES):
        raise RuntimeError(f"{len(got)} places")
    out = {}
    for k, j in zip(PLACES, got):
        h = j["hourly"]
        n = max((i + 1 for i, v in enumerate(h["temperature_2m_gem_seamless"]) if v is not None), default=len(h["time"]))     # as on the page: stop where the main model ends
        tidy = lambda v, s: None if v is None else round(v, 2) if s in ("depth", "rain", "snow", "prec") else round(v)if s in ("vis", "dir", "cloud", "rh") else round(v, 1)
        out[k] = {"off": j["utc_offset_seconds"], "t0": h["time"][0]}
        for a, s in zip(names, short):
            x, y = h.get(a + "_gem_seamless") or [None] * n, h.get(a + "_best_match") or [None] * n
            out[k][s] = [tidy(q if q is not None else r, s) for q, r in zip(x[:n], y[:n])]
        out[k]["depth2"] = [tidy(q, "depth") for q in (h.get("snow_depth_best_match") or [])[:n]]
    write(DATA / "forecast.json", {"t": NOW, "places": out})
    return f"{len(out)} places"


# ---------------------------------------------------------------- run
PARTS = {"webcams": (webcams, 0), "sea": (sea, 5.5 * HOUR), "rivers": (rivers, 20 * HOUR), "climate": (climate, 20 * HOUR), "forecast": (forecast, 11.5 * HOUR)}
STATUS = read(DATA / "status.json", {"runs": {}, "parts": {}})


def main(which):
    done, bad = set(), 0
    for name, (job, every) in PARTS.items():
        s = STATUS["parts"].setdefault(name, {"ok": 0})
        if which and name not in which or not which and NOW - s["ok"] < every - 600:
            continue
        t = time.time()
        try:
            s["said"] = job()
            s["ok"] = NOW
            done.add(name)
            print(f"{name}: {s['said']} ({time.time() - t:.0f} s)")
        except Exception as e:
            bad += 1
            s["said"] = f"failed at {iso(NOW)}: {type(e).__name__}: {str(e)[:160]}"
            print(f"{name}: FAILED after {time.time() - t:.0f} s")
            traceback.print_exc()
    if done & {"sea", "climate"}:
        region()
    STATUS["t"] = NOW
    write(DATA / "status.json", STATUS)
    return bad


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    wrong = set(sys.argv[1:]) - set(PARTS)
    if wrong:
        sys.exit(f"unknown: {', '.join(wrong)}. There are: {', '.join(PARTS)}")
    main(sys.argv[1:])
