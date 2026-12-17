import Globe from 'globe.gl';
import './style.css';
import { escapeHtml } from './colors';
import {
  QUAKE_FEEDS,
  type Quake,
  type QuakeFeed,
  loadQuakes,
  depthColor,
  depthLegendCss,
  magToAltitude,
  magToRadius,
} from './earthquakes';
import {
  INDICATORS,
  type CountryFeature,
  loadCountryShapes,
  loadIndicator,
  makeNormalizer,
  valueColor,
  valueLegendCss,
} from './countries';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tex = (name: string) => `${import.meta.env.BASE_URL}textures/${name}`;

// ---------- 地球本体 ----------
const container = $<HTMLDivElement>('globe');
const globe = new Globe(container)
  .globeImageUrl(tex('earth-blue-marble.jpg'))
  .bumpImageUrl(tex('earth-topology.png'))
  .backgroundImageUrl(tex('night-sky.png'))
  .atmosphereColor('#7cc4ff')
  .atmosphereAltitude(0.18)
  .pointOfView({ lat: 30, lng: 140, altitude: 2.3 });

const controls = globe.controls();
controls.autoRotate = true;
controls.autoRotateSpeed = 0.35;

// 広い画面では右側のパネルにかからないよう、地球を少し左へずらす
const fit = () =>
  globe
    .width(window.innerWidth)
    .height(window.innerHeight)
    .globeOffset(window.innerWidth > 900 ? [-160, 0] : [0, 0]);
window.addEventListener('resize', fit);
fit();

const status = $<HTMLParagraphElement>('status');
const setStatus = (msg: string, isError = false) => {
  status.textContent = msg;
  status.classList.toggle('error', isError);
};

// ---------- 地震レイヤー ----------
const quakeState = { on: true, feed: 'all_day' as QuakeFeed, minMag: 0, all: [] as Quake[], ctl: null as AbortController | null };
const timeFmt = new Intl.DateTimeFormat('ja-JP', { dateStyle: 'medium', timeStyle: 'short' });
const asQuake = (o: object) => o as Quake;

globe
  .pointLat((d) => asQuake(d).lat)
  .pointLng((d) => asQuake(d).lng)
  .pointAltitude((d) => magToAltitude(asQuake(d).mag))
  .pointRadius((d) => magToRadius(asQuake(d).mag))
  .pointColor((d) => depthColor(Math.sqrt(Math.min(asQuake(d).depth, 700) / 700)))
  .pointResolution(8)
  .pointsTransitionDuration(600)
  .pointLabel((d) => {
    const q = asQuake(d);
    return `<div class="tip">
      <div class="tip-title">M${q.mag.toFixed(1)} ${escapeHtml(q.place)}</div>
      <div>深さ ${q.depth.toFixed(0)} km</div>
      <div>${timeFmt.format(q.time)}</div>
      ${q.tsunami ? '<div class="tip-warn">津波情報あり</div>' : ''}
      <div class="tip-hint">クリックで USGS の詳細を開く</div>
    </div>`;
  })
  .onPointClick((d) => {
    const url = asQuake(d).url;
    if (url.startsWith('https://')) window.open(url, '_blank', 'noopener');
  })
  // 規模の大きい地震に波紋を出す
  .ringLat((d) => asQuake(d).lat)
  .ringLng((d) => asQuake(d).lng)
  .ringMaxRadius((d) => asQuake(d).mag * 0.9)
  .ringPropagationSpeed(2)
  .ringRepeatPeriod(1400)
  .ringColor(() => (t: number) => `rgba(255, 120, 80, ${1 - t})`);

function renderQuakes() {
  const shown = quakeState.on ? quakeState.all.filter((q) => q.mag >= quakeState.minMag) : [];
  const big = shown.filter((q) => q.mag >= 5).slice(-40);
  globe.pointsData(shown).ringsData(big);
  const maxQ = shown.length ? shown[shown.length - 1] : null;
  $('quakes-count').textContent = quakeState.all.length
    ? `${shown.length} 件を表示${maxQ ? `(最大 M${maxQ.mag.toFixed(1)})` : ''}`
    : '';
}

async function refreshQuakes() {
  quakeState.ctl?.abort();
  const ctl = (quakeState.ctl = new AbortController());
  $('quakes-count').textContent = '読み込み中…';
  try {
    quakeState.all = await loadQuakes(quakeState.feed, ctl.signal);
    renderQuakes();
  } catch (e) {
    if (ctl.signal.aborted) return;
    $('quakes-count').textContent = '取得に失敗しました';
    setStatus(`地震: ${(e as Error).message}`, true);
  }
}

// ---------- 国別統計レイヤー ----------
const countries = loadCountryShapes();
const countryState = { on: true, indicator: INDICATORS[0], extrude: false, hovered: null as CountryFeature | null, norm: (_v: number) => 0, ctl: null as AbortController | null };
const asCountry = (o: object) => o as CountryFeature;

const capColor = (f: CountryFeature) => {
  const v = f.properties.value;
  if (f === countryState.hovered) return 'rgba(120, 200, 255, 0.95)';
  return v == null ? 'rgba(130, 130, 130, 0.35)' : valueColor(countryState.norm(v));
};
const polyAltitude = (f: CountryFeature) => {
  const v = f.properties.value;
  const base = countryState.extrude && v != null ? 0.006 + countryState.norm(v) * 0.22 : 0.006;
  return f === countryState.hovered ? base + 0.01 : base;
};

globe
  .polygonCapColor((d) => capColor(asCountry(d)))
  .polygonSideColor(() => 'rgba(60, 40, 20, 0.35)')
  .polygonStrokeColor(() => 'rgba(30, 30, 30, 0.6)')
  .polygonAltitude((d) => polyAltitude(asCountry(d)))
  .polygonsTransitionDuration(500)
  .polygonLabel((d) => {
    const p = asCountry(d).properties;
    const ind = countryState.indicator;
    const val = p.value == null ? 'データなし' : `${ind.format(p.value)}<span class="tip-year">(${p.year}年)</span>`;
    return `<div class="tip">
      <div class="tip-title">${escapeHtml(p.nameJa)}</div>
      <div>${ind.label}: ${val}</div>
    </div>`;
  })
  .onPolygonHover((d) => {
    countryState.hovered = d ? asCountry(d) : null;
    // 色と高さのアクセサを差し直して再描画させる
    globe.polygonCapColor(globe.polygonCapColor()).polygonAltitude(globe.polygonAltitude());
  });

function renderCountries() {
  globe.polygonsData(countryState.on ? countries : []);
}

async function refreshCountries() {
  countryState.ctl?.abort();
  const ctl = (countryState.ctl = new AbortController());
  const ind = countryState.indicator;
  $('countries-count').textContent = '読み込み中…';
  try {
    const data = await loadIndicator(ind.code, ctl.signal);
    const years = new Set<string>();
    for (const f of countries) {
      const r = f.properties.iso3 ? data.get(f.properties.iso3) : undefined;
      f.properties.value = r?.value ?? null;
      f.properties.year = r?.year ?? null;
      if (r) years.add(r.year);
    }
    const values = countries.map((f) => f.properties.value).filter((v): v is number => v != null);
    const { min, max, norm } = makeNormalizer(values, ind.scale);
    countryState.norm = norm;
    const sortedYears = [...years].sort();
    $('countries-count').textContent = `${values.length} か国・地域(${sortedYears.length > 1 ? `${sortedYears[0]}〜${sortedYears.at(-1)}` : sortedYears[0] ?? '-'}年の最新値)`;
    $('countries-legend-title').textContent = `${ind.label}${ind.scale === 'log' ? '(対数スケール)' : ''}`;
    $('countries-legend-min').textContent = values.length ? ind.format(min) : '';
    $('countries-legend-max').textContent = values.length ? ind.format(max) : '';
    renderCountries();
    globe.polygonCapColor(globe.polygonCapColor()).polygonAltitude(globe.polygonAltitude());
  } catch (e) {
    if (ctl.signal.aborted) return;
    $('countries-count').textContent = '取得に失敗しました';
    setStatus(`国別統計: ${(e as Error).message}`, true);
  }
}

// ---------- UI ----------
function setupUi() {
  const feedSel = $<HTMLSelectElement>('quakes-feed');
  for (const [k, label] of Object.entries(QUAKE_FEEDS)) feedSel.add(new Option(label, k));
  feedSel.value = quakeState.feed;
  feedSel.addEventListener('change', () => {
    quakeState.feed = feedSel.value as QuakeFeed;
    refreshQuakes();
  });

  const minMag = $<HTMLInputElement>('quakes-minmag');
  const minMagOut = $<HTMLOutputElement>('quakes-minmag-out');
  minMag.addEventListener('input', () => {
    quakeState.minMag = Number(minMag.value);
    minMagOut.textContent = quakeState.minMag.toFixed(1);
    renderQuakes();
  });

  const qOn = $<HTMLInputElement>('quakes-on');
  qOn.addEventListener('change', () => {
    quakeState.on = qOn.checked;
    $('layer-quakes').classList.toggle('off', !qOn.checked);
    renderQuakes();
  });
  $('quakes-legend-bar').style.background = depthLegendCss;

  const indSel = $<HTMLSelectElement>('countries-indicator');
  INDICATORS.forEach((ind, i) => indSel.add(new Option(ind.label, String(i))));
  indSel.addEventListener('change', () => {
    countryState.indicator = INDICATORS[Number(indSel.value)];
    refreshCountries();
  });

  const cOn = $<HTMLInputElement>('countries-on');
  cOn.addEventListener('change', () => {
    countryState.on = cOn.checked;
    $('layer-countries').classList.toggle('off', !cOn.checked);
    renderCountries();
  });

  const c3d = $<HTMLInputElement>('countries-3d');
  c3d.addEventListener('change', () => {
    countryState.extrude = c3d.checked;
    globe.polygonAltitude(globe.polygonAltitude());
  });
  $('countries-legend-bar').style.background = valueLegendCss;

  const rot = $<HTMLInputElement>('auto-rotate');
  rot.addEventListener('change', () => (controls.autoRotate = rot.checked));

  const night = $<HTMLInputElement>('night');
  night.addEventListener('change', () =>
    globe.globeImageUrl(tex(night.checked ? 'earth-night.jpg' : 'earth-blue-marble.jpg')),
  );
}

setupUi();
refreshQuakes();
refreshCountries();
// 地震は5分ごとに更新(USGS のフィードは1分ごとに更新される)
setInterval(() => quakeState.on && refreshQuakes(), 5 * 60 * 1000);
