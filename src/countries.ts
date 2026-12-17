/** 国別統計レイヤー: 国境ポリゴン(Natural Earth/world-atlas)と World Bank の指標を結びつける */
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import isoCountries, { type LocaleData } from 'i18n-iso-countries';
import ja from 'i18n-iso-countries/langs/ja.json';
import topo from 'world-atlas/countries-110m.json';
import { makeRamp, rampToCss, type Stop } from './colors';

isoCountries.registerLocale(ja as LocaleData);

export interface CountryProps {
  name: string; // 英語名(world-atlas)
  nameJa: string;
  iso3: string | null;
  value: number | null;
  year: string | null;
}
export type CountryFeature = Feature<Polygon | MultiPolygon, CountryProps>;

// world-atlas に ISO 番号がない地域を ISO3 / World Bank コードに対応づける
const NAME_TO_ISO3: Record<string, string> = { Kosovo: 'XKX', 'N. Cyprus': 'CYP', Somaliland: 'SOM' };

export function loadCountryShapes(): CountryFeature[] {
  const t = topo as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
  const fc = feature(t, t.objects.countries);
  return fc.features.map((f) => {
    const name = f.properties?.name ?? '';
    const iso3 = (f.id != null ? isoCountries.numericToAlpha3(String(f.id)) : undefined) ?? NAME_TO_ISO3[name] ?? null;
    const nameJa = (iso3 && isoCountries.getName(iso3, 'ja')) || name;
    return {
      type: 'Feature',
      id: f.id,
      geometry: f.geometry as Polygon | MultiPolygon,
      properties: { name, nameJa, iso3, value: null, year: null },
    };
  });
}

export interface Indicator {
  code: string;
  label: string;
  unit: string;
  scale: 'log' | 'linear';
  format: (v: number) => string;
}

const nf = (digits: number) => new Intl.NumberFormat('ja-JP', { maximumFractionDigits: digits });
const formatPeople = (v: number) =>
  v >= 1e8 ? `${nf(2).format(v / 1e8)}億人` : v >= 1e4 ? `${nf(0).format(v / 1e4)}万人` : `${nf(0).format(v)}人`;
const formatUsdBig = (v: number) =>
  v >= 1e12 ? `${nf(2).format(v / 1e12)}兆ドル` : v >= 1e8 ? `${nf(0).format(v / 1e8)}億ドル` : `${nf(0).format(v)}ドル`;

export const INDICATORS: Indicator[] = [
  { code: 'SP.POP.TOTL', label: '人口', unit: '人', scale: 'log', format: formatPeople },
  { code: 'NY.GDP.PCAP.CD', label: '1人あたりGDP', unit: 'US$', scale: 'log', format: (v) => `${nf(0).format(v)}ドル` },
  { code: 'NY.GDP.MKTP.CD', label: 'GDP(名目)', unit: 'US$', scale: 'log', format: formatUsdBig },
  {
    code: 'EN.GHG.CO2.PC.CE.AR5',
    label: '1人あたりCO2排出量',
    unit: 't',
    scale: 'log',
    format: (v) => `${nf(2).format(v)} t`,
  },
  { code: 'SP.DYN.LE00.IN', label: '平均寿命', unit: '歳', scale: 'linear', format: (v) => `${nf(1).format(v)}歳` },
];

interface WbRow {
  countryiso3code: string;
  date: string;
  value: number | null;
}

/** 各国の「最新の値」を取得する(mrnev=1: 空でない最新1件) */
export async function loadIndicator(code: string, signal?: AbortSignal): Promise<Map<string, { value: number; year: string }>> {
  const url = `https://api.worldbank.org/v2/country/all/indicator/${encodeURIComponent(code)}?format=json&per_page=500&mrnev=1`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`World Bank から取得できませんでした (HTTP ${res.status})`);
  const json = (await res.json()) as [unknown, WbRow[] | null];
  if (!Array.isArray(json) || !Array.isArray(json[1])) throw new Error('World Bank の応答を読み取れませんでした');
  const out = new Map<string, { value: number; year: string }>();
  for (const r of json[1]) {
    if (r.countryiso3code && r.value != null) out.set(r.countryiso3code, { value: r.value, year: r.date });
  }
  return out;
}

export const VALUE_STOPS: Stop[] = [
  [0, '#fff7bc'],
  [0.25, '#fec44f'],
  [0.5, '#fe9929'],
  [0.75, '#d95f0e'],
  [1, '#7f2704'],
];
export const valueColor = makeRamp(VALUE_STOPS);
export const valueLegendCss = rampToCss(VALUE_STOPS);

/** 値の範囲から 0〜1 への正規化関数を作る */
export function makeNormalizer(values: number[], scale: Indicator['scale']) {
  const vs = values.filter((v) => Number.isFinite(v) && (scale === 'linear' || v > 0));
  if (vs.length === 0) return { min: 0, max: 0, norm: () => 0 };
  const f = scale === 'log' ? Math.log10 : (v: number) => v;
  const min = Math.min(...vs);
  const max = Math.max(...vs);
  const fmin = f(min);
  const span = f(max) - fmin || 1;
  return { min, max, norm: (v: number) => (f(Math.max(v, min)) - fmin) / span };
}
