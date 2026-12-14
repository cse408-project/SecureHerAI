"""Rebuild the privacy-filtered Bangladesh district file. Requires requests."""
from pathlib import Path
from datetime import date, timedelta
import csv
import re
import json
from urllib.parse import urlsplit

import collections
import hashlib
import io
import zipfile
import xml.etree.ElementTree as ET

def source():
    import requests
    url = "https://data.mendeley.com/public-api/zip/7pmk97ffcs/download/1"
    response = requests.get(url, timeout=60)
    response.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        path = next(name for name in archive.namelist() if name.endswith(".xlsx"))
        data = archive.read(path)
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError("Source workbook changed. Review before importing.")
    with zipfile.ZipFile(io.BytesIO(data)) as workbook:
        strings = ["".join(si.itertext()) for si in ET.fromstring(workbook.read("xl/sharedStrings.xml"))]
        sheet = ET.fromstring(workbook.read("xl/worksheets/sheet1.xml"))
    for row in sheet.iterfind(".//{*}row"):
        out = [""] * 18
        for cell in row.findall("{*}c"):
            value = cell.findtext("{*}v", "")
            column = ord(cell.attrib["r"][0]) - 65
            if value and column in (0, 1, 13, 15, 17):
                out[column] = strings[int(value)] if cell.get("t") == "s" else value
        if any(out):
            yield out


SHA256 = "5b133c03be68a1fa431dc25b7809324dc38725d80b475796feedc6e5876bedba"
ALIAS = {
    "Barisal":"Barishal","Bogra":"Bogura","Comilla":"Cumilla","Cox Bazar":"Cox's Bazar",
    "Cox\u2019s Bazar":"Cox's Bazar","Jaipurhat":"Joypurhat","Jhalokathi":"Jhalakathi",
    "Moulvi Bazar":"Moulvibazar"
}
MIN_COUNT = 5
OUTPUT = Path(__file__).resolve().parents[1]/"secureherai-api/src/main/resources/historical"

def aggregate(rows):
    counts = collections.Counter()
    stats = collections.Counter()
    seen = set()
    for row in rows:
        stats["source_rows"] += 1
        district = row[13].strip()
        district = ALIAS.get(district, district)
        if district in {"Camilla","Jamalpu","Kishoregan","Ranpur"} or not re.fullmatch("[A-Za-z ']+", district):
            stats["uncertain_district"] += 1
            continue
        try:
            day = date(1899,12,30) + timedelta(days=int(float(row[15])))
            year = int(float(row[0]))
        except (ValueError, OverflowError):
            stats["invalid_date"] += 1
            continue
        if day.year != year or not 2020 <= year <= 2024:
            stats["inconsistent_year"] += 1
            continue
        # Many links identify only the news outlet. Never collapse by domain alone.
        keys = {("day",district,day)}
        title = " ".join(row[1].casefold().split())
        if title:
            keys.add(("headline",title))
        url = urlsplit(row[17].strip())
        if url.hostname and len(url.path.strip("/")) > 10:
            keys.add(("article",url.hostname,url.path.rstrip("/")))
        duplicate = not keys.isdisjoint(seen)
        seen.update(keys)
        if duplicate:
            stats["possible_duplicates"] += 1
            continue
        period = "2020-2022" if year <= 2022 else "2023-2024"
        counts[district,period] += 1
    result = []
    for (district,period),count in sorted(counts.items()):
        if count < MIN_COUNT:
            stats["suppressed_rows"] += count
            continue
        result.append((district,period,count))
        stats["included_rows"] += count
    stats["groups"] = len(result)
    stats["districts"] = len({r[0] for r in result})
    return result,dict(stats)

if __name__ == "__main__":
    rows = source()
    header = next(rows)
    if header[13].strip() != "District" or header[15] != "Incident Date":
        raise ValueError("Unexpected columns")
    result,stats = aggregate(rows)
    if stats["source_rows"] != 883 or not result:
        raise ValueError("Review source count")
    OUTPUT.mkdir(exist_ok=True)
    with (OUTPUT/"districts.csv").open("w", newline="", encoding="utf8") as out:
        writer = csv.writer(out,lineterminator="\n")
        writer.writerow(("district","period","records"))
        writer.writerows(result)
    manifest = dict(doi="10.17632/7pmk97ffcs.1",version=1,source_sha256=SHA256,
                    license="CC BY 4.0",published="2025-11-27",minimum_cell=MIN_COUNT,**stats)
    (OUTPUT/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n",encoding="utf8")
    print(stats)
