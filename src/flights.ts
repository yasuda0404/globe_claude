/**
 * 航空機レイヤー: OpenSky Network の匿名 REST API(/api/states/all)から
 * 飛行中の機体の位置を取得する。
 * OpenSky はブラウザからの直接取得を CORS で許可していないため、
 * 開発サーバー(vite.config.ts の server.proxy)の /api/opensky を経由する。
 */
import { makeRamp, rampToCss, type Stop } from './colors';

export const OPENSKY_URL = `${import.meta.env.BASE_URL}api/opensky/states/all`;

export interface Aircraft {
  kind: 'aircraft';
  icao24: string;
  callsign: string;
  country: string;
  lat: number;
  lng: number;
  altM: number; // 気圧高度(なければ GPS 高度) m
  speed: number; // 対地速度 m/s
  track: number; // 進行方位(真北から時計回り、度)
  alt: number; // 表示用の高さ(地球半径比)
}

export interface FlightSnapshot {
  time: number; // データ時刻 epoch ms
  aircraft: Aircraft[];
  remaining: number | null; // 残りの API クレジット
}

// OpenSky の state vector(配列)の並び
type StateVector = [
  string, string | null, string, number | null, number | null, number | null, number | null,
  number | null, boolean, number | null, number | null, number | null, number[] | null,
  number | null, string | null, boolean, number,
];

/** 表示上の高さ。実寸(12km は地球半径の 0.2%)では見えないので強調する */
export const altToGlobe = (m: number) => 0.012 + (Math.max(0, m) / 13000) * 0.05;

export async function loadFlights(signal?: AbortSignal): Promise<FlightSnapshot> {
  const res = await fetch(OPENSKY_URL, { signal });
  if (res.status === 429) {
    const wait = Number(res.headers.get('X-Rate-Limit-Retry-After-Seconds'));
    throw new Error(
      `OpenSky の匿名利用の上限に達しました${Number.isFinite(wait) && wait > 0 ? `(あと約${Math.ceil(wait / 3600)}時間)` : ''}`,
    );
  }
  if (res.status === 404) throw new Error('OpenSky のプロキシが見つかりません(npm run dev / preview で開いてください)');
  if (!res.ok) throw new Error(`OpenSky から取得できませんでした (HTTP ${res.status})`);
  const json = (await res.json()) as { time: number; states: StateVector[] | null };
  const aircraft: Aircraft[] = [];
  for (const s of json.states ?? []) {
    const [icao24, callsign, country, , , lng, lat, baroAlt, onGround, speed, track, , , geoAlt] = s;
    if (onGround || lat == null || lng == null) continue;
    const altM = baroAlt ?? geoAlt ?? 0;
    aircraft.push({
      kind: 'aircraft',
      icao24,
      callsign: (callsign ?? '').trim(),
      country,
      lat,
      lng,
      altM,
      speed: speed ?? 0,
      track: track ?? 0,
      alt: altToGlobe(altM),
    });
  }
  const rem = res.headers.get('X-Rate-Limit-Remaining');
  return { time: json.time * 1000, aircraft, remaining: rem != null ? Number(rem) : null };
}

/** 取得後の経過時間ぶん、速度と方位から位置を進める(推測航法) */
export function advance(list: Aircraft[], seconds: number) {
  const R = 6371000;
  for (const a of list) {
    const d = (a.speed * seconds) / R; // 進んだ角距離(ラジアン)
    if (!d) continue;
    const brg = (a.track * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180;
    const lng1 = (a.lng * Math.PI) / 180;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
    const lng2 = lng1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    a.lat = (lat2 * 180) / Math.PI;
    a.lng = ((((lng2 * 180) / Math.PI + 540) % 360) - 180);
  }
}

// 高度による色分け(粒子は1グループ1色なので、高度帯ごとにグループを分ける)
export const ALT_BANDS = [0, 2000, 5000, 8000, 10000, 12000]; // 各帯の下限 m
export const ALT_MAX = 13000;
export const ALT_STOPS: Stop[] = [
  [0, '#ffe066'],
  [0.35, '#ff9f43'],
  [0.65, '#ff5e7e'],
  [1, '#b18cff'],
];
const altRamp = makeRamp(ALT_STOPS);
export const altLegendCss = rampToCss(ALT_STOPS);
/** 高度帯 i の代表色 */
export const bandColor = (i: number) => {
  const lo = ALT_BANDS[i];
  const hi = ALT_BANDS[i + 1] ?? ALT_MAX;
  return altRamp((lo + hi) / 2 / ALT_MAX);
};
export const bandOf = (altM: number) => {
  let i = 0;
  while (i < ALT_BANDS.length - 1 && altM >= ALT_BANDS[i + 1]) i++;
  return i;
};
