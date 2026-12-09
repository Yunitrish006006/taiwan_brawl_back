import { readFile, writeFile } from 'node:fs/promises';
import { hashPoints } from '../../src/speed_camera/snapshots.js';
import { validOsmSnapshot } from '../../src/speed_camera/osm_catalog.js';

const [pointsPath, outputPath, dataAsOf, previousPath] = process.argv.slice(2);
if (!pointsPath || !outputPath || !Number.isFinite(Date.parse(dataAsOf))) throw new Error('usage: node build_catalog.mjs POINTS.json OUTPUT.json SOURCE_DATE_ISO [OLD_CATALOG.json]');
const points = JSON.parse(await readFile(pointsPath, 'utf8'));
const old = previousPath ? JSON.parse(await readFile(previousPath, 'utf8')).current : null;
if (old && (!validOsmSnapshot(old) || await hashPoints(old.points) !== old.contentSha256)) throw new Error('invalid old catalog');
if (old && points.length < old.points.length * .8) throw new Error('OSM source record count dropped');
const current = { schemaVersion: 1, source: 'OSM-SPEED-CAMERA', sourceUrl: 'https://www.openstreetmap.org/copyright',
  generatedAt: new Date().toISOString(), dataAsOf, recordCount: points.length, points, contentSha256: await hashPoints(points) };
if (!validOsmSnapshot(current)) throw new Error('invalid OSM snapshot');
await writeFile(outputPath, JSON.stringify({ format: 1, current, previous: old }));
console.log(`Prepared ${current.recordCount} OSM nodes`);
