#!/usr/bin/env node

// 行政区域コードから名前（都道府県・郡・市区町村・区）を引く表 src/names.json を作る。
// e-Stat の境界データには郡名が無いので、Geolonia 住所データ（デジタル庁「アドレス・ベース・レジストリ」を加工）から取る。

const fs = require('fs')
const path = require('path')

const root = path.dirname(__dirname)
const URL = 'https://japanese-addresses-v2.geoloniamaps.com/api/ja.json'

// 廃止されたコード。今の住所データには無いので、ここに書く
const ABOLISHED = {
  22131: '静岡県浜松市中区',
  22132: '静岡県浜松市東区',
  22133: '静岡県浜松市西区',
  22134: '静岡県浜松市南区',
  22135: '静岡県浜松市北区',
  22136: '静岡県浜松市浜北区',
  22137: '静岡県浜松市天竜区',
}

const main = async () => {
  const res = await fetch(URL, { signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error(`${URL}: ${res.status}`)
  const { data } = await res.json()
  const names = { ...ABOLISHED }
  for (const { pref, cities } of data) {
    for (const { code, county, city, ward } of cities) {
      // 6 桁の全国地方公共団体コードの最後の 1 桁は検査数字
      const admin = String(code).padStart(6, '0').slice(0, 5)
      if (names[admin]) throw new Error(`${admin} appeared twice`)
      names[admin] = `${pref}${county || ''}${city}${ward || ''}`
    }
  }
  const sorted = Object.fromEntries(Object.keys(names).sort().map((k) => [`c${k}`, names[k]]))
  const json = JSON.stringify(sorted, null, 2).replace(/"c(\d{5})"/g, '"$1"')
  fs.writeFileSync(path.join(root, 'src', 'names.json'), `${json}\n`)
  console.log(`wrote ${Object.keys(names).length} names`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
