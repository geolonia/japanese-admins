#!/usr/bin/env node

// docs の JSON ファイルが公開している形式に合っているかを確かめる。合わなければ終了コード 1 で終わる。

const path = require('path')
const fs = require('fs')
const ABOLISHED = require('./abolished')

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

const contains = (ring, [x, y]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/**
 * まとめたファイル（prefectures.json、municipalities.json）が、expected（コードから名前を引く表）と
 * 同じ Feature を過不足なく持ち、islands の島（[経度, 緯度]）を含むか
 */
const checkCombined = (file, expected, islands = {}) => {
  const json = readJson(file)
  if (json === INVALID) return
  if (json?.type !== 'FeatureCollection' || !Array.isArray(json.features)) {
    errors.push(`${file}: not a FeatureCollection`)
    return
  }
  const seen = new Map()
  for (const feature of json.features) {
    const { code, name } = feature?.properties || {}
    const g = feature?.geometry
    if (typeof code !== 'string' || typeof name !== 'string' || Object.keys(feature.properties).length !== 2) {
      errors.push(`${file}: properties must be only code and name (strings)`)
      return
    }
    if (seen.has(code)) errors.push(`${file}: ${code} appears twice`)
    if (!expected.has(code)) errors.push(`${file}: ${code} must not be included`)
    else if (expected.get(code) !== name) errors.push(`${file}: ${code} must be named ${expected.get(code)}, got ${name}`)
    if (feature.type !== 'Feature' || g?.type !== 'MultiPolygon' || !g.coordinates?.length ||
      !g.coordinates.every((p) => p.length > 0 && p.every((r) => r.length >= 4 && r.every(isPosition) && isClosed(r)))) {
      errors.push(`${file}: ${code} must be a MultiPolygon with closed rings within Japan`)
      return
    }
    seen.set(code, g.coordinates)
  }
  for (const code of expected.keys()) if (!seen.has(code)) errors.push(`${file}: ${code} is missing`)
  for (const [island, [code, x, y]] of Object.entries(islands)) {
    // 間引いた形なので、点が島の中に無くても、島の縁が約 200 m 以内にあればよい
    const found = (seen.get(code) || []).some(([ring]) =>
      contains(ring, [x, y]) || ring.some(([px, py]) => Math.hypot(px - x, py - y) < 0.002))
    if (!found) errors.push(`${file}: ${island} is missing from ${code}`)
  }
}

const prefNames = new Map()
const adminNames = new Map()

let prefFiles = 0
for (const pref of fs.readdirSync(docs)) {
  const dir = path.join(docs, pref)
  if (!fs.statSync(dir).isDirectory()) {
    // 都道府県の範囲: docs/<prefCode>.json。見せる範囲 view（[西, 南, 東, 北]）を持つ
    if (!pref.endsWith('.json') || pref === 'prefectures.json') continue
    files++
    prefFiles++
    if (!/^(0[1-9]|[1-3]\d|4[0-7])\.json$/.test(pref)) errors.push(`${pref}: file name is not a prefecture code (01-47)`)
    const json = readJson(pref)
    if (json === INVALID) continue
    checkFeatures(pref, json)
    prefNames.set(pref.slice(0, 2), json?.features?.[0]?.properties?.name)
    const v = json?.view
    if (!Array.isArray(v) || v.length !== 4 || !isPosition(v.slice(0, 2)) || !isPosition(v.slice(2)) || v[0] >= v[2] || v[1] >= v[3]) {
      errors.push(`${pref}: view must be [west, south, east, north] within Japan`)
    }
    continue
  }
  if (!/^\d{2}$/.test(pref)) errors.push(`${pref}: directory name is not a prefecture code`)
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json') || name === 'municipalities.json') continue
    files++
    const file = `${pref}/${name}`
    const code = name.slice(0, -5)
    if (!/^\d{5}$/.test(code) || !code.startsWith(pref)) errors.push(`${file}: file name is not an admin code of prefecture ${pref}`)
    if (code.endsWith('000')) errors.push(`${file}: unassigned area must not be published`)
    const json = readJson(file)
    if (json === INVALID) continue
    checkFeatures(file, json)
    if (!ABOLISHED.includes(code)) adminNames.set(code, json?.features?.[0]?.properties?.name)
  }
}

checkCombined('prefectures.json', prefNames, {
  国後島: ['01', 145.85, 44.1],
  択捉島: ['01', 147.9, 45.05],
  色丹島: ['01', 146.75, 43.8],
  '志発島（歯舞群島）': ['01', 146.15, 43.5],
  竹島: ['32', 131.866, 37.2415],
  '魚釣島（尖閣諸島）': ['47', 123.475, 25.745],
  '大正島（尖閣諸島）': ['47', 124.56, 25.9225],
  沖ノ鳥島: ['13', 136.0699, 20.4252],
  南鳥島: ['13', 153.98, 24.287],
})
const MUNICIPALITY_ISLANDS = {
  '01': { 国後島: ['01696', 145.75, 44.0], 色丹島: ['01695', 146.75, 43.8], '志発島（歯舞群島）': ['01223', 146.15, 43.5] },
  13: { 沖ノ鳥島: ['13421', 136.0699, 20.4252], 南鳥島: ['13421', 153.98, 24.287] },
  32: { 竹島: ['32528', 131.866, 37.2415] },
  47: { '魚釣島（尖閣諸島）': ['47207', 123.475, 25.745], '大正島（尖閣諸島）': ['47207', 124.56, 25.9225] },
}
for (const pref of prefNames.keys()) {
  const expected = new Map([...adminNames].filter(([code]) => code.startsWith(pref)))
  checkCombined(`${pref}/municipalities.json`, expected, MUNICIPALITY_ISLANDS[pref])
}

if (prefFiles !== 47) errors.push(`expected 47 prefecture files, found ${prefFiles}`)
console.log(`checked ${files} files (${prefFiles} prefectures) and ${prefNames.size + 1} combined files`)
if (errors.length) {
  for (const e of errors.slice(0, 50)) console.error(e)
  console.error(`${errors.length} errors`)
  process.exit(1)
}
