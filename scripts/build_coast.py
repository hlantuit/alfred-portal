"""Coastline for the map on each dashboard: docs/<site>/coast.json

Run by hand when a site is added or moved (needs pyshp, shapely, pyproj):

    py scripts/build_coast.py herschel
    py scripts/build_coast.py all

Source: data/osm_land_arctic (land polygons, (c) OpenStreetMap contributors).
Fine detail close to the site, coarser further away, so the file stays small enough for a slow connection.
Format: {"scale": 1e4, "rings": [[lon0, lat0, dlon, dlat, ...], ...]} with whole numbers, each step relative
to the previous point. Ring edges created by cutting the map area are not coast; the page keeps the map inside that frame.
"""
import json
import math
import sys
from pathlib import Path

import shapefile
from pyproj import CRS, Transformer
from shapely import make_valid
from shapely.geometry import Point, box, shape
from shapely.ops import transform, unary_union

ROOT = Path(__file__).resolve().parent.parent
PLACES = json.loads((ROOT / "data" / "places.json").read_text(encoding="utf-8"))["places"]
LAND = ROOT / "data" / "osm_land_arctic" / "osm_land_arctic.shp"
HALF_KM = 260           # half-width of the area kept around the site
NEAR_KM = 45            # fine detail within this distance
TOL_NEAR, TOL_FAR = 12, 160          # metres
MIN_NEAR, MIN_FAR = 1500, 250_000    # smallest island kept, square metres
SCALE = 10_000


def polygons(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "Polygon":
        return [geom]
    return [p for g in getattr(geom, "geoms", []) for p in polygons(g)]


def build(site):
    lat, lon = PLACES[site]["lat"], PLACES[site]["lon"]
    aeqd = CRS.from_proj4(f"+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m")
    to_m = Transformer.from_crs("EPSG:4326", aeqd, always_xy=True).transform
    to_ll = Transformer.from_crs(aeqd, "EPSG:4326", always_xy=True).transform
    h = HALF_KM * 1000
    dlat, dlon = h / 111_000, h / (111_000 * math.cos(math.radians(lat)))
    bbox = (lon - dlon * 1.15, lat - dlat, lon + dlon * 1.15, lat + dlat)

    frame = box(-h, -h, h, h)
    parts = []
    with shapefile.Reader(str(LAND)) as sf:
        for s in sf.iterShapes(bbox=bbox):
            g = transform(to_m, shape(s.__geo_interface__))
            g = (g if g.is_valid else make_valid(g)).intersection(frame)
            parts += polygons(g)
    land = unary_union(parts)

    near = Point(0, 0).buffer(NEAR_KM * 1000, 64)
    fine = [p for p in polygons(land.simplify(TOL_NEAR)) if p.area > MIN_NEAR]
    coarse = [p for p in polygons(land.simplify(TOL_FAR)) if p.area > MIN_FAR]
    merged = unary_union([unary_union(fine).intersection(near).buffer(0.5),
                          unary_union(coarse).difference(near).buffer(0.5)])

    rings, points = [], 0
    for p in polygons(merged):
        for r in [p.exterior, *p.interiors]:
            if r.length < 150:
                continue
            xy = [to_ll(x, y) for x, y in r.coords]
            q, last = [], None
            for x, y in xy:
                v = (round(x * SCALE), round(y * SCALE))
                if v != last:
                    q.append(v)
                    last = v
            if len(q) < 4:
                continue
            flat = [*q[0]]
            for a, b in zip(q, q[1:]):
                flat += [b[0] - a[0], b[1] - a[1]]
            rings.append(flat)
            points += len(q)
    corners = [to_ll(-h, -h), to_ll(h, -h), to_ll(h, h), to_ll(-h, h)]
    out = ROOT / "docs" / site / "coast.json"
    out.write_text(json.dumps({"scale": SCALE, "half_km": HALF_KM,
                               "frame": [[round(a, 4), round(b, 4)] for a, b in corners],
                               "rings": rings}, separators=(",", ":")), encoding="utf-8")
    print(f"{site}: {len(rings)} rings, {points} points, {out.stat().st_size // 1024} kB")


if __name__ == "__main__":
    which = sys.argv[1:] or ["all"]
    for s in PLACES if which == ["all"] else which:
        build(s)
