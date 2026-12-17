/** 色のグラデーションを作る小さなユーティリティ(外部ライブラリなし) */

export type Stop = [position: number, hex: string];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** stops は position 0〜1 の昇順。t(0〜1)に対応する色を rgb() 文字列で返す */
export function makeRamp(stops: Stop[]): (t: number) => string {
  const rgb = stops.map(([p, h]) => [p, hexToRgb(h)] as const);
  return (t: number) => {
    const x = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
    let i = 1;
    while (i < rgb.length - 1 && x > rgb[i][0]) i++;
    const [p0, c0] = rgb[i - 1];
    const [p1, c1] = rgb[i];
    const f = p1 === p0 ? 0 : (x - p0) / (p1 - p0);
    const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * f));
    return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  };
}

/** 凡例用の CSS linear-gradient */
export function rampToCss(stops: Stop[]): string {
  return `linear-gradient(to right, ${stops.map(([p, h]) => `${h} ${(p * 100).toFixed(1)}%`).join(', ')})`;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
