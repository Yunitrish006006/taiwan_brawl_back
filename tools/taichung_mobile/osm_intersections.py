#!/usr/bin/env python3
"""Find conservative, review-only OSM road-junction references for police rows."""
import argparse
import csv
import math
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

import osmium

ROAD = r'[^與近、/()（）]+?(?:大道|路|街)(?:[一二三四五六七八九十0-9]+段)?'
PAIR = re.compile(rf'^({ROAD})(?:與|近|、)({ROAD})(?:路口|口|$)')


def normalize(value):
    return unicodedata.normalize('NFKC', value).replace('臺', '台').replace(' ', '')


def roads(address):
    address = normalize(address).split('(')[0]
    # Multiple roads and ranges need manual interpretation.
    if any(c in address for c in '/至~～'):
        return None
    match = PAIR.match(address)
    if not match or match.group(1) == match.group(2):
        return None
    return match.group(1), match.group(2)


def distance(a, b):
    return math.hypot((a[0] - b[0]) * 111_000, (a[1] - b[1]) * 101_500)


class RoadNodes(osmium.SimpleHandler):
    def __init__(self, targets):
        super().__init__()
        self.targets = targets
        self.by_road = defaultdict(dict)

    def way(self, way):
        if 'highway' not in way.tags:
            return
        names = set()
        for key in ('name', 'name:zh', 'alt_name'):
            for name in way.tags.get(key, '').split(';'):
                if normalize(name) in self.targets:
                    names.add(normalize(name))
        if not names:
            return
        for node in way.nodes:
            if not node.location.valid():
                continue
            lat, lon = node.location.lat, node.location.lon
            if not (23.8 < lat < 24.6 and 120.3 < lon < 121.5):
                continue
            for name in names:
                self.by_road[name][node.ref] = (lat, lon)


def clusters(points, radius=80):
    # Connected components of nearby junction nodes; no fabricated midpoint.
    remaining = sorted(points)
    groups = []
    while remaining:
        group = [remaining.pop(0)]
        changed = True
        while changed:
            changed = False
            for point in remaining[:]:
                if any(distance(point, member) <= radius for member in group):
                    group.append(point)
                    remaining.remove(point)
                    changed = True
        groups.append(group)
    return groups


def audit(rows, index):
    output = []
    for row in rows:
        result = dict(row)
        pair = roads(row['published_location']) if row['status'] != 'unique_house_reference' else None
        result.update(osm_road_a='', osm_road_b='', osm_status='not_checked',
                      osm_cluster_count='', osm_max_span_m='', osm_candidates='')
        if pair:
            a, b = pair
            result['osm_road_a'], result['osm_road_b'] = a, b
            left, right = index.get(a, {}), index.get(b, {})
            shared = set(left) & set(right)
            groups = clusters([left[node] for node in shared])
            if not groups:
                result['osm_status'] = 'no_shared_node'
            else:
                result['osm_status'] = 'one_cluster_review_district' if len(groups) == 1 else 'multiple_clusters_review'
                result['osm_cluster_count'] = len(groups)
                result['osm_max_span_m'] = round(max(distance(a, b) for a in (left[node] for node in shared)
                                                       for b in (left[node] for node in shared)), 1)
                # Every shared node is retained, with stable node provenance.
                result['osm_candidates'] = '|'.join(
                    f'{node}:{left[node][0]:.7f},{left[node][1]:.7f}' for node in sorted(shared))
        output.append(result)
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--audit', type=Path, required=True)
    parser.add_argument('--pbf', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    with args.audit.open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    targets = {name for row in rows if row['status'] != 'unique_house_reference'
               for name in (roads(row['published_location']) or ())}
    handler = RoadNodes(targets)
    handler.apply_file(str(args.pbf), locations=True)
    result = audit(rows, handler.by_road)
    with args.output.open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=result[0].keys())
        writer.writeheader()
        writer.writerows(result)
    from collections import Counter
    print(dict(Counter(row['osm_status'] for row in result)))


if __name__ == '__main__':
    main()
