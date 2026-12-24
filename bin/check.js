#!/usr/bin/env node

// docs の JSON ファイルが公開している形式に合っているかを確かめる。合わなければ終了コード 1 で終わる。

const path = require('path')
const fs = require('fs')

const names = require('../src/names.json')
const { ATTRIBUTION } = require('../src/attribution')
const docs = path.join(path.dirname(path.dirname(__filename)), 'docs')
const errors = []
let files = 0

const isPosition = (p) =>
  Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
  p[0] >= 122 && p[0] <= 154 && p[1] >= 20 && p[1] <= 46

// リングの始点と終点が同じ座標か（GeoJSON の Polygon の要件）
const isClosed = (ring) =>
  Array.isArray(ring) && ring.length > 0 && Array.isArray(ring[0]) && Array.isArray(ring[ring.length - 1]) &&
  ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]

// FeatureCollection の Feature が、すべて同じ name を持つ Polygon か
const checkFeatures = (file, json) => {
  if (json === null || typeof json !== 'object' || json.type !== 'FeatureCollection' || !Array.isArray(json.features) || json.features.length === 0) {
    errors.push(`${file}: not a non-empty FeatureCollection`)
    return
  }
  if (json.attribution !== ATTRIBUTION) {
    errors.push(`${file}: attribution must be the one in src/attribution.js`)
  }
  const names = new Set()
  for (const feature of json.features) {
    const g = feature?.geometry
    if (feature?.type !== 'Feature' || !g || g.type !== 'Polygon' || !Array.isArray(g.coordinates)) {
      errors.push(`${file}: every feature must be a Polygon`)
      return
    }
    const keys = Object.keys(feature.properties || {})
    if (keys.length !== 1 || keys[0] !== 'name' || !feature.properties.name) {
      errors.push(`${file}: properties must be only a non-empty name`)
      return
    }
    names.add(feature.properties.name)
    const ring = g.coordinates[0]
    if (!Array.isArray(ring) || ring.length < 4 || !ring.every(isPosition)) {
      errors.push(`${file}: outer ring must have 4+ positions within Japan`)
      return
    }
    if (!g.coordinates.every(isClosed)) {
      errors.push(`${file}: every ring must start and end at the same position`)
      return
    }
  }
  if (names.size !== 1) errors.push(`${file}: features must share one name (${[...names].join(', ')})`)
}

// 読めなかったときは INVALID を返す（JSON の中身が false や null のときと区別するため）
const INVALID = Symbol('invalid')
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(docs, file), 'utf8'))
  } catch (e) {
    errors.push(`${file}: invalid JSON (${e.message})`)
    return INVALID
  }
}

let prefFiles = 0
for (const pref of fs.readdirSync(docs)) {
  const dir = path.join(docs, pref)
  if (!fs.statSync(dir).isDirectory()) {
    // 都道府県の範囲: docs/<prefCode>.json。見せる範囲 view（[西, 南, 東, 北]）を持つ
    if (!pref.endsWith('.json')) continue
    files++
    prefFiles++
    if (!/^(0[1-9]|[1-3]\d|4[0-7])\.json$/.test(pref)) errors.push(`${pref}: file name is not a prefecture code (01-47)`)
    const json = readJson(pref)
    if (json === INVALID) continue
    checkFeatures(pref, json)
    const v = json?.view
    if (!Array.isArray(v) || v.length !== 4 || !isPosition(v.slice(0, 2)) || !isPosition(v.slice(2)) || v[0] >= v[2] || v[1] >= v[3]) {
      errors.push(`${pref}: view must be [west, south, east, north] within Japan`)
    }
    continue
  }
  if (!/^\d{2}$/.test(pref)) errors.push(`${pref}: directory name is not a prefecture code`)
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue
    files++
    const file = `${pref}/${name}`
    const code = name.slice(0, -5)
    if (!/^\d{5}$/.test(code) || !code.startsWith(pref)) errors.push(`${file}: file name is not an admin code of prefecture ${pref}`)
    if (code.endsWith('000')) errors.push(`${file}: unassigned area must not be published`)
    if (!names[code]) errors.push(`${file}: code is not in src/names.json`)
    const json = readJson(file)
    if (json !== INVALID) checkFeatures(file, json)
  }
}

// 日本の領土の島が、行政区域と都道府県の両方のファイルに入っているか。点は島の中か、島から 100 m 以内に取ってある
const TERRITORIES = [
  { island: '国後島', point: [145.85, 44.1], files: ['01.json', '01/01696.json', '01/01697.json'] },
  { island: '択捉島', point: [147.9, 45.05], files: ['01.json', '01/01698.json', '01/01699.json', '01/01700.json'] },
  { island: '色丹島', point: [146.75, 43.8], files: ['01.json', '01/01695.json'] },
  { island: '志発島（歯舞群島）', point: [146.15, 43.5], files: ['01.json', '01/01223.json'] },
  { island: '竹島', point: [131.866, 37.2415], files: ['32.json', '32/32528.json'] },
  { island: '魚釣島（尖閣諸島）', point: [123.475, 25.745], files: ['47.json', '47/47207.json'] },
  { island: '沖ノ鳥島', point: [136.06996, 20.42515], files: ['13.json', '13/13421.json'] },
  { island: '南鳥島', point: [153.98, 24.287], files: ['13.json', '13/13421.json'] },
  // 鳥島はどの町村にも属していないので、都道府県のファイルだけに入る
  { island: '鳥島', point: [140.301, 30.484], files: ['13.json'], notIn: ['13/13402.json', '13/13401.json'] },
]

const contains = (ring, [x, y]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const isNear = (ring, [x, y]) => ring.some(([px, py]) => Math.hypot(px - x, py - y) < 0.0009)

for (const { island, point, files: list, notIn = [] } of TERRITORIES) {
  for (const file of [...list, ...notIn]) {
    const json = readJson(file)
    if (json === INVALID) continue
    const rings = (json?.features || []).map((f) => f?.geometry?.coordinates?.[0]).filter(Array.isArray)
    const found = rings.some((r) => contains(r, point) || isNear(r, point))
    if (found !== list.includes(file)) errors.push(`${file}: ${island} ${found ? 'must not be included' : 'is missing'}`)
  }
}

// 名前の表にあるコードのファイルがすべてあり、名前が表と同じか
for (const [code, name] of Object.entries(names)) {
  const file = `${code.slice(0, 2)}/${code}.json`
  const json = readJson(file)
  if (json !== INVALID && json?.features?.[0]?.properties?.name !== name) errors.push(`${file}: name must be ${name}`)
}

if (prefFiles !== 47) errors.push(`expected 47 prefecture files, found ${prefFiles}`)
console.log(`checked ${files} files (${prefFiles} prefectures)`)
if (errors.length) {
  for (const e of errors.slice(0, 50)) console.error(e)
  console.error(`${errors.length} errors`)
  process.exit(1)
}
