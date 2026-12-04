import tempfile
import unittest
from pathlib import Path

from osm_intersections import RoadNodes, audit, clusters, roads


class IntersectionTest(unittest.TestCase):
    def test_conservative_address_parsing(self):
        self.assertEqual(roads('臺灣大道二段近中興街口(慢車道)'), ('台灣大道二段', '中興街'))
        self.assertEqual(roads('中清路一段與漢口路四段路口'), ('中清路一段', '漢口路四段'))
        self.assertIsNone(roads('進化北路與中清路/忠明路口'))
        self.assertIsNone(roads('向上路五段過五權西路往市區900公尺'))
        self.assertIsNone(roads('測試路123號'))

    def test_only_shared_nodes_are_candidates_and_ambiguity_is_explicit(self):
        row = {'status': 'no_exact_house_address', 'published_location': '中清路一段與漢口路四段路口'}
        idx = {
            '中清路一段': {10: (24.1, 120.6), 20: (24.2, 120.7), 30: (24.3, 120.8)},
            '漢口路四段': {10: (24.1, 120.6), 20: (24.2, 120.7), 40: (24.3, 120.8)},
        }
        result = audit([row], idx)[0]
        self.assertEqual(result['osm_status'], 'multiple_clusters_review')
        self.assertIn('10:24.1000000,120.6000000', result['osm_candidates'])
        self.assertNotIn('30:', result['osm_candidates'])
        idx['漢口路四段'].pop(20)
        self.assertEqual(audit([row], idx)[0]['osm_status'], 'one_cluster_review_district')
        idx['漢口路四段'].pop(10)
        self.assertEqual(audit([row], idx)[0]['osm_status'], 'no_shared_node')

    def test_osm_way_shared_node_read_from_file(self):
        xml = """<osm version="0.6"><node id="1" lat="24.1" lon="120.6"/>
        <node id="2" lat="24.1001" lon="120.6"/><node id="3" lat="24.1" lon="120.6001"/>
        <way id="11"><nd ref="1"/><nd ref="2"/><tag k="highway" v="residential"/><tag k="name" v="中清路一段"/></way>
        <way id="12"><nd ref="1"/><nd ref="3"/><tag k="highway" v="residential"/><tag k="name" v="漢口路四段"/></way></osm>"""
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'roads.osm'
            path.write_text(xml, encoding='utf8')
            index = RoadNodes({'中清路一段', '漢口路四段'})
            index.apply_file(str(path), locations=True)
            row = {'status': 'no_exact_house_address', 'published_location': '中清路一段與漢口路四段路口'}
            result = audit([row], index.by_road)[0]
            self.assertEqual(result['osm_status'], 'one_cluster_review_district')
            self.assertEqual(result['osm_candidates'], '1:24.1000000,120.6000000')

    def test_nearby_nodes_are_clustered(self):
        self.assertEqual(len(clusters([(24.1, 120.6), (24.1001, 120.6), (24.2, 120.7)])), 2)

class GisContextTest(unittest.TestCase):
    def test_nearby_house_is_context_not_a_boundary(self):
        from osm_gis_context import find_context
        rows = [{'district': '西區', 'osm_candidates': '1:24.1000000,120.6000000'},
                {'district': '北區', 'osm_candidates': ''}]
        addresses = [
            {'鄉鎮市區代碼': '6600400', 'WGS84緯度': '24.1001', 'WGS84經度': '120.6'},
            {'鄉鎮市區代碼': '6600500', 'WGS84緯度': '24.10001', 'WGS84經度': '120.6'},
            {'鄉鎮市區代碼': '6600400', 'WGS84緯度': '24.2', 'WGS84經度': '120.6'},
        ]
        find_context(rows, addresses)
        self.assertEqual(rows[0]['gis_nearest_district_code'], '6600500')
        self.assertAlmostEqual(rows[0]['gis_announced_district_distance_m'], 11.1)
        self.assertEqual(rows[1]['gis_nearest_district_code'], '')


if __name__ == '__main__':
    unittest.main()
