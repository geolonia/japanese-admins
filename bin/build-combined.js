#!/usr/bin/env node

// docs/ の都道府県と市区町村のファイルから、まとめたファイルを作る。
//   docs/prefectures.json                 全国の都道府県
//   docs/<prefCode>/municipalities.json   その都道府県の市区町村
// 1 つの都道府県・市区町村を 1 つの Feature にし、properties に code と name を入れる。

const fs = require('fs')
const os = require('os')
const path = require('path')
const mapshaper = require('mapshaper')

const docs = path.join(path.dirname(__dirname), 'docs')

// 廃止されたコード。今の区と重なるので、まとめたファイルには入れない（README の「廃止されたコードのファイル」）
const ABOLISHED = ['22131', '22132', '22133', '22134', '22135', '22136', '22137']

// minIsland: これより小さい島（km²）は、近くにより大きい陸地があれば省く。simplify: 残す点の割合
const PREFECTURES = { minIsland: 0.05, simplify: '20%' }
const MUNICIPALITIES = { minIsland: 0.01, simplify: '5%' }
// 「近く」の距離（km）。竹島のように、この距離の中に大きい陸地が無い島は、小さくても残す
const NEAR = 10

const KM_PER_DEGREE = 111

const areaOf = (ring) => {
  const [x0, y0] = ring[0]
  let a = 0
  for (let i = 0; i < ring.length - 1; i++) {
    a += (ring[i][0] - x0) * (ring[i + 1][1] - y0) - (ring[i + 1][0] - x0) * (ring[i][1] - y0)
  }
  return Math.abs(a) / 2 * KM_PER_DEGREE ** 2 * Math.cos(y0 * Math.PI / 180)
}

const bboxOf = (ring) => {
  let [w, s, e, n] = [180, 90, -180, -90]
  for (const [x, y] of ring) {
    w = Math.min(w, x); s = Math.min(s, y); e = Math.max(e, x); n = Math.max(n, y)
  }
  return [w, s, e, n]
}

const gapOf = (a, b) => {
  const k = Math.cos(a[1] * Math.PI / 180)
  const dx = Math.max(0, b[0] - a[2], a[0] - b[2]) * k
  const dy = Math.max(0, b[1] - a[3], a[1] - b[3])
  return Math.hypot(dx, dy) * KM_PER_DEGREE
}

const readFeature = (file, code) => {
  const { features } = JSON.parse(fs.readFileSync(file, 'utf8'))
  return {
    code,
    name: features[0].properties.name,
    polygons: features.map(({ geometry: { coordinates } }) => ({
      coordinates, area: areaOf(coordinates[0]), bbox: bboxOf(coordinates[0]),
    })),
  }
}

const dropIslands = (features, minIsland) => {
  const large = features.flatMap((f) => f.polygons).filter((p) => p.area >= minIsland)
  return features.map((f) => {
    const largest = f.polygons.reduce((a, b) => (b.area > a.area ? b : a))
    const polygons = f.polygons.filter((p) =>
      p.area >= minIsland || p === largest || !large.some((l) => gapOf(p.bbox, l.bbox) < NEAR))
    return { ...f, polygons }
  })
}

const build = async (features, { minIsland, simplify }, out) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'japanese-admins-combined-'))
  try {
    const input = path.join(tmp, 'input.json')
    const output = path.join(tmp, 'output.json')
    fs.writeFileSync(input, JSON.stringify({
      type: 'FeatureCollection',
      features: dropIslands(features, minIsland).map(({ code, name, polygons }) => ({
        type: 'Feature',
        properties: { code, name },
        geometry: { type: 'MultiPolygon', coordinates: polygons.map((p) => p.coordinates) },
      })),
    }))
    // 島ごとに分けてから間引く。keep-shapes は Feature を消さないだけで、1 つの Feature の中の島は消えうるため
    await mapshaper.runCommands([
      '-i', JSON.stringify(input),
      '-explode',
      '-simplify', simplify, 'keep-shapes',
      '-snap', 'precision=0.0001',
      '-dissolve2', 'code', 'copy-fields=name',
      '-o', JSON.stringify(output), 'format=geojson', 'precision=0.0001',
    ].join(' '))
    const result = JSON.parse(fs.readFileSync(output, 'utf8')).features
      .map(({ properties: { code, name }, geometry: g }) => ({
        type: 'Feature',
        properties: { code, name },
        geometry: { type: 'MultiPolygon', coordinates: g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates] },
      }))
      .sort((a, b) => (a.properties.code < b.properties.code ? -1 : 1))
    if (result.length !== features.length) throw new Error(`${out}: expected ${features.length} features, got ${result.length}`)
    fs.writeFileSync(out, JSON.stringify({ type: 'FeatureCollection', features: result }))
    console.log(`${path.relative(docs, out)}: ${result.length} features, ${Math.round(fs.statSync(out).size / 1000)} KB`)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

const main = async () => {
  const prefs = fs.readdirSync(docs).filter((n) => /^\d{2}\.json$/.test(n)).sort()
  await build(prefs.map((n) => readFeature(path.join(docs, n), n.slice(0, 2))), PREFECTURES, path.join(docs, 'prefectures.json'))
  for (const n of prefs) {
    const dir = path.join(docs, n.slice(0, 2))
    const files = fs.readdirSync(dir).filter((f) => /^\d{5}\.json$/.test(f) && !ABOLISHED.includes(f.slice(0, 5))).sort()
    await build(files.map((f) => readFeature(path.join(dir, f), f.slice(0, 5))), MUNICIPALITIES, path.join(dir, 'municipalities.json'))
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
