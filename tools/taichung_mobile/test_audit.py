import csv
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


class AuditTest(unittest.TestCase):
    def test_reference_unmatched_and_ambiguous_are_distinguished(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            police = root / 'police.csv'
            gis = root / 'gis.csv'
            result = root / 'result.csv'
            def write(path, fields, rows):
                with path.open('w', encoding='utf-8-sig', newline='') as f:
                    writer = csv.DictWriter(f, fieldnames=fields)
                    writer.writeheader()
                    writer.writerows(rows)
            common = {'行政區': '西區', '取締行向': '東往西', '速限Speed': '50'}
            write(police, [*common, '取締地點'], [
                {**common, '取締地點': '測試路1號對面'},
                {**common, '取締地點': '測試路2號'},
                {**common, '取締地點': '測試路3號'},
                {**common, '取締地點': '測試路與其他路口'},
            ])
            fields = ['鄉鎮市區代碼', '街、路段', '地區', '巷', '弄', '號', 'WGS84經度', 'WGS84緯度']
            def house(number, lat):
                return dict(zip(fields, ['6600400', '測試路', '', '', '', number, '120.6', lat]))
            write(gis, fields, [house('1號', '24.1'), house('3號', '24.1'), house('3號', '24.2')])
            script = Path(__file__).with_name('audit.py')
            subprocess.run([sys.executable, str(script), '--police', str(police), '--addresses', str(gis), '--output', str(result)], check=True, capture_output=True)
            with result.open(encoding='utf-8-sig', newline='') as f:
                rows = list(csv.DictReader(f))
            self.assertEqual([row['status'] for row in rows], ['unique_house_reference', 'no_exact_match', 'ambiguous_multiple_locations', 'no_exact_house_address'])
            self.assertEqual(rows[0]['published_location'], '測試路1號對面')
            self.assertEqual(rows[0]['candidate_latitude'], '24.1')
            self.assertTrue(all(not row['candidate_latitude'] for row in rows[1:]))


if __name__ == '__main__':
    unittest.main()
