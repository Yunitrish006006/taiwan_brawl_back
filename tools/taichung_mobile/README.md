# 臺中移動測速門牌參考座標盤點

警方「取締地點」與市府 GIS 門牌以行政區、道路、巷、弄、完整號碼比對。結果只代表門牌位置，不代表警方設備的位置；「對面」「附近」等文字尤其不可視為座標誤差已知的執法點。不得把這份結果直接當成警方公布的定位點，或直接加入正式提醒資料。

- 警方來源：[臺中市科學儀器執法設備取締地點（移動式）](https://data.gov.tw/dataset/170672)，2026-12-04 取得的 CSV SHA-256：`608326454b88f25b0e2dbf0db94278bafca96e90fe375cb2617fd6dbf5f81eee`。
- 門牌來源：[臺中市 115 年 GIS 門牌](https://data.gov.tw/dataset/177460)，使用 115 年 10 月 CSV，SHA-256：`edf6c1135a24b1845785dfdf20d959683b687b78a98f068dc36524fe5185b0f6`。
- 資料授權：政府資料開放授權條款第 1 版；來源與參考座標用途應隨資料保留。

```sh
python3 tools/taichung_mobile/audit.py --police POLICE.csv --addresses GIS.csv --output RESULT.csv
```

`unique_house_reference` 表示同一門牌找到的 GIS 座標彼此距離不超過約 10 公尺，不是已驗證執法點；`no_exact_match` 表示無法以完整門牌唯一比對；`no_exact_house_address` 表示公告沒有可解析的完整門牌；`ambiguous_multiple_locations` 表示同一門牌有相距較遠的座標。所有結果均需進一步確認道路、側別、公告方向及座標用途。若警方公告或 GIS 改版，必須重新執行比對。

2026-12-04 盤點：386 筆中，135 筆可取得門牌參考座標、40 筆沒有匹配、211 筆沒有可解析的完整門牌。這些資料尚未接入 App 或正式服務。

## OSM 路口候選盤點

- 地圖來源：[OpenStreetMap](https://www.openstreetmap.org/copyright)，由 [Geofabrik 臺灣資料](https://download.geofabrik.de/asia/taiwan.html)提供 2026-12-03 快照，檔案 `taiwan-261203.osm.pbf`，MD5 `9b68d34c1feff4cd19429ca28b1a3835`。© OpenStreetMap contributors，ODbL 1.0；見 [OSMF geocoding 指引](https://osmfoundation.org/wiki/Licence/Community_Guidelines/Geocoding_-_Guideline)。結果中 OSM 節點資訊以 ODbL 1.0 提供；警方公告及政府門牌資料依各來源授權。
- 輸入是本目錄前述警方與門牌盤點結果；只處理帶有「與」「近」「、」且能分出兩條完整路名的公告。道路名稱需在 OSM 的 name/name:zh/alt_name 中直接匹配（僅正規化臺/台及全半形），且只取兩條道路共用的節點。多道路、地標與道路里程等描述不強行解析。
- `osm_candidates` 列出 OSM node id、緯度、經度；相距 80 公尺內的相鄰節點聚成一組，`osm_max_span_m` 是所有候選節點之間的最大直線距離。`one_cluster_review_district` 只是同一組候選，不代表已驗證設備座標、道路方向或行政區；`multiple_clusters_review` 表示有多組候選。上下匝道、平行道路、分隔道路和行政區交界都需複核，系統不會自行選出設備座標。
- `gis_announced_district_distance_m` 是候選節點到警方所列行政區中最近 GIS 門牌的距離，上限 300 公尺；它不是行政區邊界驗證。`gis_nearest_district_code` 和距離可揭露靠近行政區交界的情形。1 筆未找到 300 公尺內相同行政區門牌；另有 4 筆最近門牌屬另一區，即便也有相同行政區門牌仍須留意。
- 2026-12-04：386 筆公告中，55 筆找到一組道路共用節點，31 筆可解析雙路名但沒有共用節點，300 筆未檢查（其中包含已有門牌參考位置和不能保守解析為兩條道路的地點）。55 筆中，54 筆在 300 公尺內找到警方所列行政區的門牌。結果均僅供人工核對，尚未加入正式資料庫及 App。

```sh
python3 -m pip install -r tools/taichung_mobile/requirements-osm.txt
python3 tools/taichung_mobile/osm_intersections.py --audit data/taichung_mobile/2026-12-04-address-reference.csv --pbf TAIWAN.osm.pbf --output osm-candidates.csv
python3 tools/taichung_mobile/osm_gis_context.py --candidates osm-candidates.csv --gis GIS.csv --output osm-context.csv
python3 -m unittest discover -s tools/taichung_mobile -p 'test_*.py'
```

## 行動提醒用參考位置

`build_reference.py` 由上述審查表產生 `src/speed_camera/taichung_references.js`。條件為完整門牌參考座標，或單一 OSM 路口候選群且該行政區 300 公尺內有 GIS 門牌，並且公告限速為單一有效整數。本版本分別為 135、52 筆，共 187 筆；OSM 路口採群內距離中心最近的實際道路節點，仍僅表示路口參考位置。

排程每次讀取警方 CSV，只為行政區、原始公告地點、行向和速限四個欄位均與參考檔一致的紀錄提供位置；公告刪除或更動時不繼續使用舊參考座標。警局 CSV 最後一行目前為未結束的引號且無換行：匯入器僅在這種特定尾列損壞時整行丟棄，不補造內容；其他格式錯誤則整個來源失敗並保留上次可用版本。公告或門牌與 OSM 地圖更新後，須重新執行盤點和參考檔產生程序；警方資料的自動更新不會自動重新估算參考座標。

```sh
python3 tools/taichung_mobile/build_reference.py --audit data/taichung_mobile/2026-12-04-osm-intersection-review.csv --output src/speed_camera/taichung_references.js
```
