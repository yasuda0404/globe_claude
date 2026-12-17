/** 地震レイヤー: USGS の GeoJSON フィードを取得して整形する */
import { makeRamp, rampToCss, type Stop } from './colors';

export const QUAKE_FEEDS = {
  all_day: '過去24時間(すべて)',
  '2.5_week': '過去7日間(M2.5以上)',
  '4.5_month': '過去30日間(M4.5以上)',
} as const;
export type QuakeFeed = keyof typeof QUAKE_FEEDS;

export interface Quake {
  id: string;
  lat: number;
  lng: number;
  depth: number; // km
  mag: number;
  place: string;
  time: number; // epoch ms
  url: string;
  tsunami: boolean;
}

interface UsgsFeature {
  id: string;
  geometry: { coordinates: [number, number, number] } | null;
  properties: { mag: number | null; place: string | null; time: number; url: string; tsunami: number };
}

export async function loadQuakes(feed: QuakeFeed, signal?: AbortSignal): Promise<Quake[]> {
  const url = `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/${feed}.geojson`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`USGS から取得できませんでした (HTTP ${res.status})`);
  const json = (await res.json()) as { features: UsgsFeature[] };
  return json.features
    .filter((f) => f.geometry && f.properties.mag != null)
    .map((f) => {
      const [lng, lat, depth] = f.geometry!.coordinates;
      return {
        id: f.id,
        lat,
        lng,
        depth: Math.max(0, depth),
        mag: f.properties.mag!,
        place: f.properties.place ?? '(場所不明)',
        time: f.properties.time,
        url: f.properties.url,
        tsunami: f.properties.tsunami === 1,
      };
    })
    // 小さい地震を先に描いて、大きい地震が上に来るようにする
    .sort((a, b) => a.mag - b.mag);
}

/** 深さ 0〜700km を 0〜1 に。浅い地震ほど細かく色分けしたいので平方根スケール */
export const depthToT = (depth: number) => Math.sqrt(Math.min(depth, 700) / 700);

export const DEPTH_STOPS: Stop[] = [
  [0, '#ff3b30'],
  [depthToT(35), '#ff9500'],
  [depthToT(70), '#ffd60a'],
  [depthToT(300), '#30d158'],
  [1, '#0a84ff'],
];
export const depthColor = makeRamp(DEPTH_STOPS);
export const depthLegendCss = rampToCss(DEPTH_STOPS);

/** 規模を柱の高さに。マグニチュードは対数なので2乗で差を強調する */
export const magToAltitude = (mag: number) => 0.005 + Math.max(0, mag) ** 2 / 320;
export const magToRadius = (mag: number) => 0.12 + Math.max(0, mag) * 0.06;
