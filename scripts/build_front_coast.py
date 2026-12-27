"""Coastline for the map of all places on the front page: docs/data/coast.json

    py scripts/build_front_coast.py

Same source and format as scripts/build_coast.py, but for the whole region and much coarser.
"""
import json
from pathlib import Path

import shapefile
from pyproj import CRS, Transformer
from shapely import make_valid
from shapely.geometry import box, shape
from shapely.ops import transform, unary_union

from build_coast import LAND, ROOT, polygons

BOX = (-171, 64.5, -104, 75.6)          # west, south, east, north: a little more than the map can show
TOL, MIN, SCALE = 550, 6_000_000, 1000  # metres, square metres, steps per degree

m = CRS.from_proj4("+proj=laea +lat_0=70 +lon_0=-137 +datum=WGS84 +units=m")
to_m = Transformer.from_crs("EPSG:4326", m, always_xy=True).transform
to_ll = Transformer.from_crs(m, "EPSG:4326", always_xy=True).transform
frame, parts = box(*BOX), []
with shapefile.Reader(str(LAND)) as sf:
    for s in sf.iterShapes(bbox=BOX):
        g = shape(s.__geo_interface__)
        g = (g if g.is_valid else make_valid(g)).intersection(frame)
        for p in polygons(g):
            q = transform(to_m, p)
            if q.area > MIN / 8:
                parts.append(q if q.is_valid else q.buffer(0))
land = unary_union([p.buffer(60) for p in parts]).simplify(TOL)
rings, points = [], 0
for p in polygons(land):
    if p.area < MIN:
        continue
    for r in [p.exterior, *[i for i in p.interiors if abs(__import__("shapely").Polygon(i).area) > MIN * 4]]:
        q, last = [], None
        for x, y in r.coords:
            a, b = to_ll(x, y)
            v = (round(a * SCALE), round(b * SCALE))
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
out = ROOT / "docs" / "data" / "coast.json"
out.write_text(json.dumps({"scale": SCALE, "rings": rings}, separators=(",", ":")), encoding="utf-8")
print(len(rings), "rings,", points, "points,", out.stat().st_size // 1024, "kB")
