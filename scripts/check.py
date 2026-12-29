"""The weekly check: does every link and every data source of the portal still work?

    py scripts/check.py                          the live site
    py scripts/check.py http://localhost:8795/   a local copy (py -m http.server 8795 -d docs)

It opens the pages, follows all their links, and asks every service the way a visitor's browser does, also looking at
what comes back: is it recent, is it the right place, may a browser read it at all? The result goes to docs/data/check.json.
problems: something a visitor misses. notes: worth knowing, nothing to do. Ends with an error if there are problems.
.github/workflows/check.yml runs it every week and opens an issue if a problem stays.
"""
import base64
import hashlib
import html
import json
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from urllib.parse import urljoin, urlsplit

import requests

from build_pages import CONFIG, DOCS, PLACES, forecast_urls, front_url

LIVE = "https://hlantuit.github.io/alfred-portal/"
HEAD = {"User-Agent": "Mozilla/5.0 (compatible; link check)", "Origin": "https://hlantuit.github.io"}
NOW, HOUR, DAY = time.time(), 3600, 86400
problems, notes, tested = [], [], []
down = {}                                              # host: connections that failed in a row
silent = {}                                            # host: links to it that got no answer at all
lock, net = threading.Lock(), requests.Session()
net.mount("https://", requests.adapters.HTTPAdapter(pool_maxsize=24))
busy = {}                                              # a few requests at a time to each service
SHY = {"weather.gc.ca", "forecast.weather.gov"}        # small sites: two requests at a time


def say(where, what, text):
    with lock:
        if (what, text) not in [q[:2] for q in where]:
            where.append((what, text))


def ask(url, tries=3, wait=30, **k):
    host, how, last = urlsplit(url).netloc, "POST" if "json" in k else "GET", "no answer"
    with lock:
        gate = busy.setdefault(host, threading.Semaphore(2 if host in SHY else 4))
    for i in range(tries):
        try:
            with gate:
                if down.get(host, 0) > 2:              # three times nothing: the whole site is down, do not wait for it again
                    break
                r = net.request(how, url, timeout=(10, wait), headers=HEAD, **k)
            down[host] = 0
            if r.status_code < 500 and r.status_code != 429:
                return r
            last = f"answers {r.status_code}"
        except requests.RequestException as e:
            last = type(e).__name__
            if isinstance(e, requests.ConnectionError):
                down[host] = down.get(host, 0) + 1
        if i < tries - 1 and down.get(host, 0) < 3:
            time.sleep(6 * (i + 1) ** 2)
    raise RuntimeError(last)


def service(name, url, test, **k):
    """One data source: reachable, readable by a browser, and test(answer) finds what the page needs. test returns None or what is wrong."""
    def run():
        with lock:
            tested.append(name)
        try:
            r = ask(url, **k)
            if r.status_code != 200:
                return say(problems, name, f"answers {r.status_code}: {url[:150]}")
            if r.headers.get("access-control-allow-origin") not in ("*", HEAD["Origin"]) and "faa.gov" not in url:
                say(problems, name, "a browser is not allowed to read it any more")
            wrong = test(r)
            if wrong:
                say(notes if wrong.startswith("note: ") else problems, name, wrong.removeprefix("note: "))
        except Exception as e:
            host = urlsplit(url).netloc
            if down.get(host, 0) > 2:
                with lock:
                    silent.setdefault(host, []).append((name, str(e), url[:150]))
            else:
                say(problems, name, f"{type(e).__name__}: {str(e)[:120]}")
    return run


def age(t):
    if isinstance(t, str):
        t = datetime.fromisoformat(re.sub(r"(\.\d+)?Z$", "+00:00", t.replace(" ", "T") if "T" not in t else t))
        t = (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).timestamp()
    return NOW - t


def iso(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


# ---------------------------------------------------------------- the site itself
def site(base):
    links, files = {}, {}
    for k in ["", *[f"{k}/" for k in PLACES]]:
        name = k.strip("/") or "front page"
        try:
            r = ask(base + k)
        except Exception as e:
            say(problems, name, f"does not open: {e}")
            continue
        if r.status_code != 200 or 'id="site"' not in r.text:
            say(problems, name, f"does not open ({r.status_code})")
            continue
        for tag, u in re.findall(r"<(a|link|script|img)\b[^>]*?\s(?:href|src)=\"([^\"]+)\"", r.text):
            u = html.unescape(u)
            if u.startswith(("#", "mailto:")):
                continue
            full = urljoin(base + k, u).split("#")[0]
            (files if full.startswith(base) else links).setdefault(full, name)
        data = json.loads(re.search(r'id="site">(.*?)</script>', r.text, re.S)[1])
        for u in filter(None, [data.get("warnUrl"), (data.get("marine") or {}).get("url"), (data.get("tide") or {}).get("url"), *[q["url"] for q in data.get("rivers", [])],
                               data["webcams"]["url"].replace("CAM", str(data["webcams"]["cameras"][0]["id"])) if "webcams" in data else None]):
            links.setdefault(u, name)
        own = ["manifest.json", "sw.js", "coast.json", "climate.json", *(["sea.json"] if data.get("sea") else []), *(["rivers.json"] if "rivers" in data else [])] if k else ["manifest.json", "sw.js", "data/coast.json", "data/region.json", "data/forecast.json"]
        for f in own:
            files.setdefault(base + k + f, name)
        for u, sri in re.findall(r'(?:href|src)="([^"]+)"[^>]*integrity="([^"]+)"', r.text):
            files.setdefault((u, sri), name)
    return links, files


def link(url, name):
    """A link must open, and where the address names a station or a zone, the page must be about it."""
    def run():
        with lock:
            tested.append(url)
        try:
            r = ask(url)
        except Exception as e:
            with lock:
                silent.setdefault(urlsplit(url).netloc, []).append((name, str(e), url))
            return
        title = (re.search(r"<title[^>]*>(.*?)</title>", r.text[:200000], re.S | re.I) or ["", ""])[1].strip()
        if r.status_code in (401, 403, 405, 406, 429, 999):
            return say(notes, urlsplit(url).netloc, f"does not let the check in ({r.status_code}), look by hand: {url}")
        if r.status_code >= 400 or re.search(r"\b404\b|not found|introuvable", title, re.I):
            return say(problems, name, f"link is dead ({r.status_code} {title[:60]}): {url}")
        want, text = next((m["name"].split(",")[0] for p in PLACES.values() if (m := p.get("marine")) and f"siteID={m['zone']}" in url), None), r.text
        if m := re.search(r"stationhome.html\?id=(\d+)", url):      # this page fills itself in later, so the list of stations is asked
            want, text = m[1], ask(f"https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations/{m[1]}.json").text
        elif m := re.search(r"/stations/(\d{5,7})$", url):
            want = m[1]
        if want and want.lower() not in text.lower():
            say(problems, name, f"link opens but does not mention {want}: {url}")
        elif len(urlsplit(url).path) > 3 and urlsplit(r.url).path in ("", "/"):
            say(problems, name, f"link now leads to a home page: {url}")
    return run


def own_file(f, name):
    def run():
        with lock:
            tested.append(str(f))
        url, sri = f if isinstance(f, tuple) else (f, None)
        try:
            r = ask(url)
            if r.status_code != 200 or not r.content:
                return say(problems, name, f"file is missing ({r.status_code}): {url}")
            if sri and base64.b64encode(hashlib.sha256(r.content).digest()).decode() != sri.removeprefix("sha256-"):
                say(problems, name, f"file was changed by its host, browsers will refuse it: {url}")
            if url.endswith(".json"):
                r.json()
        except Exception as e:
            say(problems, name, f"file does not load ({type(e).__name__}): {url}")
    return run


def own(url):
    r = ask(f"{url}?{int(NOW)}")
    if r.status_code != 200:
        raise RuntimeError(f"answers {r.status_code}: {url}")
    return r.json()


def update_job(base):
    """Is the portal's own update job alive?"""
    s = own(base + "data/status.json")
    if age(s["t"]) > 5 * HOUR:
        say(problems, "update job", f"has not run for {age(s['t']) / HOUR:.0f} hours")
    for part, hours in {"webcams": 6, "sea": 30, "rivers": 50, "climate": 50, "forecast": 30}.items():
        q = s["parts"].get(part, {"ok": 0})
        if age(q["ok"]) > hours * HOUR:
            say(problems, "update job", f"{part} last worked {age(q['ok']) / HOUR:.0f} hours ago. {q.get('said', '')}")


def sea_file(base, k, p):
    j = own(f"{base}{k}/sea.json")
    for m, n in (("topaz", "TOPAZ6"), ("gdsps", "Environment Canada")):
        left = -age(j[m]["t"] + j[m]["step"] * (len(j[m]["v"]) - 1)) / DAY if m in j else 0
        if left < 4:
            say(problems, "sea level", f"{n} reaches only {left:.1f} days ahead at {p['name']}")


def season_file(base, k, p):
    c = own(f"{base}{k}/climate.json")
    if age(c["to"] + "T12:00:00Z") > 16 * DAY:
        say(problems, "season", f"{p['name']} ends on {c['to']}")


def river_file(base, k, p):
    for r, q in own(f"{base}{k}/rivers.json")["stations"].items():
        if not any(v is not None for v in q["last"][-8:]):
            say(notes, "rivers", f"gauge {r} has sent nothing for a week")


def webcam_file(base, k, p):
    cams, all_ = own(base + "data/webcams.json")["cams"], p["webcams"]["cameras"]
    gone = [c for c in all_ if not cams.get(str(c["id"]))]
    if gone:
        say(problems if len(gone) == len(all_) else notes, "webcams", f"{p['webcams']['place']}: no pictures looking {', '.join(c['looks'] for c in gone)}")
    for c in all_:
        if l := cams.get(str(c["id"])):
            d, ms = l[0].split("/")
            r = ask(f"https://images.wcams-static.faa.gov/webimages/{p['webcams']['site']}/{d}/{c['id']}-{ms}.jpg")
            if r.status_code != 200 or not r.headers.get("content-type", "").startswith("image/"):
                say(problems, "webcams", f"the newest picture at {p['webcams']['place']}, looking {c['looks']}, does not load ({r.status_code})")


def size():
    """Pictures must not pile up again: the site stores none but its logo and the icon of the app."""
    r = ask("https://api.github.com/repos/hlantuit/alfred-portal/git/trees/main?recursive=1").json()
    f = [q for q in r["tree"] if q["type"] == "blob"]
    pics = [q for q in f if re.search(r"\.(png|jpe?g|webp|gif|tiff?)$", q["path"], re.I) and not q["path"].endswith(("alfred-logo.png", "icon-round.png"))]
    mb = sum(q["size"] for q in f if q["path"].startswith("docs/")) / 1e6
    if pics or mb > 60:
        say(problems, "size of the site", f"{mb:.0f} MB, {len(pics)} stored pictures" + (f", such as {pics[0]['path']}" if pics else ""))


# ---------------------------------------------------------------- every service that a visitor's browser asks
def orbits(base):
    """The times on NASA's images are calculated with the local time at which a satellite crosses the equator. It drifts: compare it with the published orbits."""
    script = ask(base + "assets/core.js").text
    for name, nr, product in (("NOAA-20", 43013, "VJ102DNB_NRT"), ("NOAA-21", 54234, "VJ202DNB_NRT")):
        used = float(re.search(rf"cmr: '{product}', node: ([\d.]+)", script)[1])
        try:
            e = ask(f"https://celestrak.org/NORAD/elements/gp.php?CATNR={nr}&FORMAT=json").json()[0]
        except Exception:
            continue                                       # the pages do not need this service: next week is early enough
        turn = (e["ARG_OF_PERICENTER"] + e["MEAN_ANOMALY"]) % 360 / 360 / e["MEAN_MOTION"]
        node = datetime.fromisoformat(e["EPOCH"]).replace(tzinfo=timezone.utc) - timedelta(days=turn)
        sun = 280.46 + .9856474 * (node - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / DAY
        real = (12 + (e["RA_OF_ASC_NODE"] - sun) / 15) % 24
        if abs(real - used) > .08:
            say(problems, f"orbit of {name}", f"crosses the equator at {real:.2f} h local time. The pages calculate with {used} h: correct node in docs/assets/core.js")


def services():
    out, ca = [], "https://api.weather.gc.ca/collections/"
    now, year_day = datetime.now(timezone.utc), datetime.now(timezone.utc).timetuple().tm_yday
    bright, dark = 60 < year_day < 285, year_day < 75 or year_day > 270

    def hours(v, need):
        return None if (n := sum(x is not None for x in v or [])) >= need else f"only {n} hours with values"

    out.append(service("forecast, front page", front_url(), lambda r: f"{len(r.json())} places instead of {len(PLACES)}" if len(r.json()) != len(PLACES) else hours(r.json()[0]["hourly"]["temperature_2m"], 200)))
    for i, (k, p) in enumerate(PLACES.items()):
        n = p["name"]
        a, b = forecast_urls(p)
        out.append(service(f"forecast, {n}", a, lambda r: hours(r.json()["hourly"].get("temperature_2m_gem_seamless"), 200) or hours(r.json()["hourly"].get("visibility_best_match"), 200)))
        if i % 4 == 0:                                 # the same five models everywhere
            out.append(service(f"model range, {n}", b, lambda r: next((f"{m[15:]}: {w}" for m, v in r.json()["hourly"].items() if m.startswith("temperature_2m_") and (w := hours(v, 60))), None)))
        if "sea" in p:
            la, lo = p["sea"]["wave"]
            out.append(service(f"waves, {n}", f"https://marine-api.open-meteo.com/v1/marine?latitude={la}&longitude={lo}&timeformat=unixtime&forecast_days=10&models=ecmwf_wam025&hourly=wave_height", lambda r: hours(r.json()["hourly"]["wave_height"], 150)))
        for sn, days in (("OPERA_L2_RTC-S1_V1", 25), ("NISAR_L2_GCOV_V1", 25)):
            out.append(service(f"radar catalogue, {n}", f"https://cmr.earthdata.nasa.gov/search/granules.json?short_name={sn}&point={p['lon']},{p['lat']}&page_size=3&sort_key=-start_date",
                               lambda r, sn=sn, days=days: (f"note: no {sn[:5]} image for {age(e[0]['time_start']) / DAY:.0f} days" if age(e[0]["time_start"]) > days * DAY else None) if (e := r.json()["feed"]["entry"]) else f"no {sn} at all"))
        if t := p.get("tide"):
            if t["service"] == "CHS":
                u = f"https://api-iwls.dfo-mpo.gc.ca/api/v1/stations/{t['id']}/data?time-series-code="
                out.append(service(f"tide times, {t['name']}", f"{u}wlp-hilo&from={iso(NOW)}&to={iso(NOW + 2 * DAY)}", lambda r: None if len(r.json()) > 3 else "no high and low tides"))
                if t["gauge"]:
                    out.append(service(f"sea level gauge, {t['name']}", f"{u}wlo&from={iso(NOW - 3 * DAY)}&to={iso(NOW)}&resolution=SIXTY_MINUTES", lambda r: None if r.json() and age(r.json()[-1]["eventDate"]) < DAY else "note: nothing measured for a day"))
            else:
                u = f"https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?station={t['code']}&datum=MSL&units=metric&time_zone=gmt&format=json&product="
                out.append(service(f"tide times, {t['name']}", f"{u}predictions&interval=hilo&begin_date={now:%Y%m%d}&range=60", lambda r: None if len(r.json().get("predictions", [])) > 3 else str(r.json())[:100]))
                if t["gauge"]:
                    out.append(service(f"sea level gauge, {t['name']}", f"{u}water_level&range=54", lambda r: None if len(r.json().get("data", [])) > 50 else "note: nothing measured for two days"))
        if (m := p.get("marine")) and m["area"]:
            out.append(service(f"marine forecast, {m['name']}", f"{ca}marineweather-realtime/items/{m['area']}?f=json",
                               lambda r, m=m: None if m.get("part", "") in json.dumps(r.json()["properties"]["regularForecast"]["locations"]) else f"no part called {m['part']}"))
        for q in p.get("rivers", []):
            out.append(service(f"river, {q['name']}", f"{ca}hydrometric-realtime/items?f=json&STATION_NUMBER={q['id']}&datetime={iso(NOW - 30 * DAY)}/..&limit=5&sortby=-DATETIME&skipGeometry=true&properties=DATETIME,LEVEL",
                               lambda r: None if (f := r.json()["features"]) and age(f[0]["properties"]["DATETIME"]) < 3 * DAY else "note: no reading for three days"))
        if "id" in p.get("station", {}):
            s = p["station"]["id"]
            out.append(service(f"weather station {s}", f"https://api.weather.gov/stations/{s}/observations?limit=8", lambda r: None if any(f["properties"]["temperature"]["value"] is not None and age(f["properties"]["timestamp"]) < 4 * HOUR for f in r.json()["features"]) else "note: nothing measured for four hours"))
        if p["country"] == "US":
            out.append(service(f"warnings, {n}", f"https://api.weather.gov/alerts/active?point={p['lat']:.4f},{p['lon']:.4f}", lambda r: None if "features" in r.json() else "no list of warnings"))

    out.append(service("warnings, Canada", f"{ca}weather-alerts/items?f=json&limit=5", lambda r: None if "features" in r.json() else "no list of warnings"))

    def swob(r):
        seen = [(f["geometry"]["coordinates"], f["properties"].get("air_temp")) for f in r.json()["features"]]
        gone = [p["station"]["name"] for p in PLACES.values() if "station" in p and p["country"] == "CA" and not any(t is not None and abs(c[1] - p["lat"]) < .25 and abs(c[0] - p["lon"]) < .7 for c, t in seen)]
        return (("" if len(gone) > 3 else "note: ") + "nothing measured at " + ", ".join(gone)) if gone else None
    out.append(service("weather stations, Canada", f"{ca}swob-realtime/items?f=json&bbox=-141,67.4,-115,73&datetime={iso(NOW - 3 * HOUR)}/..&limit=400&sortby=-date_tm-value&_is-minutely_obs-value=false&properties=stn_nam-value,date_tm-value,air_temp,avg_wnd_spd_10m_pst10mts", swob))

    gibs = "https://gibs.earthdata.nasa.gov/wms/epsg{}/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&STYLES=&CRS=EPSG:{}&FORMAT=image/png&TRANSPARENT=true&WIDTH=200&HEIGHT=80&LAYERS={}&TIME={}&BBOX={}"
    box, picture = "-17500000,10000000,-13000000,11800000", lambda r: None if r.headers["content-type"].startswith("image/") and len(r.content) > 3000 else "the image is empty"
    day = lambda n: (now - timedelta(days=n)).strftime("%Y-%m-%d")
    for sn in ("VJ102DNB_NRT", "VJ202DNB_NRT", "VJ102IMG_NRT", "VJ202IMG_NRT"):      # from here come the times written on the images
        out.append(service(f"catalogue of passes, {sn}", f"https://cmr.earthdata.nasa.gov/search/granules.json?short_name={sn}&point=-133.72,68.36&page_size=1&sort_key=-start_date",
                           lambda r: None if r.json()["feed"]["entry"] and age(r.json()["feed"]["entry"][0]["time_start"]) < 36 * HOUR else "no pass of the last 36 hours is listed"))
    layers = [(f"{what}, NOAA-{n}", f"VIIRS_NOAA{n}_{name}", 2) for n in (20, 21)
              for what, name, on in (("night camera", "DayNightBand", dark), ("colour images", "CorrectedReflectance_TrueColor", bright)) if on]
    out += [service(n, gibs.format(3857, 3857, l, day(d), box), picture) for n, l, d in layers]
    for n, l in (("Sentinel-1", "OPERA_L2_Radiometric_Terrain_Corrected_SAR_Sentinel-1"), ("NISAR", "NISAR_L2_Geocoded_Polarimetric_Covariance")):
        out.append(service(f"radar images {n}", gibs.format(3857, 3857, l, day(1), box),      # not every day has an image of this coast
                           lambda r, l=l: None if len(r.content) > 3000 or any(len(ask(gibs.format(3857, 3857, l, day(d), box)).content) > 3000 for d in range(2, 9)) else "all images of the last eight days are empty"))
    pc = "https://planetarycomputer.microsoft.com/api/"
    out.append(service("Sentinel-2 catalogue", pc + "stac/v1/search", lambda r: None if r.json().get("features") or not bright else "no images for three weeks", json={
        "collections": ["sentinel-2-l2a"], "intersects": {"type": "Point", "coordinates": [-133.72, 68.36]}, "datetime": f"{day(21)}/..", "limit": 3}))

    def mosaic(r):
        t = ask(f"{pc}data/v1/mosaic/{r.json()['searchid']}/tiles/WebMercatorQuad/11/263/460@2x?collection=sentinel-2-l2a&assets=visual&nodata=0&format=jpg", wait=60)
        return None if t.headers.get("content-type", "").startswith("image/") or not bright else f"tiles answer {t.status_code}"
    out.append(service("Sentinel-2 images", pc + "data/v1/mosaic/register", mosaic, json={"filter-lang": "cql2-json", "filter": {"op": "and", "args": [
        {"op": "=", "args": [{"property": "collection"}, "sentinel-2-l2a"]}, {"op": "anyinteracts", "args": [{"property": "datetime"}, {"interval": [day(21) + "T00:00:00Z", day(0) + "T23:59:59Z"]}]}]}}))
    out.append(service("land below the snow", "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/8/57/32.jpg", lambda r: None if r.headers["content-type"].startswith("image/") else "no image"))
    return out


def main(base):
    began = time.time()
    links, files = site(base)

    def safe(name, job, *a):
        def run():
            with lock:
                tested.append(name)
            try:
                job(*a)
            except Exception as e:
                say(problems, name, f"could not be checked: {type(e).__name__}: {str(e)[:120]}")
        return run

    jobs = [link(u, n) for u, n in links.items()] + [own_file(f, n) for f, n in files.items()] + services() + [safe("update job", update_job, base), safe("orbits of NOAA-20 and NOAA-21", orbits, base)]
    for k, p in PLACES.items():                        # each file by itself, so that one that is missing does not hide the rest
        jobs += [safe(f"{what}, {p['name']}", job, base, k, p) for what, job, need in (("sea level", sea_file, "sea"), ("season", season_file, "name"), ("rivers", river_file, "rivers"), ("webcams", webcam_file, "webcams")) if need in p]
    if base == LIVE:
        jobs.append(safe("size of the site", size))
    with ThreadPoolExecutor(20) as pool:
        for j in [pool.submit(j) for j in jobs]:
            j.result()
    for host, l in silent.items():                         # a whole site that is down is one problem, not twenty
        say(problems, host if len(l) > 1 else l[0][0], "does not answer at all. Missing: " + "; ".join(sorted({q[0] for q in l})) if len(l) > 1 else f"link does not open ({l[0][1]}): {l[0][2]}")
    flat = lambda l: [{"what": a, "said": b} for a, b in sorted(l)]
    out = {"t": int(NOW), "ok": not problems, "tested": len(tested), "problems": flat(problems), "notes": flat(notes)}
    (DOCS / "data").mkdir(exist_ok=True)
    (DOCS / "data" / "check.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(tested)} links, files and services in {time.time() - began:.0f} s: {len(problems)} problems, {len(notes)} notes")
    for title, l in (("PROBLEMS", problems), ("Notes", notes)):
        if l:
            print(f"\n{title}")
            for a, b in sorted(l):
                print(f"  {a}: {b}")
    return bool(problems)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else LIVE))
