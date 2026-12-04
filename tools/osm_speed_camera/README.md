# OSM speed-camera snapshot

Extract `highway=speed_camera` nodes from a Taiwan OSM PBF. Data is © OpenStreetMap contributors, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/); source and licence must be displayed in the consumer. Node tags are community-maintained and may be stale or incomplete. This snapshot does not include enforcement relations or claim that nodes are fixed/mobile or currently enforcing. Unknown direction and speed remain unknown. The geographic bounding box is broad enough to include nearby areas, so it is not an administrative-boundary filter.

The extraction is a manual operator workflow, not an automated daily update. Set the data date to the OSM source snapshot date, not the build time. The app update action fetches the latest published catalog; it does not itself refresh the OSM source file. Save the existing KV catalog as OLD.json before subsequent updates so a matching previous version remains available, and verify the latest file and resulting counts before publishing.

```sh
python -m pip install osmium==4.3.2
python tools/osm_speed_camera/extract.py --pbf taiwan.osm.pbf --output points.json
node tools/osm_speed_camera/build_catalog.mjs points.json catalog.json 2026-12-03T00:00:00Z [OLD.json]
```

Do not commit the PBF, deployment secrets, or generated production KV data. Update only the independent `osm-camera:catalog:v1` key and retain the other camera catalogs.
