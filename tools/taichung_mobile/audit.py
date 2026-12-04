import argparse, csv, re, unicodedata, math
from collections import defaultdict, Counter
from pathlib import Path

parser = argparse.ArgumentParser(description='Match official Taichung enforcement addresses to GIS house-number reference locations.')
parser.add_argument('--police', type=Path, required=True)
parser.add_argument('--addresses', type=Path, required=True)
parser.add_argument('--output', type=Path, required=True)
args = parser.parse_args()
names = ['中區','東區','南區','西區','北區','西屯區','南屯區','北屯區','豐原區','東勢區','大甲區','清水區','沙鹿區','梧棲區','后里區','神岡區','潭子區','大雅區','新社區','石岡區','外埔區','大安區','烏日區','大肚區','龍井區','霧峰區','太平區','大里區','和平區']
codes = {name: f'66{i:03}00' for i,name in enumerate(names, 1)}
def norm(s): return unicodedata.normalize('NFKC',s).replace('臺','台').replace(' ','').strip()
pattern = re.compile(r'^(.+?(?:大道|路|街)(?:[一二三四五六七八九十0-9]+段)?)([0-9]+巷)?([0-9]+弄)?([0-9]+(?:之[0-9]+)*號)')
with args.police.open(encoding='utf-8-sig',newline='') as f: records=list(csv.DictReader(f))
requests = []
targets = set()
for row in records:
 address=norm(row['取締地點']); m=pattern.match(address); district=norm(row['行政區']); code=codes.get(district)
 if m and code:
  key=(code, ''.join(x or '' for x in m.groups()))
  targets.add(key); requests.append((row,key,m.group(0)))
 else: requests.append((row,None,None))
found=defaultdict(set)
with args.addresses.open(encoding='utf-8-sig',newline='') as f:
 for row in csv.DictReader(f):
  code=row['鄉鎮市區代碼'].strip()
  key=(code,norm(row['街、路段']+row['地區']+row['巷']+row['弄']+row['號']))
  if key not in targets: continue
  try:
   lon=float(row['WGS84經度']);lat=float(row['WGS84緯度'])
   if 120.3<lon<121.5 and 23.8<lat<24.6: found[key].add((round(lat,7),round(lon,7)))
  except ValueError: pass
counts=Counter(); rows=[]
for row,key,match in requests:
 coords=found.get(key,set()) if key else set()
 if not key: state='no_exact_house_address'
 elif not coords: state='no_exact_match'
 else:
  coords=sorted(coords); anchor=coords[0]
  max_distance=max(math.hypot((lat-anchor[0])*111000,(lon-anchor[1])*101500) for lat,lon in coords)
  state='unique_house_reference' if max_distance <= 10 else 'ambiguous_multiple_locations'
 counts[state]+=1
 lat,lon=coords[0] if state=='unique_house_reference' else ('','')
 rows.append({'district':row['行政區'],'published_location':row['取締地點'],'matched_house_address':match or '', 'published_direction':row['取締行向'], 'published_speed_limit':row['速限Speed'], 'candidate_latitude':lat,'candidate_longitude':lon,'status':state,'coordinate_source':'臺中市GIS門牌資料' if lat else ''})
with args.output.open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.DictWriter(f,fieldnames=rows[0].keys());w.writeheader();w.writerows(rows)
print('announcement rows:',len(records)); print('results:',dict(counts)); print('house-address reference positions are candidates only, not verified enforcement positions')
