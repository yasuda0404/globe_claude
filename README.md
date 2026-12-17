# Globe — 地球データ可視化(試作)

立体の地球の上にデータを重ねて表示する 3D ウェブアプリの試作です。
[globe.gl](https://github.com/vasturiano/globe.gl)(Three.js ベース)+ TypeScript + Vite で作っています。

## レイヤー

| レイヤー | データ | 表示 |
| --- | --- | --- |
| 地震 | [USGS Earthquake Feeds](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php)(リアルタイム、5分ごとに再取得) | 柱の高さ=マグニチュード、色=震源の深さ、M5以上は波紋。期間と最小マグニチュードで絞り込み。クリックで USGS の詳細ページ |
| 国別統計 | [World Bank API](https://datahelpdesk.worldbank.org/knowledgebase/articles/889392)(各国の最新値) | 国の塗り分け(人口・1人あたりGDP・GDP・1人あたりCO2・平均寿命)。「3D」で値を高さにも反映 |

国境は Natural Earth 由来の [world-atlas](https://github.com/topojson/world-atlas)(1:110m)を同梱、地球のテクスチャは three-globe のサンプル画像(NASA Blue Marble 由来)を `public/textures/` に同梱しています。データは実行時にブラウザから直接取得します(API キー不要)。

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
  colors.ts       グラデーション・HTML エスケープの小道具
  style.css
```
