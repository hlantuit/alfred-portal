"""Writes all pages of the portal: docs/index.html and docs/<place>/index.html, with their app files.

    py scripts/build_pages.py               everything
    py scripts/build_pages.py front herschel

Places and their stations are set in data/places.json. Text, order of sections and sources are changed here,
the look in docs/assets/portal.css, the behaviour in docs/assets (core.js for all pages, front.js, place.js).
The tables of sources are built from what a page really shows, so they cannot drift away from it.
"""
import hashlib
import json
import math
import sys
from html import escape
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
CONFIG = json.loads((ROOT / "data" / "places.json").read_text(encoding="utf-8"))
PLACES, GROUPS = CONFIG["places"], CONFIG["groups"]
ADD = ('<button type="button" id="install"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2H6v20h12v-9M10 18.5h4M19 2v8M15 6h8"/></svg>'
       '<span class="phone">Add to home screen</span><span class="desk">Add the app</span></button>')
STAR = '<svg viewBox="0 0 206 237" aria-hidden="true"><path d="M103 0l17 84 86-24-67 59 67 59-86-25-17 84-17-84-86 25 67-59L0 60l86 24z"/></svg>'
LEAFLET = "https://unpkg.com/leaflet@1.9.4/dist/leaflet"
WORLDVIEW, GEOMET = "https://worldview.earthdata.nasa.gov/", "https://api.weather.gc.ca/"
FEEDBACK = "https://github.com/hlantuit/alfred-portal/issues"


# ---------------------------------------------------------------- addresses that pages, update job and weekly check share
def forecast_urls(p):
    """The two forecast requests of a place."""
    base = {"latitude": p["lat"], "longitude": p["lon"], "timezone": p["tz"], "timeformat": "unixtime", "forecast_days": 10, "past_days": 1}
    ask = [
        ("gem_seamless,best_match", "temperature_2m,relative_humidity_2m,precipitation,rain,snowfall,pressure_msl,cloud_cover,"
                                    "visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m,snow_depth"),
        ("ecmwf_ifs025,gfs_seamless,icon_seamless,ukmo_seamless,meteofrance_seamless", "temperature_2m,wind_speed_10m,wind_gusts_10m,precipitation"),
    ]
    return ["https://api.open-meteo.com/v1/forecast?" + urlencode({**base, "models": m, "hourly": h}, safe=",") for m, h in ask]


def front_url(models="gem_seamless", hourly="temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,rain,snowfall,cloud_cover"):
    """One request with the forecast of all places, in the order of data/places.json."""
    v = PLACES.values()
    return "https://api.open-meteo.com/v1/forecast?" + urlencode({
        "latitude": ",".join(str(p["lat"]) for p in v), "longitude": ",".join(str(p["lon"]) for p in v), "timezone": ",".join(p["tz"] for p in v),
        "timeformat": "unixtime", "forecast_days": 10, "past_days": 1, "models": models, "hourly": hourly}, safe=",/")


def tide_url(t):
    return f"https://tides.gc.ca/en/stations/{t['code']}" if t["service"] == "CHS" else f"https://tidesandcurrents.noaa.gov/stationhome.html?id={t['code']}"


def river_url(r):
    return f"https://wateroffice.ec.gc.ca/report/real_time_e.html?stn={r['id']}"


def marine_url(m):
    return f"https://weather.gc.ca/marine/forecast_e.html?mapID=05&siteID={m['zone']}"


def webcam_url(w, cam="CAM"):
    return f"https://weathercams.faa.gov/cameras/cameraSite/{w['site']}/details/camera/{cam}"


def warning_url(p):
    return "https://weather.gc.ca/index_e.html?layers=alert" if p["country"] == "CA" else f"https://forecast.weather.gov/MapClick.php?lat={p['lat']}&lon={p['lon']}"


def windy_url(lat, lon, zoom):
    return f"https://www.windy.com/{lat:.3f}/{lon:.3f}?{lat:.3f},{lon:.3f},{zoom}"


# ---------------------------------------------------------------- pieces
def version():
    h = hashlib.sha256()
    for f in ("portal.css", "core.js", "front.js", "place.js"):
        h.update((DOCS / "assets" / f).read_bytes())
    return h.hexdigest()[:8]


def dms(v, pos, neg):
    a = abs(v)
    d = int(a)
    m = round((a - d) * 60)
    if m == 60:
        d, m = d + 1, 0
    return f"{d}°{m:02d}′ {pos if v >= 0 else neg}"


def km(a, b):
    return math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 111.2 * math.cos(math.radians(a[0])))


def first(s):
    return s[0].upper() + s[1:]


def nb(s):
    """Escaped text in which names such as Sentinel-1 are never broken at the hyphen."""
    s = escape(s)
    for k in ("Sentinel-1", "Sentinel-2", "NOAA-20", "NOAA-21"):
        s = s.replace(k, f"<em>{k}</em>")
    return s


def menu(site):
    up = "../" if site else ""
    out = []
    for g in GROUPS:
        li = "".join(f'<li><a href="{up}{k}/"{" aria-current=\"page\"" if k == site else ""}>{escape(p["name"])}</a></li>'
                     for k, p in PLACES.items() if p["group"] == g)
        out.append(f"<div><h3>{g}</h3><ul>{li}</ul></div>")
    here = "" if site else ' aria-current="page"'
    out.append(f'<div class="all"><ul><li><a href="{up or "./"}"{here}>All places on one map</a></li></ul></div>')
    return "".join(out)


def table(rows):
    tr = "".join(f'<tr><td>{a}</td><td>{nb(b)}</td><td>{" ".join(f"<a href=\"{u}\">{escape(t)}</a>" for u, t in links)}</td></tr>' for a, b, *links in rows)
    return f'<table class="list"><thead><tr><th>What</th><th>Where it comes from</th><th>Original</th></tr></thead><tbody>{tr}</tbody></table>'


RADAR = ("Radar images", "Sentinel-1 (Copernicus, processed by NASA OPERA) and NISAR (NASA and ISRO)", (WORLDVIEW, "NASA Worldview"))
NIGHT = ("Night camera", "Day/night band of the VIIRS cameras on the satellites NOAA-20 and NOAA-21. Of each night NASA shows the pass that came closest overhead; where its strip ends, the image before it", (WORLDVIEW, "NASA Worldview"))
SEASON = ("Season charts", "ERA5 reanalysis since 1991, about a week behind", ("https://open-meteo.com/en/docs/historical-weather-api", "Open-Meteo archive"))
COAST = ("Coastline", "OpenStreetMap contributors, ODbL", ("https://www.openstreetmap.org/copyright", "OpenStreetMap"))
TYPE = ("Typeface", "Radio Canada, SIL Open Font License", ("https://github.com/cbcrc/radiocanadafonts", "CBC/Radio-Canada"))
ALERTS = {"CA": ("https://weather.gc.ca/index_e.html?layers=alert", "Environment Canada"), "US": ("https://www.weather.gov/afg/", "National Weather Service")}


def sources(k):
    p = PLACES[k]
    ca = p["country"] == "CA"
    rows = [
        (RADAR[0], RADAR[1] + ", a new image every one to three days", RADAR[2]), NIGHT,
        ("Colour images", "VIIRS camera on the satellite NOAA-20, each pass on its own, while there is daylight", (WORLDVIEW, "NASA Worldview")),
        ("Sharp colour images and snow cover", "Sentinel-2 with its scene classification (Copernicus), loaded from Microsoft Planetary Computer, while there is daylight",
         ("https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a", "Planetary Computer")),
        ("Land below the snow", "Sentinel-2 cloudless 2024 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2024), CC BY-NC-SA 4.0", ("https://s2maps.eu/", "EOX")),
        ("Weather forecast", "GEM model of Environment Canada, compared with ECMWF, GFS, ICON, UK Met Office and Météo-France, renewed every few hours", ("https://open-meteo.com/", "Open-Meteo, CC BY 4.0")),
        ("Weather warnings", "Environment Canada, live" if ca else "US National Weather Service, live", (warning_url(p), ALERTS[p["country"]][1])),
    ]
    if "station" in p:
        rows.append(("Measured temperature and wind", f"{p['station']['name']}, live", (GEOMET, "Environment Canada") if ca else (f"https://www.weather.gov/wrh/timeseries?site={p['station']['id']}", "National Weather Service")))
    if "sea" in p:
        rows.append(("Sea level forecast", "TOPAZ6 (Copernicus Marine Service) and GDSPS (Environment Canada), tide and storm surge together", ("https://data.marine.copernicus.eu/product/ARCTIC_ANALYSISFORECAST_PHY_TIDE_002_015/description", "Copernicus Marine"), ("https://eccc-msc.github.io/open-data/en/msc-data/nwp_gdsps/readme_gdsps/", "Environment Canada")))
    if "tide" in p:
        t = p["tide"]
        who = "Canadian Hydrographic Service" if t["service"] == "CHS" else "NOAA Tides and Currents"
        rows.append(("Measured sea level and tide times" if t["gauge"] else "Tide times", f"{who}, station {t['code']} {t['name']}", (tide_url(t), who)))
    if "sea" in p:
        rows.append(("Waves", "ECMWF wave model, renewed twice a day", ("https://open-meteo.com/en/docs/marine-weather-api", "Open-Meteo marine")))
    if "marine" in p:
        rows.append(("Marine forecast", f"Environment Canada, {p['marine']['name']}, while it is issued", (marine_url(p["marine"]), "Environment Canada")))
    for r in p.get("rivers", []):
        rows.append(("River level", f"Water Survey of Canada, station {r['id']}, {r['name']}, live, and daily means of earlier years", (river_url(r), "Water Office")))
    if "webcams" in p:
        rows.append(("Webcams", f"FAA weather cameras, {p['webcams']['place']}, several pictures an hour", (webcam_url(p["webcams"], p["webcams"]["cameras"][0]["id"]), "FAA")))
    return table(rows + [SEASON, COAST, TYPE])


def front_sources():
    rows = [
        NIGHT, ("Colour images", "VIIRS cameras on the satellites NOAA-20 and NOAA-21, while there is daylight; where the newest strip ends, the image before it", (WORLDVIEW, "NASA Worldview")), (RADAR[0], RADAR[1] + ", the strips of three days together", RADAR[2]),
        ("Weather forecast", "GEM model of Environment Canada, renewed every few hours", ("https://open-meteo.com/", "Open-Meteo, CC BY 4.0")),
        ("Measured temperature and wind", ", ".join(p["station"]["name"] for p in PLACES.values() if "station" in p) + ", live", (GEOMET, "Environment Canada"), ("https://www.weather.gov/afg/", "National Weather Service")),
        ("Weather warnings", "Environment Canada and the US National Weather Service, live", ALERTS["CA"], ALERTS["US"]),
        ("Sea level forecast", "TOPAZ6, Arctic Ocean model of the Copernicus Marine Service, tide and storm surge together", ("https://data.marine.copernicus.eu/product/ARCTIC_ANALYSISFORECAST_PHY_TIDE_002_015/description", "Copernicus Marine")),
        ("Webcams", "FAA weather cameras, several pictures an hour", ("https://weathercams.faa.gov/", "FAA")), SEASON, COAST, TYPE,
    ]
    return table(rows)


def head(title, text, up, v):
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{escape(title)} | ALFRED</title>
<meta name="description" content="{escape(text)}">
<meta name="theme-color" content="#00abe8">
<link rel="manifest" href="manifest.json">
<link rel="icon" href="alfred-logo.png">
<link rel="apple-touch-icon" href="alfred-logo.png">
<link rel="preload" href="{up}assets/fonts/radio-canada.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="{LEAFLET}.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<link rel="stylesheet" href="{up}assets/portal.css?v={v}">
</head>"""


def foot(data, script, up, v):
    return f"""<footer class="foot"><b>ALFRED</b><p>Provided by the Alfred Wegener Institute, Helmholtz Centre for Polar and Marine Research. The images and forecasts here do not replace local knowledge or official warnings. Do not use them alone to decide whether to travel on ice or by boat. Something missing or wrong? <a href="{FEEDBACK}">Tell us on GitHub</a>, where the code and data are too.</p></footer>

<script type="application/json" id="site">{json.dumps(data, ensure_ascii=False, separators=(",", ":"))}</script>
<script src="{LEAFLET}.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin="" defer></script>
<script src="{up}assets/core.js?v={v}" defer></script>
<script src="{up}assets/{script}.js?v={v}" defer></script>
<script data-goatcounter="https://hlantuit.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>
</body>
</html>
"""


def bar(up, site, label, jump):
    return f"""<header class="bar">
  <a class="mark" href="{up or './'}" aria-label="ALFRED portal, all places">{STAR}ALFRED</a>
  <details class="places"><summary><i class="dot"></i>{escape(label)}</summary><div>{menu(site)}</div></details>
  <nav class="jump" aria-label="On this page">{''.join(f'<a href="{a}">{b}</a>' for a, b in jump)}</nav>
</header>"""


ZOOM = """<div class="tools"><button type="button" id="zin" aria-label="Zoom in">+</button><button type="button" id="zout" aria-label="Zoom out">−</button><button type="button" id="zfull" aria-label="Whole screen"><svg viewBox="0 0 18 18"><path d="M2 7V2h5M11 2h5v5M16 11v5h-5M7 16H2v-5"/></svg></button></div>
    <div class="pass"><button type="button" id="pass-old" aria-label="Earlier image" disabled><svg viewBox="0 0 15 15"><path d="M12 0v15L2 7.5z"/></svg></button><p id="pass-text" aria-live="polite">Looking for images<span>one moment</span></p><button type="button" id="pass-new" aria-label="Later image" disabled><svg viewBox="0 0 15 15"><path d="M3 0v15l10-7.5z"/></svg></button></div>
    <div class="kmbar" id="km" aria-hidden="true"></div>"""


def layers(items, on, extra=""):
    radio = "".join(f'<label><input type="radio" name="layer" value="{k}"{" checked" if k == on else ""}><span>{t}</span><small id="when-{k}"></small></label>' for k, t in items)
    return f"""<aside class="panel layers" aria-label="Layers">
    <h2>Image on the map</h2>
    {radio}
    <label><input type="checkbox" id="t-names" checked><span>Names</span></label>
    <label><input type="checkbox" id="t-coast" checked><span>Coastline</span></label>
    {extra}
    <div class="key" id="layer-key"></div>
  </aside>"""


# ---------------------------------------------------------------- the front page
def front():
    v, n = version(), len(PLACES)
    data = {
        "lat": 70, "lon": -137, "offset": -21600, "url": front_url(), "bulletin": ["warn", "now", "wind", "wet", "sea", "light"], "lines": CONFIG["lines"],
        "places": [{"id": k, "name": p["name"], "lat": p["lat"], "lon": p["lon"], "country": p["country"], "side": p["side"], "rank": p["rank"], "sea": "sea" in p, "measured": "station" in p,
                    **({"station": p["station"]["id"]} if "id" in p.get("station", {}) else {})} for k, p in PLACES.items()],
        "cams": [{"place": k, "site": p["webcams"]["site"], "cams": p["webcams"]["cameras"]} for k, p in PLACES.items() if "webcams" in p],
    }
    jump = [("#map", "Map"), ("#days10", "Ten days"), ("#cams", "Webcams"), ("#season", "Season"), ("#about", "About"), ("#sources", "Sources")]
    west, east = list(PLACES.values())[0]["name"], list(PLACES.values())[-1]["name"]
    return head("Western Arctic coast: ice, weather and sea level today", f"Satellite images of the sea ice, weather, warnings and sea level at {n} places on the Arctic coast of Alaska and western Canada. Alfred Wegener Institute.", "", v) + f"""
<body class="front">
{bar("", None, "Choose a place", jump)}

<main>
<section class="cover">
  <div class="title">{STAR}<h1>The western Arctic coast today</h1><p>Ice, weather and sea level<br>at {n} places from {escape(west)} to {escape(east)}</p>{ADD}</div>
  <div class="bulletin"><dl id="bulletin"></dl><p class="fine" id="written">Loading the forecast</p></div>
</section>

<section class="sheet" id="map">
  <div class="mapframe">
    <div id="mapbox" aria-label="Map with satellite images"></div>
    <svg class="neat" aria-hidden="true"></svg>
    <div class="tagbox"><svg id="wires" aria-hidden="true"></svg><nav id="tags" aria-label="Places on the map"></nav></div>
    {ZOOM}
  </div>
  {layers([("night", "Night camera"), ("colour", "Colour"), ("radar", "Radar")], "night", '<p class="later">At each place: temperature in °C and wind in km/h with the way it blows. Measured at airports, forecast elsewhere.</p>')}
</section>

<section class="strip" id="days10" aria-label="Ten days at all places">
  <header><h2>The next ten days</h2><div class="seg" id="mode"><button type="button" data-m="temp" aria-pressed="true">Temperature</button><button type="button" data-m="wind" aria-pressed="false">Wind</button><button type="button" data-m="prec" aria-pressed="false">Snow and rain</button><button type="button" data-m="sea" aria-pressed="false">Sea level</button></div><p class="said" id="grid-said"></p></header>
  <div class="roll"><table id="grid"></table></div>
  <p class="cap" id="grid-unit"></p>
</section>

<section class="sec" id="cams">
  <div class="lead"><h2>Right now on the ground</h2><p>Webcams of the US aviation authority at four airfields. <a href="{windy_url(70, -137, 5)}" target="_blank" rel="noopener">Moving wind map on Windy</a></p></div>
  <div class="body cams" id="cam-row"></div>
</section>

<section class="sec" id="season">
  <div class="lead"><h2>Is this normal?</h2><p>This winter and last summer at each place, against every year since 1991.</p>
    <details class="how"><summary>How to read this</summary><p>The dot is this winter or the last summer, the pale bar all years, the darker bar the middle half of them. The number is the difference from the middle year.</p><p>A day at −20 °C counts as 20 degree-days of frost, a day at +5 °C as 5 degree-days of thaw.</p></details></div>
  <div class="body two"><figure><h3>Frost this winter</h3><p class="say" id="frost-say"></p><div id="frost"></div></figure><figure><h3 id="thaw-head">Warmth of last summer</h3><p class="say" id="thaw-say"></p><div id="thaw"></div></figure></div>
</section>

<section class="sec" id="about">
  <div class="lead"><h2>What ALFRED is</h2></div>
  <div class="body prose"><p>ALFRED puts public satellite images, forecasts and measurements for the coast between Alaska and Victoria Island in one place. Each of the {n} places has its own page: newest radar image of the ice, weather hour by hour, sea level, rivers, webcams where there are any, and how unusual the season is.</p>
  <p>The pages ask the public services themselves each time they open, so they show what is newest. They work on a phone, and the last copy opens without a connection.</p>
  <p>The portal is made by the Alfred Wegener Institute, Helmholtz Centre for Polar and Marine Research. It is free and shows no advertising.</p></div>
</section>

<section class="sec" id="sources">
  <div class="lead"><h2>Sources</h2><p>Everything here is public data.</p></div>
  <div class="body"><details class="how" id="source-list" open><summary>All sources and links</summary>{front_sources()}</details></div>
</section>
</main>

{foot(data, "front", "", v)}"""


# ---------------------------------------------------------------- the page of one place
def page(k):
    p, v = PLACES[k], version()
    name, other, lat, lon, ca = p["name"], p["other"], p["lat"], p["lon"], p["country"] == "CA"
    sea, rivers, cams, marine = "sea" in p, p.get("rivers", []), p.get("webcams"), p.get("marine")
    around = [[*q["dot"], q["name"], "", j] for j, q in PLACES.items() if j != k and km((lat, lon), q["dot"]) < 330]
    around += [[*q, ""] for q in CONFIG["also"] if km((lat, lon), q) < 330] + [[*q, "mark"] for q in p.get("marks", [])]
    data = {
        "id": k, "name": name, "lat": lat, "lon": lon, "tz": p["tz"], "offset": -21600 if ca else -32400, "clock": "Inuvik" if ca else "Alaska", "country": p["country"],
        "bulletin": ["warn", "a", "b", "c", "sea", "river", "ice", "light"], "urls": forecast_urls(p), "zoom": p["zoom"], "sea": sea, "lines": [q for q in CONFIG["lines"] if abs(q[1] - lon) < 7],
        "places": [[*p["dot"], name, "here"]] + around + [[r["lat"], r["lon"], "River gauge", "gauge"] for r in rivers if km((lat, lon), (r["lat"], r["lon"])) < 330],
        "noStation": "Forecast for now." if "station" in p else f"Forecast for now. There is no public weather station at {name}.",
        "warnUrl": warning_url(p), "warnName": "Environment Canada" if ca else "the National Weather Service",
    }
    if "station" in p:
        data["station"] = p["station"]
    if sea:
        data["wave"] = p["sea"]["wave"]
        t = p["tide"]
        data["tide"] = {**{q: t[q] for q in ("service", "code", "name", "mean", "gauge") if q in t}, **({"id": t["id"]} if "id" in t else {}), "url": tide_url(t)}
    if marine:
        data["marine"] = {**marine, "url": marine_url(marine)}
    if rivers:
        data["rivers"] = [{"id": r["id"], "name": r["name"], "url": river_url(r)} for r in rivers]
    if cams:
        data["webcams"] = {**cams, "url": webcam_url(cams)}
    where = f"{other}, {p['region']}" if other else first(p["region"])
    jump = [("#now", "Now"), ("#hours", "48 hours"), ("#days10", "Ten days")] + ([("#sea", "Sea level")] if sea else []) + ([("#river", "River")] if rivers else []) + ([("#cams", "Webcams")] if cams else []) + [("#season", "Season"), ("#sources", "Sources")]
    title = f"{name}: {'ice, ' if sea else ''}weather and {'sea level' if sea else 'river level' if rivers else 'satellite images'} today"
    text = f"{name}{', ' + other if other else ''}: radar images of the ice, weather forecast hour by hour, {'sea level, ' if sea else ''}{'river level, ' if rivers else ''}{'webcams, ' if cams else ''}warnings and how unusual the season is. Alfred Wegener Institute."

    sea_html = f"""
<section class="sec" id="sea">
  <div class="lead"><h2>How high is the sea?</h2><p>Tide and storm surge together, against the yearly mean.</p>
    <details class="how"><summary>Where this comes from</summary><p>Blue: TOPAZ6, the Arctic Ocean model of the Copernicus Marine Service. Grey: the storm surge model of Environment Canada. Both are forecasts and can differ by a decimetre or two.{f" Black: what the gauge at {escape(p['tide']['name'])} measures." if p['tide']['gauge'] else ' There is no public gauge here, so nobody checks them against the real water.'}</p><p>Zero is the mean of the last twelve months{f", which the model takes {p['sea']['topaz']['km']:.0f} km from here, at its nearest cell of open sea" if p['sea']['topaz']['km'] > 15 else ''}. Tides are small on this coast, so most of the movement is wind pushing water against the land or away from it.</p></details></div>
  <div class="body"><dl class="figs" id="sea-figs"></dl><div id="sea-chart"><p class="fine">Loading</p></div>{'<div id="marine" class="stack"></div>' if marine else ''}</div>
</section>""" if sea else ""
    river_html = f"""
<section class="sec" id="river">
  <div class="lead"><h2>How high is the river?</h2><p>{'Two gauges' if len(rivers) > 1 else 'One gauge'} of the Water Survey of Canada.</p>
    <details class="how"><summary>How to read this</summary><p>The level is counted from a zero that was set when the gauge was built, not from the river bed or the sea. What matters is the change and the comparison with other years.</p><p>The pale band is the highest and lowest level on each date in earlier years, the darker one the middle half. The peak in late May and June is the break-up of the ice.</p><p>Single wrong readings are left out, and so are years that were counted from another zero.</p></details></div>
  <div class="body">{''.join(f'<div class="river" id="river-{r["id"]}"><h3>{escape(r["name"])} <a href="{river_url(r)}">Station {r["id"]}</a></h3><dl class="figs"></dl><div class="river-month"><p class="fine">Loading</p></div><div class="river-year"></div></div>' for r in rivers)}</div>
</section>""" if rivers else ""
    cams_html = f"""
<section class="sec" id="cams">
  <div class="lead"><h2>What it looks like</h2><p>Webcams at {escape(cams['place'])}, run by the US aviation authority FAA. A click opens the original.</p><p class="fine" id="cam-off"></p></div>
  <div class="body"><div class="step" id="cam-step"><button type="button" id="cam-old" aria-label="One hour earlier"><svg viewBox="0 0 15 15"><path d="M12 0v15L2 7.5z"/></svg></button><p id="cam-time" aria-live="polite">Loading</p><button type="button" id="cam-new" aria-label="One hour later" disabled><svg viewBox="0 0 15 15"><path d="M3 0v15l10-7.5z"/></svg></button></div><div class="cams" id="cam-row"></div></div>
</section>""" if cams else ""

    return head(title, text, "../", v) + f"""
<body>
{bar("../", k, name, jump)}

<main>
<section class="cover">
  <div class="title">{STAR}<h1>{escape(name)}</h1><p>{escape(where)}<br>{dms(lat, 'N', 'S')}, {dms(lon, 'E', 'W')}</p>{ADD}</div>
  <div class="bulletin"><dl id="bulletin"></dl><p class="fine" id="written">Loading the forecast</p></div>
</section>

<section class="sheet" id="now">
  <div class="mapframe">
    <div id="mapbox" aria-label="Map with satellite images"></div>
    <svg class="neat" aria-hidden="true"></svg>
    {ZOOM}
  </div>
  <aside class="panel now" aria-label="Now">
    <h2>Now <span id="now-time"></span></h2>
    <div class="big"><b id="now-temp">–</b><p id="now-sky"></p></div>
    <p class="src" id="now-src"></p>
    <dl class="facts" id="now-facts"></dl>
    <ul class="lines"><li id="now-warn">Looking up weather warnings</li><li><a href="{windy_url(lat, lon, 8)}" target="_blank" rel="noopener">Moving wind map on Windy</a></li></ul>
  </aside>
  {layers([("radar", "Radar"), ("night", "Night camera"), ("colour", "Colour"), ("sharp", "Colour, sharp"), ("snow", "Snow cover")], "radar", '<p class="later" id="later"></p>')}
</section>

<section class="strip" aria-label="Ten days">
  <header><h2>The next ten days</h2><div class="seg" id="strip-mode"><button type="button" data-m="temp" aria-pressed="true">Temperature</button><button type="button" data-m="wind" aria-pressed="false">Wind</button><button type="button" data-m="prec" aria-pressed="false">Snow and rain</button></div><p class="said" id="day-said"></p></header>
  <div class="days" id="days"></div>
  <p class="cap" id="strip-unit"></p>
</section>

<section class="sec" id="hours">
  <div class="lead"><h2>The next 48 hours</h2><p>Hour by hour. Where the grey band is wide, the weather models disagree.</p>
    <details class="how"><summary>How to read this</summary><p>The line is Environment Canada's GEM model, the one behind the official Canadian forecasts. The grey band spans six models from six weather services.</p><p>Arrows show where the wind blows to. The strip along the bottom is daylight: black is night, grey is twilight, white is day.</p><p>Fog risk is worked out from the forecast visibility.</p></details></div>
  <div class="body"><dl class="figs" id="h48-figs"></dl><div id="h48-chart"></div>
    <details class="how"><summary>The same as a table</summary><div class="scroll"><table class="list nums" id="h48-table"></table></div></details></div>
</section>

<section class="sec" id="days10">
  <div class="lead"><h2>Ten days in detail</h2><p>The further ahead, the less certain. A wide band means nothing is settled yet.</p>
    <details class="how"><summary>How far to trust it</summary><p>Days one to three are usually reliable. After about day six, read the charts as a trend: colder or milder, windier or calmer.</p><p>Click a title to fold a chart away.</p></details></div>
  <div class="body"><div id="d10-chart"></div></div>
</section>
{sea_html}{river_html}{cams_html}

<section class="sec" id="season">
  <div class="lead"><h2>Is this normal?</h2><p>This winter and last summer against every year since 1991.</p>
    <details class="how"><summary>What a degree-day is</summary><p>A day at −20 °C counts as 20 degree-days of frost, a day at +5 °C as 5 degree-days of thaw. Added up, frost tells how much cold the ice and ground have taken, thaw how much warmth reached the permafrost.</p><p>Pale band: all winters. Darker band: the middle half of them.</p></details></div>
  <div class="body two"><figure><h3>Frost since 1 September</h3><p class="say" id="frost-say"></p><div id="frost"></div></figure><figure><h3>Warmth of each summer</h3><p class="say" id="thaw-say"></p><div id="thaw"></div><p class="fine" id="thaw-read">&nbsp;</p></figure></div>
</section>

<section class="sec" id="sources">
  <div class="lead"><h2>Sources</h2><p>Everything on this page is public data.</p></div>
  <div class="body"><details class="how" id="source-list" open><summary>All sources and links</summary>{sources(k)}</details></div>
</section>
</main>

{foot(data, "place", "../", v)}"""


# ---------------------------------------------------------------- app files
SW = """/* Opens the last copy of the page when there is no connection. Always asks the network first, so a reload shows the newest.
   Written by scripts/build_pages.py. */
const CACHE = 'alfred-3';
const keyOf = url => { const u = new URL(url); return u.origin === location.origin ? u.origin + u.pathname : url; };
self.addEventListener('install', () => self.skipWaiting());
/* on the first visit the page sends the list of its files, so that a copy is kept from the start */
self.addEventListener('message', e => e.waitUntil(caches.open(CACHE).then(s => Promise.allSettled(e.data.map(async n => { const r = await fetch(n); if (r.ok) await s.put(keyOf(n), r); })))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(l => Promise.all(l.filter(k => k.startsWith('alfred') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), own = u.origin === location.origin, lib = u.host === 'unpkg.com';
  if (e.request.method !== 'GET' || !(own || lib)) return;
  const key = keyOf(e.request.url);
  /* Pages and data: ask the server each time whether there is anything newer. Files with a version never change.
     A new request is made, because browsers do not let the request for a page itself be altered. */
  const ask = own && !u.searchParams.has('v') ? new Request(u.href, { cache: 'no-cache', redirect: e.request.mode === 'navigate' ? 'manual' : 'follow' }) : e.request;
  e.respondWith(fetch(ask).then(r => { if (r.ok) { const c = r.clone(); e.waitUntil(caches.open(CACHE).then(s => s.put(key, c))); } return r; }, () => caches.match(key).then(r => r || Response.error())));
});
"""


def manifest(name, short, text, scope="../"):
    icon = {"src": "alfred-logo.png", "sizes": "512x512", "type": "image/png", "purpose": "any"}
    cut = {"src": f"{'' if scope == './' else '../'}assets/icon-round.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}      # Android cuts icons to a circle
    return json.dumps({"name": name, "short_name": short, "description": text, "start_url": "./", "scope": scope, "display": "standalone",
                       "background_color": "#ffffff", "theme_color": "#00abe8", "icons": [icon, cut]}, ensure_ascii=False, indent=2) + "\n"


def write(folder, html, man):
    for f, s in (("index.html", html), ("manifest.json", man), ("sw.js", SW)):
        (folder / f).write_text(s, encoding="utf-8", newline="\n")
    print(folder.relative_to(ROOT).as_posix(), len(html) // 1024, "kB")


if __name__ == "__main__":
    which = sys.argv[1:] or ["front", *PLACES]
    if "front" in which:
        write(DOCS, front(), manifest("ALFRED, the western Arctic coast", "ALFRED", "Ice, weather and sea level on the western Arctic coast", "./"))
        logo = DOCS / "alfred-logo.png"
        if not logo.exists():
            logo.write_bytes((DOCS / "herschel" / "alfred-logo.png").read_bytes())
    for s in which:
        if s != "front":
            q = PLACES[s]
            write(DOCS / s, page(s), manifest(f"{q['name']}, ALFRED", q["name"], f"Ice, weather and water at {q['name']}"))
