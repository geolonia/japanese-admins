// 都道府県のファイルの view（地図を合わせるための「見せる範囲」）を求める。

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
  ]
}

module.exports = { viewOf }
