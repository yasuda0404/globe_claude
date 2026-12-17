# Globe — 地球データ可視化(試作)

立体の地球の上にデータを重ねて表示する 3D ウェブアプリの試作です。
[globe.gl](https://github.com/vasturiano/globe.gl)(Three.js ベース)+ TypeScript + Vite で作っています。

## レイヤー

| レイヤー | データ | 表示 |
| --- | --- | --- |
| 地震 | [USGS Earthquake Feeds](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php)(リアルタイム、5分ごとに再取得) | 柱の高さ=マグニチュード、色=震源の深さ、M5以上は波紋。期間と最小マグニチュードで絞り込み。クリックで USGS の詳細ページ |
| 国別統計 | [World Bank API](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392)(各国の最新値) | 国の塗り分け(人口・1人あたりGDP・GDP・1人あたりCO2・平均寿命)。「3D」で値を高さにも反映 |
| 風・気温 | [Open-Meteo Forecast API](https://open-meteo.com/en/docs)(GFS などの数値予報モデル、現在値) | 10度格子の気温を5度タイルに補間して塗り分け、風は流れる線(流線)。取得結果は1時間ブラウザに保存 |
| 航空機 | [OpenSky Network REST API](https://openskynetwork.github.io/opensky-api/rest.html)(匿名、`/states/all`) | 飛行中の機体を高度の色・高さの粒子で表示(高さは強調)。手動更新/5分ごとの自動更新、合間は速度と方位で位置を推測 |
| 人工衛星 | [CelesTrak GP データ](https://celestrak.org/NORAD/documentation/gp-data-formats.php) + [satellite.js](https://github.com/shashwatak/satellite-js) | 宇宙ステーション・明るい衛星・GPS・Starlink を選んで、実寸の高さで毎秒位置を更新。軌道要素は2時間 Cache Storage に保存 |
| 夜間光・植生 | [NASA GIBS](https://nasa-gibs.github.io/gibs-api-docs/) WMS(EPSG:4326) | 地球の表面を `VIIRS_Black_Marble`(2012年/2016年)や `MODIS_Terra_L3_NDVI_Monthly`(2000年3月〜、年月を選択)の画像に貼り替え |

追加レイヤー(風・気温、航空機、人工衛星、夜間光・植生)は最初はオフです。パネルのチェックでオンにすると取得します。

国境は Natural Earth 由来の [world-atlas](https://github.com/topojson/world-atlas)(1:110m)を同梱、地球のテクスチャは three-globe のサンプル画像(NASA Blue Marble 由来)を `public/textures/` に同梱しています。データは実行時にブラウザから取得します(API キー不要)。

### データ取得の注意

- **OpenSky** はブラウザからの直接取得を CORS で許可していないため、Vite の開発サーバー/プレビューサーバーのプロキシ(`vite.config.ts` の `/api/opensky`)を経由します。`dist/` を静的サーバーに置くだけでは航空機レイヤーは動きません(同じパスを中継する仕組みが必要)。匿名利用は1日400クレジット(全世界の取得1回で4クレジット)なので、自動更新は5分間隔・既定オフ、手動更新は1分に1回までにしています。
- **CelesTrak** は同じグループのデータを更新前(2時間ごと)に再取得すると 403 を返します。ブラウザの Cache Storage に2時間保存して、再読み込みでは取得し直さないようにしています。
- **Open-Meteo** は1回の取得で612地点分(=612回分)の枠を使います(無料枠は1分600回・1時間5,000回・1日10,000回)。localStorage に1時間保存して使い回します。
- **船舶(AIS)** は、無料かつキー不要でブラウザから使える全球の API が見当たらないため入れていません(AISHub や aisstream.io などは登録・API キーが必要)。

## セットアップ

[mise](https://mise.jdx.dev/) で Node.js のバージョンを固定しています(`mise.toml`)。

```sh
mise install        # Node.js 24 を入れる
npm install
npm run dev         # http://localhost:5280 で開く(mise run dev でも可)
```

その他のコマンド:

```sh
npm run typecheck   # TypeScript の型チェック(tsc)
npm run build       # 型チェック + dist/ へ本番ビルド
npm run preview     # ビルド結果を http://localhost:5281 で確認
```

## 構成

```
src/
  main.ts         地球の生成、レイヤーの描画、UI の配線
  earthquakes.ts  USGS フィードの取得と、深さ→色・規模→高さの変換
  countries.ts    国境ポリゴンと World Bank 指標の取得・結合、正規化
  weather.ts      Open-Meteo の格子データ取得、気温タイル・風の流線の計算
  flights.ts      OpenSky の機体位置の取得、高度→色、推測航法
  satellites.ts   CelesTrak の軌道要素の取得・保存、satellite.js での位置計算
  gibs.ts         NASA GIBS の WMS 画像の取得(NDVI は下地と合成)
  colors.ts       グラデーション・HTML エスケープの小道具
  style.css
```
