# GeoJSON endpoints for Japanese administrations

```
https://cdn.geolonia.com/japanese-admins/<prefCode>/<adminCode>.json
https://cdn.geolonia.com/japanese-admins/<prefCode>.json
https://geolonia.github.io/japanese-admins/<prefCode>/<adminCode>.json
https://geolonia.github.io/japanese-admins/<prefCode>.json
```

`<prefCode>/<adminCode>.json` は市区町村の範囲、`<prefCode>.json` は都道府県の範囲。

`master` の `docs/` が変わると、GitHub Actions（`.github/workflows/deploy-cdn.yml`）が同じファイルを `cdn.geolonia.com` にも置く（手動でも実行できる）。CDN からは削除しないので、`docs/` から消したファイルも CDN には残る。

## データの時点

2020 年 10 月 1 日時点（令和 2 年国勢調査）の区域。ただし、静岡県浜松市の区は、2024 年 1 月 1 日に再編された後の 3 区に組み直してある。浜松市のほかに、行政区域コードを変えずに境界だけが変わった市区町村があるかは調べていない。

## 注意

- 国勢調査の調査区を元にした境界なので、実際の行政区域と一致しないところがある。正確な境界が要る用途には使わない。e-Stat の[境界データについての注意事項](https://www.e-stat.go.jp/help/data-definition-information/download)も参照
- 港や湾の水面（水面調査区）は含まない。湖は、元のデータに区域があるものだけを含む。例えば、秋田県の八郎潟の調整池は元のデータに区域が無いので、抜けている
- 元のデータは都道府県の境界線をつないでいないので、隣り合う都道府県の間に、ずれ、すき間、重なりがある
- 北方領土の形は、縮尺 1:1000 万のデータから取ったので、ほかの地域より粗い。元のデータに村の境が無いため、国後島にある泊村（`01696`）と留夜別村（`01697`）は、どちらも国後島全体の形になっている。択捉島にある留別村（`01698`）、紗那村（`01699`）、蘂取村（`01700`）も、択捉島全体の形になっている
- 歯舞群島は、志発島、多楽島、水晶島、勇留島の 4 つだけが根室市（`01223`）に入っている。元のデータに無い小さな島は入っていない
- 町丁・字の間に元からある小さなすき間は、埋めずに穴として残る。約 1 m² のものもある

## ファイルの形式

- 1 つの市区町村（政令指定都市は区）につき 1 ファイル。ファイル名は行政区域コード
- `FeatureCollection` で、各 Feature の geometry は `Polygon`。飛び地や島など、複数の部分からなる市区町村は部分ごとに Feature が分かれる
- 各 Feature の `properties.name` は、都道府県・郡・市区町村・区をつなげた名前（例: `沖縄県島尻郡久米島町`、`静岡県浜松市中央区`）。北海道の振興局・東京都の支庁は含めない
- `attribution` は、地図に表示する出典（HTML）。地図に描くときは、この文を地図の出典表示に入れる
- 形は間引いてある（mapshaper の `-simplify 10% keep-shapes`）。町丁・字の範囲を配信している [e-stat-boundary-2020](https://github.com/geolonia/e-stat-boundary-2020) と同じ間引き方をしてからまとめているので、重ねたときに境界がほぼそろう
- 座標は小数 5 桁（約 1 m）に丸めてある
- 所属未定地のファイルは作らず、東京湾の埋立地などは都道府県のファイルだけに入れる。伊豆諸島のベヨネース列岩、須美寿島、鳥島、孀婦岩は、どの町村にも属していないので、東京都のファイルだけに入っている（元のデータでは青ヶ島村の区域になっている）

### 都道府県のファイル

- 1 つの都道府県につき 1 ファイル。ファイル名は都道府県コード（2 桁）
- 市区町村のファイルと同じく、`FeatureCollection` で、各 Feature の geometry は `Polygon`、`properties.name` は都道府県名
- 形は市区町村とは別に間引いてある（都道府県にまとめてから `-simplify 10% keep-shapes`）。市区町村のファイルと重ねると、境界がわずかにずれる
- `view`（`[西, 南, 東, 北]`）は、地図を合わせるための「見せる範囲」。いちばん大きな島（本体）からの距離が、本体の外接矩形の対角線の半分以内にある島だけを含む。離島まで含めた範囲全体に合わせると、東京都のように地図がほとんど海になるため。範囲全体が要るときは、各 Feature の座標から求める

## 廃止されたコードのファイル

市区町村の合併や区の再編でコードが無くなっても、そのファイルは消さずに残す（古いコードを使っているアプリの地図が表示されなくなるのを防ぐため）。

| コード | 名前 | 廃止 |
|---|---|---|
| 22131〜22137 | 静岡県浜松市中区・東区・西区・南区・北区・浜北区・天竜区 | 2024-01-01（浜松市の区の再編） |

## ビルド方法

Node.js 22 と `curl`、`unzip` を使う。

```
$ npm install
$ npm run download   # e-Stat から 47 都道府県のアーカイブを data/shape/ に取得
$ npm run build      # docs/ を作り直す
$ npm test           # docs/ の形式と、領土の島が入っていることを検査
```

`src/` の 2 つのファイルは、次のコマンドで作り直せる。ふだんは要らない。

| ファイル | 内容 | コマンド |
|---|---|---|
| `src/names.json` | 行政区域コードと名前の表 | `npm run build:names` |
| `src/northern-territories.json` | 北方領土の島の形 | `npm run build:northern-territories` |

浜松市の新しい区は、[浜松市の説明](https://www.city.hamamatsu.shizuoka.jp/kikaku/kuseido/index.html)に従って、`bin/build.js` で町ごとに割り当てている。

## 出典とライセンス

- `docs/` のデータ: CC BY 4.0。出典と加工の内容は [LICENSE-DATA](LICENSE-DATA) にある

  出典：「令和2年国勢調査 小地域（町丁・字等別）境界データ」（政府統計の総合窓口(e-Stat) https://www.e-stat.go.jp/ ）を加工して作成

- コード: MIT。[LICENSE.txt](LICENSE.txt) を参照
