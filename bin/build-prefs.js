#!/usr/bin/env node

// 都道府県の範囲のファイル docs/<prefCode>.json を作る。
// 入力は国土数値情報（行政区域データ）の都道府県単位のファイル（N03-xxxx_prefecture.geojson）。

const path = require('path')
const fs = require('fs')
const os = require('os')
const mapshaper = require('mapshaper')

const root = path.dirname(path.dirname(__filename))
const input = process.argv[2] || path.join(root, 'data', 'N03-20260101_prefecture.geojson')

// 形を間引く度合い（mapshaper の -simplify に渡す、残す点の割合）
const SIMPLIFY = '1%'
// 見せる範囲に含める島の、本体からの距離の上限（本体の外接矩形の対角線に対する比）
const VIEW_RATIO = 0.5
const KM_PER_DEGREE = 111

const ringBbox = (ring) => {
  let [w, s, e, n] = [180, 90, -180, -90]
  for (const [x, y] of ring) {
    w = Math.min(w, x); s = Math.min(s, y); e = Math.max(e, x); n = Math.max(n, y)
  }
  return [w, s, e, n]
}

// 面積の比較にだけ使うので、経度方向を cos(緯度) で縮めた平面の面積で足りる
const ringArea = (ring) => {
  const k = Math.cos((ring.reduce((sum, [, y]) => sum + y, 0) / ring.length) * Math.PI / 180)
  let a = 0
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]
  return Math.abs(a) / 2 * k
}

// 2 つの外接矩形の間の距離（km、近似）。重なっていれば 0
const bboxGap = (a, b) => {
  const k = Math.cos((a[1] + a[3]) / 2 * Math.PI / 180)
  const dx = Math.max(0, b[0] - a[2], a[0] - b[2]) * k
  const dy = Math.max(0, b[1] - a[3], a[1] - b[3])
  return Math.hypot(dx, dy) * KM_PER_DEGREE
}

const round = (n) => Math.round(n * 1e5) / 1e5

/**
 * 地図を合わせるための「見せる範囲」。いちばん大きな島（本体）からの距離が、本体の外接矩形の
 * 対角線の VIEW_RATIO 倍以内にある島を含めた外接矩形。離島まで含めた範囲全体に合わせると、
 * 東京都のように地図がほとんど海になるため。
 */
const viewOf = (outerRings) => {
  const main = outerRings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a))
  const mb = ringBbox(main)
  const k = Math.cos((mb[1] + mb[3]) / 2 * Math.PI / 180)
  const limit = Math.hypot((mb[2] - mb[0]) * k, mb[3] - mb[1]) * KM_PER_DEGREE * VIEW_RATIO
  const near = outerRings.map(ringBbox).filter((b) => bboxGap(mb, b) <= limit)
  return [
    Math.min(...near.map((b) => b[0])), Math.min(...near.map((b) => b[1])),
    Math.max(...near.map((b) => b[2])), Math.max(...near.map((b) => b[3])),
  ].map(round)
}

const main = async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'japanese-admins-prefs-'))
  try {
    // 1. 都道府県ごとにまとめる。2. 島ごとの Feature に分けてから間引く（keep-shapes は Feature を
    // 消さないだけで、1 つの Feature の中の小さな島は消えうるため）。3. もう一度まとめて書き出す。
    await mapshaper.runCommands([
      '-i', JSON.stringify(input),
      '-each', '"pref=N03_007.slice(0,2)"',
      '-dissolve', 'pref', 'copy-fields=N03_001',
      '-explode',
      '-simplify', SIMPLIFY, 'keep-shapes',
      '-dissolve', 'pref', 'copy-fields=N03_001',
      '-split', 'pref',
      '-o', JSON.stringify(tmp + path.sep), 'format=geojson', 'precision=0.000001',
    ].join(' '))

    let count = 0
    for (const name of fs.readdirSync(tmp).sort()) {
      const pref = name.slice(0, 2)
      if (!/^\d{2}$/.test(pref)) continue
      const json = JSON.parse(fs.readFileSync(path.join(tmp, name), 'utf8'))
      const features = []
      const outerRings = []
      for (const feature of json.features) {
        const g = feature.geometry
        const polygons = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]
        for (const coordinates of polygons) {
          features.push({
            type: 'Feature',
            properties: { name: feature.properties.N03_001 },
            geometry: { type: 'Polygon', coordinates },
          })
          outerRings.push(coordinates[0])
        }
      }
      const out = { type: 'FeatureCollection', view: viewOf(outerRings), features }
      fs.writeFileSync(path.join(root, 'docs', `${pref}.json`), JSON.stringify(out))
      count++
    }
    console.log(`wrote ${count} prefecture files`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
