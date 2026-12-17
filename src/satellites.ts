/**
 * 人工衛星レイヤー: CelesTrak の GP(軌道要素)データを取得し、
 * satellite.js(SGP4)で現在位置を計算する。
 * CelesTrak は同じデータの頻繁な再取得を禁じている(更新は数時間ごと)ので、
 * 取得結果はブラウザの Cache Storage に2時間保存して使い回す。
 */
import { json2satrec, propagate, gstime, eciToGeodetic, degreesLat, degreesLong, type OMMJsonObject, type SatRec } from 'satellite.js';

export const SAT_GROUPS = {
  stations: { label: '宇宙ステーション', color: '#ffffff', size: 3.2 },
  visual: { label: '明るい衛星', color: '#7cf0c8', size: 2.2 },
  'gps-ops': { label: 'GPS', color: '#ffd166', size: 3 },
  starlink: { label: 'Starlink', color: '#8fb4ff', size: 1.1 },
} as const;
export type SatGroup = keyof typeof SAT_GROUPS;

export interface Satellite {
  kind: 'satellite';
  group: SatGroup;
  name: string;
  noradId: number;
  satrec: SatRec;
  lat: number;
  lng: number;
  altKm: number;
  alt: number; // 地球半径比(実寸)
}

const EARTH_RADIUS_KM = 6371;
const CACHE_NAME = 'globe-celestrak-v1';
const CACHE_MS = 2 * 60 * 60 * 1000;

async function fetchGp(group: SatGroup, signal?: AbortSignal): Promise<OMMJsonObject[]> {
  const url = `https://celestrak.org/NORAD/elements/gp.php?GROUP=${group}&FORMAT=json`;
  const cache = 'caches' in window ? await caches.open(CACHE_NAME) : null;
  const hit = await cache?.match(url);
  const at = Number(hit?.headers.get('x-fetched-at'));
  if (hit && Date.now() - at < CACHE_MS) return hit.json();

  const res = await fetch(url, { signal });
  if (!res.ok) {
    if (hit) return hit.json(); // 古くても保存分があれば使う
    const msg = await res.text().catch(() => '');
    // 前回の取得以降データが更新されていないと 403 を返す(同じデータの再取得は2時間に1回まで)
    if (res.status === 403 && /not updated/i.test(msg))
      throw new Error(`${SAT_GROUPS[group].label}は前回の取得から更新されていないため、CelesTrak が再取得を断りました(最大2時間待ってから再度選んでください)`);
    throw new Error(`CelesTrak から取得できませんでした (HTTP ${res.status})`);
  }
  const text = await res.text();
  // データがない・取得制限中のときは JSON ではなく文章が返る
  if (!text.trimStart().startsWith('[')) {
    if (hit) return hit.json();
    throw new Error(`CelesTrak: ${text.slice(0, 120)}`);
  }
  await cache?.put(url, new Response(text, { headers: { 'content-type': 'application/json', 'x-fetched-at': String(Date.now()) } }));
  return JSON.parse(text) as OMMJsonObject[];
}

export async function loadSatellites(group: SatGroup, signal?: AbortSignal): Promise<Satellite[]> {
  const gp = await fetchGp(group, signal);
  const out: Satellite[] = [];
  for (const o of gp) {
    try {
      out.push({
        kind: 'satellite',
        group,
        name: o.OBJECT_NAME,
        noradId: Number(o.NORAD_CAT_ID),
        satrec: json2satrec(o),
        lat: 0,
        lng: 0,
        altKm: 0,
        alt: 0,
      });
    } catch {
      /* 読めない軌道要素は飛ばす */
    }
  }
  return out;
}

/** 時刻 date の位置を計算して書き込む。計算できなかった(落下済みなど)衛星は false */
export function updatePositions(list: Satellite[], date: Date): Satellite[] {
  const gmst = gstime(date);
  return list.filter((s) => {
    const pv = propagate(s.satrec, date);
    if (!pv || typeof pv.position !== 'object') return false;
    const geo = eciToGeodetic(pv.position, gmst);
    s.lat = degreesLat(geo.latitude);
    s.lng = degreesLong(geo.longitude);
    s.altKm = geo.height;
    s.alt = geo.height / EARTH_RADIUS_KM;
    return Number.isFinite(s.lat) && Number.isFinite(s.alt);
  });
}
