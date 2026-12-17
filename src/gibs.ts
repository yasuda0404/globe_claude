/**
 * 地表画像レイヤー: NASA GIBS の WMS(EPSG:4326)から全球の正距円筒図法の画像を取得し、
 * 地球のテクスチャとして貼る。
 * レイヤー名と日付は GIBS の GetCapabilities で確認したもの。
 */
import { rampToCss, type Stop } from './colors';

const WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi';

export type GibsKind = 'nightlights' | 'ndvi';

export const GIBS_KINDS: Record<GibsKind, { label: string; layer: string }> = {
  nightlights: { label: '夜間光(VIIRS Black Marble)', layer: 'VIIRS_Black_Marble' },
  ndvi: { label: '植生指数 NDVI(MODIS 月平均)', layer: 'MODIS_Terra_L3_NDVI_Monthly' },
};

/** VIIRS_Black_Marble の TIME は 2012 年版と 2016 年版のみ */
export const NIGHT_YEARS = ['2016', '2012'];

/** MODIS_Terra_L3_NDVI_Monthly: 2000-03〜(2025-04 は欠落)。最新月は数週間遅れで公開される */
export const NDVI_FIRST = '2000-03';
export const NDVI_MISSING = new Set(['2025-04']);
export function ndviLatestMonth(now = new Date()): string {
  // 公開まで1か月半ほどかかるので、2か月前を既定にする
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  return d.toISOString().slice(0, 7);
}

function getMapUrl(layer: string, time: string, format: 'image/jpeg' | 'image/png', width: number) {
  const p = new URLSearchParams({
    SERVICE: 'WMS',
    REQUEST: 'GetMap',
    VERSION: '1.3.0',
    LAYERS: layer,
    STYLES: '',
    CRS: 'EPSG:4326',
    BBOX: '-90,-180,90,180', // WMS 1.3.0 の EPSG:4326 は 緯度,経度 の順
    WIDTH: String(width),
    HEIGHT: String(width / 2),
    FORMAT: format,
    TIME: time,
  });
  if (format === 'image/png') p.set('TRANSPARENT', 'TRUE');
  return `${WMS}?${p}`;
}

function loadImage(url: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('NASA GIBS から画像を取得できませんでした'));
    signal?.addEventListener('abort', () => {
      img.src = '';
      reject(new DOMException('aborted', 'AbortError'));
    });
    img.src = url;
  });
}

const cache = new Map<string, string>();

/**
 * 地球に貼る画像の URL を返す。
 * 夜間光は JPEG をそのまま使い、NDVI は海が透明な PNG なので濃紺の下地に重ねて1枚にする。
 */
export async function gibsTexture(kind: GibsKind, time: string, signal?: AbortSignal): Promise<string> {
  const key = `${kind}:${time}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let url: string;
  if (kind === 'nightlights') {
    url = getMapUrl(GIBS_KINDS.nightlights.layer, `${time}-01-01`, 'image/jpeg', 4096);
    await loadImage(url, signal); // 先に読み込んでおき、貼り替え時に黒くならないようにする
  } else {
    const img = await loadImage(getMapUrl(GIBS_KINDS.ndvi.layer, `${time}-01`, 'image/png', 4096), signal);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0b1a33';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) throw new Error('画像を作れませんでした');
    url = URL.createObjectURL(blob);
  }
  cache.set(key, url);
  return url;
}

// NDVI の凡例(GIBS の配色に近いもの)
export const NDVI_STOPS: Stop[] = [
  [0, '#d9cbb8'],
  [0.3, '#c8d08c'],
  [0.55, '#71b33c'],
  [0.8, '#1f8a13'],
  [1, '#0b5a0b'],
];
export const ndviLegendCss = rampToCss(NDVI_STOPS);
export const NIGHT_STOPS: Stop[] = [
  [0, '#05060f'],
  [0.4, '#2a2f5a'],
  [0.75, '#ffcf6b'],
  [1, '#fff7d6'],
];
export const nightLegendCss = rampToCss(NIGHT_STOPS);
