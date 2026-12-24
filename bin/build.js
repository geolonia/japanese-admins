#!/usr/bin/env node

// data/shape/ の都道府県ごとのアーカイブ（e-Stat「令和2年国勢調査 町丁・字等境界データ」。
// scripts/download.sh で取得）から、市区町村のファイル docs/<prefCode>/<adminCode>.json と
// 都道府県のファイル docs/<prefCode>.json を作る。

const fs = require('fs')
const os = require('os')
const path = require('path')
const mapshaper = require('mapshaper')
const { viewOf } = require('./view')

const root = path.dirname(__dirname)
const shapeDir = path.join(root, 'data', 'shape')
const docs = path.join(root, 'docs')
const names = require('../src/names.json')
const northernTerritories = require('../src/northern-territories.json')

const EXPECTED_ARCHIVES = 47
const EXPECTED_AREAS = 232019

// 市区町村の形を間引く度合い（残す点の割合）。geolonia/e-stat-boundary-2020 と同じ値を、小地域を
// まとめる前にかける。まとめた境界が、町丁・字のファイルの境界と同じ線になる
const SIMPLIFY = '10%'
// 都道府県の形を間引く度合い
const SIMPLIFY_PREF = process.env.SIMPLIFY_PREF || '10%'

// 座標を小数 5 桁（約 1 m）にそろえてから、まとめる。書き出すときに丸めるだけだと、丸めた線が自分自身と交わることがある
const SNAP = 'precision=0.00001'

// 水面調査区。主に港湾と湾の水面で、湖は入っていない
const WATER = 8154
// 所属未定地。都道府県のファイルには含め、市区町村のファイルは作らない
const UNASSIGNED = ['13199']
// ベヨネース列岩、須美寿島、鳥島、孀婦岩は、どの町村にも属していない。e-Stat は青ヶ島村（13402）の
// 区域にしているので、所属未定地として扱う。青ヶ島は北緯 32.4 度より北、4 島は北緯 31.9 度より南にある
const ADMIN_EXPR = "(PREF+CITY==='13402' && Y_CODE<32.2 ? '13199' : PREF+CITY)"

// 浜松市は 2024-01-01 に 7 区を 3 区に再編した。旧北区のうち三方原地区の 7 町は中央区、ほかは浜名区
// https://www.city.hamamatsu.shizuoka.jp/kikaku/kuseido/index.html
const MIKATAHARA = ['初生町', '三方原町', '東三方町', '豊岡町', '三幸町', '大原町', '根洗町']
const HAMAMATSU = { 22131: '22138', 22132: '22138', 22133: '22138', 22134: '22138', 22136: '22139', 22137: '22140' }
// mapshaper の式。新しい区のコードを返す。浜松市でなければ空文字
const HAMAMATSU_EXPR = `(PREF+CITY==='22135' ? (${JSON.stringify(MIKATAHARA)}.includes(S_NAME) ? '22138' : '22139') : (${JSON.stringify(HAMAMATSU)}[PREF+CITY] || ''))`

// 地図に表示する出典。使う側がデータの切り替えに合わせて出典を変えられるように、どのファイルにも入れる
const ATTRIBUTION =
  '<a href="https://www.e-stat.go.jp/" target="_blank" rel="noopener">「令和2年国勢調査 小地域（町丁・字等別）境界データ」（政府統計の総合窓口(e-Stat)）</a>を加工して作成'

const q = (s) => JSON.stringify(s)
const readFeatures = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).features

const polygonsOf = ({ geometry: g }) => {
  if (!g) return []
  return g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]
}

const islandsOf = (match) => northernTerritories.features
  .filter(({ properties }) => properties.admins.some(match))
  .map(({ geometry }) => geometry.coordinates)

const collection = (name, polygons, extra) => ({
  type: 'FeatureCollection',
  attribution: ATTRIBUTION,
  ...extra,
  features: polygons.map((coordinates) => ({
    type: 'Feature',
    properties: { name },
    geometry: { type: 'Polygon', coordinates },
  })),
})

const write = (file, json) => {
  if (fs.existsSync(file)) throw new Error(`${file} appeared twice`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(json))
}

const writeAdmin = (code, polygons) => {
  if (!names[code]) throw new Error(`${code}: no name in src/names.json`)
  if (polygons.length === 0) throw new Error(`${code}: no shape`)
  write(path.join(docs, code.slice(0, 2), `${code}.json`), collection(names[code], polygons))
}

const buildPrefecture = async (zip) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'japanese-admins-'))
  const out = (name) => q(path.join(tmp, name))
  const geojson = 'format=geojson precision=0.00001'
  try {
    await mapshaper.runCommands([
      '-i', q(zip), 'name=areas',
      // 都道府県は、島ごとに分けてから間引く。keep-shapes は Feature を消さないだけで、
      // 1 つの Feature の中の小さな島は消えうるため
      '-filter', q(`HCODE!=${WATER}`),
      '-dissolve2', 'PREF', 'copy-fields=PREF_NAME',
      '-explode',
      '-simplify', SIMPLIFY_PREF, 'keep-shapes',
      '-snap', SNAP,
      '-dissolve2', 'PREF', 'copy-fields=PREF_NAME',
      '-o', out('pref.json'), geojson,
    ].join(' '))
    await mapshaper.runCommands([
      '-i', q(zip), 'name=areas',
      '-each', q(`admin=${ADMIN_EXPR}; ward=${HAMAMATSU_EXPR}; count=1`),
      '-dissolve', 'PREF', 'sum-fields=count', '+', 'name=count',
      '-o', out('count.json'), 'format=json',
      '-target', 'areas',
      '-simplify', SIMPLIFY, 'keep-shapes',
      '-filter', q(`HCODE!=${WATER}`),
      '-snap', SNAP,
      '-dissolve2', 'admin', '+', 'name=admins',
      '-o', out('admins.json'), geojson,
      '-target', 'areas',
      '-filter', q(`ward!==''`),
      '-dissolve2', 'ward',
      '-o', out('wards.json'), geojson,
    ].join(' '))

    const prefs = readFeatures(path.join(tmp, 'pref.json'))
    if (prefs.length !== 1) throw new Error(`${zip}: expected 1 prefecture, found ${prefs.length}`)
    const { PREF: pref, PREF_NAME: prefName } = prefs[0].properties
    const prefPolygons = [...polygonsOf(prefs[0]), ...islandsOf((c) => c.startsWith(pref))]
    write(path.join(docs, `${pref}.json`),
      collection(prefName, prefPolygons, { view: viewOf(prefPolygons.map((p) => p[0])) }))

    let count = 0
    for (const f of readFeatures(path.join(tmp, 'admins.json'))) {
      const code = f.properties.admin
      if (UNASSIGNED.includes(code)) continue
      writeAdmin(code, [...polygonsOf(f), ...islandsOf((c) => c === code)])
      count++
    }
    // 静岡県のほかでは、新しい区の層は空になる
    const wards = pref === '22' ? readFeatures(path.join(tmp, 'wards.json')) : []
    for (const f of wards) {
      writeAdmin(f.properties.ward, polygonsOf(f))
      count++
    }
    const { count: areas } = JSON.parse(fs.readFileSync(path.join(tmp, 'count.json'), 'utf8'))[0]
    console.log(`${pref} ${prefName}: ${count} municipalities, ${areas} areas`)
    return { count, areas }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

const main = async () => {
  const zips = fs.readdirSync(shapeDir).filter((n) => n.endsWith('.zip')).sort()
  if (zips.length !== EXPECTED_ARCHIVES) throw new Error(`expected ${EXPECTED_ARCHIVES} archives in data/shape, found ${zips.length}; run scripts/download.sh`)
  fs.rmSync(docs, { recursive: true, force: true })
  let total = 0
  let areas = 0
  for (const z of zips) {
    const r = await buildPrefecture(path.join(shapeDir, z))
    total += r.count
    areas += r.areas
  }
  if (areas !== EXPECTED_AREAS) throw new Error(`expected ${EXPECTED_AREAS} areas, read ${areas}`)

  // e-Stat に無い村は、北方領土の島の形だけで作る
  for (const code of new Set(northernTerritories.features.flatMap((f) => f.properties.admins))) {
    if (fs.existsSync(path.join(docs, code.slice(0, 2), `${code}.json`))) continue
    writeAdmin(code, islandsOf((c) => c === code))
    total++
  }

  const missing = Object.keys(names).filter((c) => !fs.existsSync(path.join(docs, c.slice(0, 2), `${c}.json`)))
  if (missing.length) throw new Error(`no file for ${missing.join(', ')}`)
  console.log(`wrote ${total} municipality files and ${zips.length} prefecture files`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
