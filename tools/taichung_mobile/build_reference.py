#!/usr/bin/env python3
"""Build reviewable approximate references from the audited official/OSM join."""
import argparse
import csv
import json
import math
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--audit', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
with args.audit.open(encoding='utf-8-sig', newline='') as file:
    rows = list(csv.DictReader(file))
references = []
for row in rows:
    limit = row['published_speed_limit'].strip()
    if not limit.isdigit() or not 10 <= int(limit) <= 130:
        continue
    if row['status'] == 'unique_house_reference':
        lat, lon = float(row['candidate_latitude']), float(row['candidate_longitude'])
        kind = 'government_house_reference'
    elif row['osm_status'] == 'one_cluster_review_district' and row['gis_announced_district_distance_m']:
        points = []
        for entry in row['osm_candidates'].split('|'):
            node, coords = entry.split(':')
            lat, lon = map(float, coords.split(','))
            points.append((lat, lon, int(node)))
        # Use an actual shared road node nearest the cluster centroid, not an
        # invented point. It remains only a junction reference.
        mean_lat = sum(p[0] for p in points) / len(points)
        mean_lon = sum(p[1] for p in points) / len(points)
        lat, lon, _ = min(points, key=lambda p: (math.hypot((p[0]-mean_lat)*111000, (p[1]-mean_lon)*101500), p[2]))
        kind = 'osm_intersection_reference'
    else:
        continue
    references.append({'district': row['district'], 'address': row['published_location'],
                       'direction': row['published_direction'], 'speed': limit,
                       'latitude': lat, 'longitude': lon, 'coordinateSource': kind})
references.sort(key=lambda p: (p['district'], p['address'], p['direction'], p['speed']))
keys = {(p['district'], p['address'], p['direction'], p['speed']) for p in references}
if len(keys) != len(references):
    raise SystemExit('duplicate announcement key')
args.output.write_text('export default '+json.dumps(references, ensure_ascii=False, separators=(',', ':'))+';\n', encoding='utf-8')
print(f'{len(references)} approximate references')
