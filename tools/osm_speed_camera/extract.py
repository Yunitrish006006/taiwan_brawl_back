#!/usr/bin/env python3
"""Extract Taiwanese speed-camera nodes from an OSM PBF for review/publication."""
import argparse
import json
import re
from pathlib import Path
import osmium

class Cameras(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.points = []

    def node(self, node):
        if node.tags.get('highway') != 'speed_camera' or not node.location.valid():
            return
        lat, lon = node.location.lat, node.location.lon
        if not (21.7 < lat < 26.5 and 118 < lon < 122.5):
            return
        raw = node.tags.get('maxspeed', '')
        limit = int(raw) if re.fullmatch(r'\d+', raw) and 10 <= int(raw) <= 130 else None
        # OSM direction can be relative to a way, compass or numerical. Do not
        # reinterpret it without the relevant road orientation.
        direction = {'N': '往北', 'S': '往南', 'E': '往東', 'W': '往西'}.get(node.tags.get('direction', ''), '')
        address = (node.tags.get('name:zh') or node.tags.get('name') or f'OSM 測速點 {node.id}').strip()
        self.points.append({'id': f'osm:{node.id}', 'latitude': lat, 'longitude': lon,
                            'address': address, 'directionRaw': direction, 'speedLimitKmh': limit})

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--pbf', required=True, type=Path)
parser.add_argument('--output', required=True, type=Path)
args = parser.parse_args()
handler = Cameras()
handler.apply_file(str(args.pbf))
handler.points.sort(key=lambda p: p['id'])
if not handler.points:
    raise SystemExit('no speed-camera nodes found')
args.output.write_text(json.dumps(handler.points, ensure_ascii=False, separators=(',', ':')), encoding='utf8')
print(f'{len(handler.points)} camera nodes; {sum(bool(x["directionRaw"]) for x in handler.points)} with explicit compass direction')
