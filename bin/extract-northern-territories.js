#!/usr/bin/env node

// 北方領土の島の形を Natural Earth（1:1000 万の陸地 ne_10m_land、パブリックドメイン）から取り出し、
// src/northern-territories.json に書く。e-Stat の境界データには北方領土が入っていないため。
// ne_10m_land が持つのは陸地の形だけで、国や所属の情報は無い。名前と行政区域コードはここで付ける。

const fs = require('fs')
const path = require('path')

const root = path.dirname(__dirname)
const URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_land.geojson'

// 島の中の 1 点と、その島を含む行政区域。Natural Earth には村の境が無いので、
// 国後島と択捉島は、島にあるどの村のファイルにも島全体の形を入れる
const ISLANDS = [
  { island: '国後島', point: [145.85, 44.1], admins: ['01696', '01697'] },
  { island: '択捉島', point: [147.9, 45.05], admins: ['01698', '01699', '01700'] },
  { island: '色丹島', point: [146.75, 43.8], admins: ['01695'] },
  { island: '歯舞群島（志発島）', point: [146.15, 43.5], admins: ['01223'] },
  { island: '歯舞群島（多楽島）', point: [146.31, 43.635], admins: ['01223'] },
  { island: '歯舞群島（水晶島）', point: [145.91, 43.435], admins: ['01223'] },
  { island: '歯舞群島（勇留島）', point: [146.065, 43.425], admins: ['01223'] },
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

const round = (v) => Math.round(v * 1e5) / 1e5

const main = async () => {
  const res = await fetch(URL, { signal: AbortSignal.timeout(120000) })
  if (!res.ok) throw new Error(`${URL}: ${res.status}`)
  const land = await res.json()
  const polygons = land.features.flatMap(({ geometry: g }) =>
    g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates])
  const used = new Set()
  const features = ISLANDS.map(({ island, point, admins }) => {
    const found = polygons.filter((p) => contains(p[0], point))
    if (found.length !== 1) throw new Error(`${island}: expected 1 polygon, found ${found.length}`)
    if (used.has(found[0])) throw new Error(`${island}: polygon is already used by another island`)
    used.add(found[0])
    return {
      type: 'Feature',
      properties: { island, admins },
      geometry: { type: 'Polygon', coordinates: found[0].map((r) => r.map(([x, y]) => [round(x), round(y)])) },
    }
  })
  const out = path.join(root, 'src', 'northern-territories.json')
  fs.writeFileSync(out, `${JSON.stringify({ type: 'FeatureCollection', features })}\n`)
  console.log(`wrote ${features.length} islands to ${path.relative(root, out)}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
