# GeoJSON endpoints for Japanese administrations

```
https://cdn.geolonia.com/japanese-admins/<prefCode>/<adminCode>.json
https://cdn.geolonia.com/japanese-admins/<prefCode>.json
https://cdn.geolonia.com/japanese-admins/<prefCode>/municipalities.json
https://cdn.geolonia.com/japanese-admins/prefectures.json
https://geolonia.github.io/japanese-admins/<prefCode>/<adminCode>.json
https://geolonia.github.io/japanese-admins/<prefCode>.json
https://geolonia.github.io/japanese-admins/<prefCode>/municipalities.json
https://geolonia.github.io/japanese-admins/prefectures.json
```

`<prefCode>/<adminCode>.json` は市区町村の範囲、`<prefCode>.json` は都道府県の範囲。`prefectures.json` は 47 都道府県を、`<prefCode>/municipalities.json` はその都道府県の市区町村を、1 つにまとめたファイル。

`master` の `docs/` が変わると、GitHub Actions（`.github/workflows/deploy-cdn.yml`）が同じファイルを `cdn.geolonia.com` にも置く（手動でも実行できる）。CDN からは削除しないので、`docs/` から消したファイルも CDN には残る。

## データの時点

2026 年（令和 8 年）1 月 1 日時点の行政区域。

## ファイルの形式

- 1 つの市区町村（政令指定都市は区）につき 1 ファイル。ファイル名は行政区域コード
- `FeatureCollection` で、各 Feature の geometry は `Polygon`。飛び地や島など、複数の部分からなる市区町村は部分ごとに Feature が分かれる
- 各 Feature の `properties.name` は、都道府県・郡・市区町村・区をつなげた名前（例: `沖縄県島尻郡久米島町`、`静岡県浜松市中央区`）。北海道の振興局・東京都の支庁は含めない
- 所属未定地（行政区域コードの下 3 桁が `000`）のファイルは作らない

### 都道府県のファイル

- 1 つの都道府県につき 1 ファイル。ファイル名は都道府県コード（2 桁）
- 市区町村のファイルと同じく、`FeatureCollection` で、各 Feature の geometry は `Polygon`、`properties.name` は都道府県名
- 形は間引いてある（mapshaper の `-simplify 1% keep-shapes`）。市区町村のファイルは間引いていないので、重ねると境界がわずかにずれる
- 間引いても、地図で見て島と分かるものは消さない。座標は小数 5 桁（約 1 m）に丸めるので、数 m² の岩などは消えたり、間引いた海岸線に取り込まれたりする
- `view`（`[西, 南, 東, 北]`）は、地図を合わせるための「見せる範囲」。いちばん大きな島（本体）からの距離が、本体の外接矩形の対角線の半分以内にある島だけを含む。離島まで含めた範囲全体に合わせると、東京都のように地図がほとんど海になるため。範囲全体が要るときは、各 Feature の座標から求める

### まとめたファイル

`prefectures.json` と `<prefCode>/municipalities.json` の形式は、1 つずつのファイルと違う。

- 1 つの都道府県・市区町村が 1 つの Feature で、geometry は `MultiPolygon`。コードの順に並ぶ
- `properties` は `code`（都道府県コード、または行政区域コード。`"01"` のような文字列）と `name`（1 つずつのファイルと同じ名前）
- 形は間引いてある。`prefectures.json` は都道府県のファイルからさらに mapshaper の `-simplify 20% keep-shapes`、`municipalities.json` は `-simplify 5% keep-shapes`。座標は小数 4 桁（約 10 m）
- 小さな島（`prefectures.json` は 0.05 km² 未満、`municipalities.json` は 0.01 km² 未満）は、約 10 km 以内に（外接矩形どうしの距離で測る）その大きさ以上の陸地があれば省く。竹島や沖ノ鳥島のように離れた島と、その都道府県・市区町村でいちばん大きい島は、小さくても残す
- 廃止されたコードの市区町村は入れない

## 廃止されたコードのファイル

市区町村の合併や区の再編でコードが無くなっても、そのファイルは消さずに残す（古いコードを使っているアプリの地図が表示されなくなるのを防ぐため）。残しているファイルは、最後に含まれていた版の形のまま更新しない。

| コード | 名前 | 廃止 | 最後に含まれていた版 |
|---|---|---|---|
| 22131〜22137 | 静岡県浜松市中区・東区・西区・南区・北区・浜北区・天竜区 | 2024-01-01（浜松市の区の再編） | 2022 年 1 月 1 日時点 |

## ビルド方法

[「国土数値情報（行政区域データ）」（全国版）](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html)の `N03-20260101_GML.zip` をダウンロードし、中の `N03-20260101.geojson` を `data` ディレクトリに置く。

以下のコマンドで、`docs` ディレクトリに JSON ファイルが生成される。別の版のファイルを使うときは、パスを引数で渡す（`npm run build -- data/N03-xxxx.geojson`）。

```
$ npm install
$ npm run build
```

都道府県のファイルは、同じ zip の中の `N03-20260101_prefecture.geojson` を `data` ディレクトリに置き、以下のコマンドで生成する（別の版のファイルは `npm run build:prefs -- data/N03-xxxx_prefecture.geojson`）。

```
$ npm run build:prefs
```

まとめたファイルは、上の 2 つを作ったあとで、`docs/` のファイルから生成する。廃止されたコードが増えたときは、`bin/abolished.js` にも足す。

```
$ npm run build:combined
```

## 出典

- 出典：国土交通省国土数値情報ダウンロードサイト（https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2026.html ）
- 「国土数値情報（行政区域データ）」（国土交通省）を加工して作成。加工の内容: 行政区域コードごとにファイルを分け、属性を名前だけにし、MultiPolygon を Polygon に分けた。都道府県のファイルは、都道府県ごとにまとめ、形を間引き、見せる範囲（`view`）を加えた。まとめたファイルは、さらに形を間引き、小さな島を省き、コードを加えた
- ライセンス: [国土数値情報ダウンロードサイトコンテンツ利用規約（政府標準利用規約準拠版）](https://nlftp.mlit.go.jp/ksj/other/agreement_01.html)（CC BY 4.0 互換）
