/**
 * 風・気温レイヤー: Open-Meteo の予報 API(GFS などの数値予報モデル)から、
 * 10度ごとの格子点の「現在の気温・風」を取得し、
 * 気温は 5度タイルの塗り分け、風は流線(アニメーションする線)にする。
 */
import { makeRamp, rampToCss, type Stop } from './colors';

const STEP = 10; // 取得する格子の間隔(度)
const LATS = range(-80, 80, STEP); // 極は経線が集まるので ±80 度まで
const LNGS = range(-180, 180 - STEP, STEP);

// 1回の取得で 612 地点 = Open-Meteo の 612 回分。1分あたり600回・1時間あたり5000回の
// 無料枠を使い切らないよう、取得結果は1時間ブラウザに保存して使い回す
const CACHE_KEY = 'globe.weather.v1';
const CACHE_MS = 60 * 60 * 1000;

function range(from: number, to: number, step: number) {
  const out: number[] = [];
  for (let v = from; v <= to; v += step) out.push(v);
  return out;
}

export interface WeatherGrid {
  time: string; // 観測(予報)時刻 ISO
  fetchedAt: number;
  temp: number[][]; // [latIdx][lngIdx] ℃
  u: number[][]; // 東向き成分 m/s
  v: number[][]; // 北向き成分 m/s
}

interface OmRow {
  current: { time: string; temperature_2m: number | null; wind_speed_10m: number | null; wind_direction_10m: number | null };
}

export async function loadWeather(signal?: AbortSignal): Promise<WeatherGrid> {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as WeatherGrid | null;
    if (cached && Date.now() - cached.fetchedAt < CACHE_MS) return cached;
  } catch {
    /* 壊れたキャッシュは無視 */
  }
  const lat: number[] = [];
  const lng: number[] = [];
  for (const a of LATS) for (const o of LNGS) (lat.push(a), lng.push(o));
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat.join(',')}&longitude=${lng.join(',')}` +
    '&current=temperature_2m,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms';
  const res = await fetch(url, { signal });
  if (res.status === 429) throw new Error('Open-Meteo の利用上限に達しました。しばらくしてから再度お試しください');
  if (!res.ok) throw new Error(`Open-Meteo から取得できませんでした (HTTP ${res.status})`);
  const rows = (await res.json()) as OmRow[];
  if (!Array.isArray(rows) || rows.length !== lat.length) throw new Error('Open-Meteo の応答を読み取れませんでした');

  const grid: WeatherGrid = { time: rows[0].current.time, fetchedAt: Date.now(), temp: [], u: [], v: [] };
  rows.forEach((r, i) => {
    const li = Math.floor(i / LNGS.length);
    const oi = i % LNGS.length;
    (grid.temp[li] ??= [])[oi] = r.current.temperature_2m ?? NaN;
    const s = r.current.wind_speed_10m ?? 0;
    // 風向は「吹いてくる方位」なので、吹いていく向きは +180度
    const rad = ((r.current.wind_direction_10m ?? 0) * Math.PI) / 180;
    (grid.u[li] ??= [])[oi] = -s * Math.sin(rad);
    (grid.v[li] ??= [])[oi] = -s * Math.cos(rad);
  });
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(grid));
  } catch {
    /* 保存できなくても表示には影響しない */
  }
  return grid;
}

/** 格子を双線形補間して任意の地点の値を得る(経度は日付変更線をまたいで循環) */
function sample(field: number[][], lat: number, lng: number): number {
  const fy = (Math.min(Math.max(lat, LATS[0]), LATS.at(-1)!) - LATS[0]) / STEP;
  const y0 = Math.min(Math.floor(fy), LATS.length - 2);
  const ty = fy - y0;
  const fx = ((((lng - LNGS[0]) % 360) + 360) % 360) / STEP;
  const x0 = Math.floor(fx) % LNGS.length;
  const x1 = (x0 + 1) % LNGS.length;
  const tx = fx - Math.floor(fx);
  const a = field[y0][x0] * (1 - tx) + field[y0][x1] * tx;
  const b = field[y0 + 1][x0] * (1 - tx) + field[y0 + 1][x1] * tx;
  return a * (1 - ty) + b * ty;
}

// ---------- 気温タイル ----------
export interface TempTile {
  lat: number; // 中心
  lng: number;
  temp: number;
}
export const TILE_DEG = 5;

export function tempTiles(g: WeatherGrid): TempTile[] {
  const out: TempTile[] = [];
  for (let lat = -85 + TILE_DEG / 2; lat < 85; lat += TILE_DEG)
    for (let lng = -180 + TILE_DEG / 2; lng < 180; lng += TILE_DEG) {
      const temp = sample(g.temp, lat, lng);
      if (Number.isFinite(temp)) out.push({ lat, lng, temp });
    }
  return out;
}

export const TEMP_MIN = -40;
export const TEMP_MAX = 40;
export const TEMP_STOPS: Stop[] = [
  [0, '#3b0f70'],
  [0.25, '#2c7bb6'],
  [0.45, '#abd9e9'],
  [0.5, '#f7f7f7'],
  [0.62, '#fee090'],
  [0.8, '#f46d43'],
  [1, '#a50026'],
];
const tempRamp = makeRamp(TEMP_STOPS);
export const tempColor = (t: number) => tempRamp((t - TEMP_MIN) / (TEMP_MAX - TEMP_MIN));
export const tempLegendCss = rampToCss(TEMP_STOPS);

// ---------- 風の流線 ----------
export interface WindLine {
  points: [lat: number, lng: number][];
  speed: number; // 起点の風速 m/s
}

const SEED_DEG = 7;
const STEPS = 16;
const DEG_PER_MS = 0.1; // 1ステップで進む距離(度)/ 風速(m/s)

/** 格子状に置いた起点から風に沿って線を伸ばす */
export function windLines(g: WeatherGrid): WindLine[] {
  const out: WindLine[] = [];
  for (let lat0 = -77; lat0 <= 77; lat0 += SEED_DEG)
    for (let lng0 = -180; lng0 < 180; lng0 += SEED_DEG) {
      // 起点を少しずらして格子模様を目立たなくする
      let lat = lat0 + ((lng0 * 7) % 5) * 0.4;
      let lng = lng0 + ((lat0 * 3) % 5) * 0.5;
      const u0 = sample(g.u, lat, lng);
      const v0 = sample(g.v, lat, lng);
      const speed = Math.hypot(u0, v0);
      if (!Number.isFinite(speed) || speed < 0.5) continue;
      const pts: [number, number][] = [[lat, lng]];
      for (let i = 0; i < STEPS; i++) {
        const u = sample(g.u, lat, lng);
        const v = sample(g.v, lat, lng);
        lat += v * DEG_PER_MS;
        lng += (u * DEG_PER_MS) / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
        if (Math.abs(lat) > 84) break;
        pts.push([lat, lng]);
      }
      if (pts.length > 2) out.push({ points: pts, speed });
    }
  return out;
}

export const WIND_STOPS: Stop[] = [
  [0, '#e0f3ff'],
  [0.4, '#7cc4ff'],
  [0.7, '#c58bff'],
  [1, '#ff5fa2'],
];
export const WIND_MAX = 20; // m/s
const windRamp = makeRamp(WIND_STOPS);
export const windColor = (s: number) => windRamp(s / WIND_MAX);
export const windLegendCss = rampToCss(WIND_STOPS);
