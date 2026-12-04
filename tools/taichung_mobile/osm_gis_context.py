#!/usr/bin/env python3
"""Find nearby official GIS house numbers as district context, not a boundary test."""
import argparse
import csv
import math
from collections import defaultdict
from pathlib import Path

DISTRICTS = ['中區','東區','南區','西區','北區','西屯區','南屯區','北屯區','豐原區','東勢區','大甲區','清水區','沙鹿區','梧棲區','后里區','神岡區','潭子區','大雅區','新社區','石岡區','外埔區','大安區','烏日區','大肚區','龍井區','霧峰區','太平區','大里區','和平區']
CODES = {name: f'66{i:03}00' for i, name in enumerate(DISTRICTS, 1)}
CELL = .004
RADIUS = 300


def cell(lat, lon):
    return math.floor(lat / CELL), math.floor(lon / CELL)


def find_context(rows, addresses):
    grid = defaultdict(list)
    best = {}
    for i, row in enumerate(rows):
        if not row.get('osm_candidates'):
            continue
        for part in row['osm_candidates'].split('|'):
            _, coordinate = part.split(':')
            lat, lon = (float(value) for value in coordinate.split(','))
            grid[cell(lat, lon)].append((i, lat, lon))
    for addr in addresses:
        try:
            lat = float(addr['WGS84緯度'])
            lon = float(addr['WGS84經度'])
        except ValueError:
            continue
        code = addr['鄉鎮市區代碼'].strip()
        y, x = cell(lat, lon)
        for yy in range(y - 1, y + 2):
            for xx in range(x - 1, x + 2):
                for i, nlat, nlon in grid.get((yy, xx), ()):
                    d = math.hypot((lat - nlat) * 111000, (lon - nlon) * 101500)
                    if d <= RADIUS:
                        key = (i, code)
                        best[key] = min(best.get(key, RADIUS + 1), d)
    for i, row in enumerate(rows):
        values = sorted((round(dist, 1), code) for (index, code), dist in best.items() if index == i)
        matching = best.get((i, CODES.get(row['district'])))
        row['gis_nearest_district_code'] = values[0][1] if values else ''
        row['gis_nearest_house_distance_m'] = values[0][0] if values else ''
        row['gis_announced_district_distance_m'] = round(matching, 1) if matching is not None else ''
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--candidates', type=Path, required=True)
    parser.add_argument('--gis', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    with args.candidates.open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    with args.gis.open(encoding='utf-8-sig', newline='') as f:
        find_context(rows, csv.DictReader(f))
    with args.output.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)
    candidates = [r for r in rows if r.get('osm_candidates')]
    print(f'{len(candidates)} candidate rows; {sum(r["gis_announced_district_distance_m"] != "" for r in candidates)} have an announced-district GIS house within {RADIUS} m')


if __name__ == '__main__':
    main()
