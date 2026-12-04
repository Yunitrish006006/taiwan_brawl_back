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
