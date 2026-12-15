"""Rebuild the small GeoNames sample. Usage: python anchors.py path/to/BD.zip"""
from collections import defaultdict, Counter
import csv
import json
import random
import sys
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).parent
SHAPES = json.loads((HERE.parent / "secureherai-app/assets/districts.json").read_text("utf8"))


def inside(ring, x, y):
    hit = False
    a, b = ring[-1]
    for c, d in ring:
        if (b > y) != (d > y) and x < (a-c)*(y-d)/(b-d)+c:
            hit = not hit
        a, b = c, d
    return hit


def district(x, y):
    for name, (west, south, east, north), polygon in bounds:
        if west <= x <= east and south <= y <= north and inside(polygon[0], x, y):
            if not any(inside(hole, x, y) for hole in polygon[1:]):
                return name


bounds = []
for name, polygons in SHAPES.items():
    for polygon in polygons:
        xs, ys = zip(*polygon[0])
        bounds.append((name, (min(xs), min(ys), max(xs), max(ys)), polygon))

if __name__ == "__main__":
    with ZipFile(sys.argv[1]) as source:
        rows = (line.decode().split("\t") for line in source.open("BD.txt"))
        candidates = defaultdict(list)
        for row in rows:
            if row[7] not in {"PPL", "PPLX", "PPLC", "PPLA", "PPLA2", "MKT", "RSTN"}:
                continue
            y, x = float(row[4]), float(row[5])
            if name := district(x, y):
                candidates[name].append((int(row[14]), row[2], x, y, row[7]))

    weights = Counter()
    with (HERE.parent / "secureherai-api/src/main/resources/historical/districts.csv").open() as data:
        for row in csv.DictReader(data):
            weights[row["district"]] += int(row["records"])
    result = {}
    for name in sorted(SHAPES):
        rows = candidates[name]
        rng = random.Random(name)
        rng.shuffle(rows)
        main = max(rows, key=lambda r: (r[4] in {"PPLC","PPLA","PPLA2"}, r[0]))
        selected = [main]
        for row in sorted(rows, key=lambda r: (r[4] in {"MKT","RSTN"}, r[0]), reverse=True):
            if all((row[2]-x)**2+(row[3]-y)**2 > 0.025**2 for _, _, x, y, _ in selected):
                selected.append(row)
            if len(selected) == 7:
                break
        result[name] = {"records":weights[name],"places":[[label,x,y] for _, label,x,y,_ in selected]}
    assert len(result) == 64 and sum(s["records"] for s in result.values()) == 705
    (HERE / "anchors.json").write_text(json.dumps(result, ensure_ascii=False,indent=1)+"\n", encoding="utf8")
