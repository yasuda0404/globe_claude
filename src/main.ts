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
import {
  type WeatherGrid,
  type TempTile,
  type WindLine,
  TILE_DEG,
  loadWeather,
  tempTiles,
  windLines,
  tempColor,
  tempLegendCss,
  windColor,
  windLegendCss,
} from './weather';
import { type Aircraft, type FlightSnapshot, loadFlights, advance, ALT_BANDS, bandColor, bandOf, altLegendCss } from './flights';
import { SAT_GROUPS, type SatGroup, type Satellite, loadSatellites, updatePositions } from './satellites';
import {
  GIBS_KINDS,
  type GibsKind,
  NIGHT_YEARS,
  NDVI_FIRST,
  NDVI_MISSING,
  ndviLatestMonth,
  gibsTexture,
  ndviLegendCss,
  nightLegendCss,
} from './gibs';
import { MeshLambertMaterial } from 'three';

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

// ---------- 風・気温レイヤー ----------
const weatherState = {
  on: false,
  temp: true,
  wind: true,
  grid: null as WeatherGrid | null,
  tiles: [] as TempTile[],
  lines: [] as WindLine[],
  ctl: null as AbortController | null,
};
const tileMaterials = new Map<string, MeshLambertMaterial>();
const tileMaterial = (color: string) => {
  let m = tileMaterials.get(color);
  if (!m) tileMaterials.set(color, (m = new MeshLambertMaterial({ color, transparent: true, opacity: 0.38, depthWrite: false })));
  return m;
};
const asTile = (o: object) => o as TempTile;
const asLine = (o: object) => o as WindLine;
const speedRgba = (s: number, a: number) => windColor(s).replace('rgb(', 'rgba(').replace(')', `, ${a})`);

globe
  .tileLat((d) => asTile(d).lat)
  .tileLng((d) => asTile(d).lng)
  .tileWidth(TILE_DEG)
  .tileHeight(TILE_DEG)
  .tileAltitude(0.009)
  .tileMaterial((d) => tileMaterial(tempColor(Math.round(asTile(d).temp))))
  .tilesTransitionDuration(0)
  .tileLabel((d) => `<div class="tip"><div class="tip-title">気温 ${asTile(d).temp.toFixed(1)}℃</div>
    <div class="tip-hint">${asTile(d).lat.toFixed(1)}°, ${asTile(d).lng.toFixed(1)}° 付近(格子から補間)</div></div>`)
  .pathPoints((d) => asLine(d).points)
  .pathPointLat((p) => (p as [number, number])[0])
  .pathPointLng((p) => (p as [number, number])[1])
  .pathPointAlt(0.014)
  .pathColor((d: object) => [speedRgba(asLine(d).speed, 0), speedRgba(asLine(d).speed, 1)])
  .pathStroke(0.28)
  .pathDashLength(0.5)
  .pathDashGap(0.5)
  .pathDashInitialGap(() => Math.random())
  .pathDashAnimateTime(2600)
  .pathTransitionDuration(0);

function renderWeather() {
  const on = weatherState.on && weatherState.grid;
  globe.tilesData(on && weatherState.temp ? weatherState.tiles : []);
  globe.pathsData(on && weatherState.wind ? weatherState.lines : []);
}

async function refreshWeather() {
  weatherState.ctl?.abort();
  const ctl = (weatherState.ctl = new AbortController());
  $('weather-count').textContent = '読み込み中…';
  try {
    const g = await loadWeather(ctl.signal);
    weatherState.grid = g;
    weatherState.tiles = tempTiles(g);
    weatherState.lines = windLines(g);
    const t = new Date(`${g.time}Z`);
    $('weather-count').textContent = `${timeFmt.format(t)} 時点(10度格子・${weatherState.lines.length} 本の流線)`;
    renderWeather();
  } catch (e) {
    if (ctl.signal.aborted) return;
    $('weather-count').textContent = '取得に失敗しました';
    setStatus(`風・気温: ${(e as Error).message}`, true);
  }
}

// ---------- 航空機・人工衛星(粒子レイヤーを共有) ----------
type Mover = Aircraft | Satellite;
// globe.gl は粒子グループのデータが「配列そのもの」のときだけ、ホバーした1粒を特定できる
type ParticleSet = Mover[] & { color: string; size: number };
const makeSet = (color: string, size: number): ParticleSet => Object.assign([] as Mover[], { color, size });
const fillSet = (set: ParticleSet, items: Mover[]) => {
  set.length = 0;
  for (const m of items) set.push(m);
};
const flightState = {
  on: false,
  auto: false,
  snap: null as FlightSnapshot | null,
  movedAt: 0,
  loading: false,
  ctl: null as AbortController | null,
};
const flightSets: ParticleSet[] = ALT_BANDS.map((_, i) => makeSet(bandColor(i), 1.1));
const satState = { on: false, groups: new Set<SatGroup>(['stations']), data: new Map<SatGroup, Satellite[]>(), shown: new Map<SatGroup, Satellite[]>() };
const satSets = new Map<SatGroup, ParticleSet>(
  (Object.keys(SAT_GROUPS) as SatGroup[]).map((g) => [g, makeSet(SAT_GROUPS[g].color, SAT_GROUPS[g].size)]),
);
const asMover = (o: object) => o as Mover;
const asSet = (o: object) => o as ParticleSet;
const kmFmt = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 0 });

globe
  .particleLat((p) => asMover(p).lat)
  .particleLng((p) => asMover(p).lng)
  .particleAltitude((p) => asMover(p).alt)
  .particlesColor((d) => asSet(d).color)
  .particlesSize((d) => asSet(d).size)
  .particlesSizeAttenuation(true)
  .particleLabel((p) => {
    const m = asMover(p);
    if (m.kind === 'aircraft')
      return `<div class="tip">
        <div class="tip-title">${escapeHtml(m.callsign || m.icao24)}</div>
        <div>登録国: ${escapeHtml(m.country)}</div>
        <div>高度 ${kmFmt.format(m.altM)} m・${kmFmt.format(m.speed * 3.6)} km/h</div>
      </div>`;
    return `<div class="tip">
      <div class="tip-title">${escapeHtml(m.name)}</div>
      <div>${SAT_GROUPS[m.group].label}・NORAD ${m.noradId}</div>
      <div>高度 ${kmFmt.format(m.altKm)} km</div>
    </div>`;
  });

function renderParticles() {
  const sets: ParticleSet[] = [];
  if (flightState.on) sets.push(...flightSets.filter((s) => s.length));
  if (satState.on) for (const g of satState.groups) if (satSets.get(g)!.length) sets.push(satSets.get(g)!);
  globe.particlesData(sets);
}

function setFlightItems() {
  for (const s of flightSets) s.length = 0;
  for (const a of flightState.snap?.aircraft ?? []) flightSets[bandOf(a.altM)].push(a);
}

function flightCountText() {
  const s = flightState.snap;
  if (!s) return '';
  const rem = s.remaining != null ? `・残り ${s.remaining} クレジット` : '';
  return `${s.aircraft.length.toLocaleString('ja-JP')} 機(${timeFmt.format(s.time)} 取得${rem})`;
}

async function refreshFlights() {
  if (flightState.loading) return;
  flightState.ctl?.abort();
  const ctl = (flightState.ctl = new AbortController());
  flightState.loading = true;
  const btn = $<HTMLButtonElement>('flights-refresh');
  btn.disabled = true;
  $('flights-count').textContent = '読み込み中…';
  try {
    flightState.snap = await loadFlights(ctl.signal);
    flightState.movedAt = flightState.snap.time;
    setFlightItems();
    $('flights-count').textContent = flightCountText();
    renderParticles();
  } catch (e) {
    if (ctl.signal.aborted) return;
    $('flights-count').textContent = flightState.snap ? flightCountText() : '取得に失敗しました';
    setStatus(`航空機: ${(e as Error).message}`, true);
  } finally {
    flightState.loading = false;
    // 連打で上限を使い切らないよう、1分間は手動更新できないようにする
    setTimeout(() => (btn.disabled = false), 60 * 1000);
  }
}

async function loadSatGroup(g: SatGroup) {
  if (satState.data.has(g)) return;
  const sats = await loadSatellites(g);
  satState.data.set(g, sats);
}

function updateSats() {
  const now = new Date();
  for (const g of satState.groups) {
    const all = satState.data.get(g);
    if (all) fillSet(satSets.get(g)!, updatePositions(all, now));
  }
}

function satCountText() {
  const parts = [...satState.groups]
    .filter((g) => satState.data.has(g))
    .map((g) => `${SAT_GROUPS[g].label} ${satSets.get(g)!.length.toLocaleString('ja-JP')}`);
  return parts.length ? parts.join('・') : 'グループを選んでください';
}

async function refreshSats() {
  $('sats-count').textContent = '読み込み中…';
  try {
    await Promise.all([...satState.groups].map(loadSatGroup));
  } catch (e) {
    setStatus(`人工衛星: ${(e as Error).message}`, true);
  }
  updateSats();
  $('sats-count').textContent = satCountText();
  renderParticles();
}

// 1秒ごとに衛星の位置を計算し直し、航空機は推測航法で進める
setInterval(() => {
  if (!flightState.on && !satState.on) return;
  if (satState.on) updateSats();
  if (flightState.on && flightState.snap) {
    const now = Date.now();
    // 推測航法は取得から15分まで(それ以上は誤差が大きいので止める)
    if (now - flightState.snap.time < 15 * 60 * 1000) advance(flightState.snap.aircraft, (now - flightState.movedAt) / 1000);
    flightState.movedAt = now;
  }
  renderParticles();
}, 1000);

// ---------- 地表画像(NASA GIBS) ----------
const gibsState = { on: false, kind: 'nightlights' as GibsKind, year: NIGHT_YEARS[0], month: ndviLatestMonth(), ctl: null as AbortController | null };
const nightToggle = () => $<HTMLInputElement>('night').checked;

async function applySurface() {
  gibsState.ctl?.abort();
  if (!gibsState.on) {
    $('gibs-count').textContent = '';
    globe.globeImageUrl(tex(nightToggle() ? 'earth-night.jpg' : 'earth-blue-marble.jpg'));
    return;
  }
  const ctl = (gibsState.ctl = new AbortController());
  const time = gibsState.kind === 'nightlights' ? gibsState.year : gibsState.month;
  $('gibs-count').textContent = '画像を読み込み中…';
  try {
    const url = await gibsTexture(gibsState.kind, time, ctl.signal);
    if (ctl.signal.aborted) return;
    globe.globeImageUrl(url);
    $('gibs-count').textContent = `${GIBS_KINDS[gibsState.kind].label} ${gibsState.kind === 'nightlights' ? `${time}年` : time.replace('-', '年') + '月'}`;
  } catch (e) {
    if (ctl.signal.aborted) return;
    $('gibs-count').textContent = '取得に失敗しました';
    setStatus(`NASA GIBS: ${(e as Error).message}`, true);
  }
}

function updateGibsUi() {
  const night = gibsState.kind === 'nightlights';
  $('gibs-year-row').hidden = !night;
  $('gibs-month-row').hidden = night;
  $('gibs-legend-title').textContent = night ? '夜間の明るさ(街の灯り)' : '植生指数 NDVI(緑が濃いほど植物が多い)';
  $('gibs-legend-bar').style.background = night ? nightLegendCss : ndviLegendCss;
  $('gibs-legend-min').textContent = night ? '暗い' : '0(裸地)';
  $('gibs-legend-max').textContent = night ? '明るい' : '1(密な植生)';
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
  night.addEventListener('change', () => !gibsState.on && applySurface());

  // 風・気温
  const wOn = $<HTMLInputElement>('weather-on');
  wOn.addEventListener('change', () => {
    weatherState.on = wOn.checked;
    $('layer-weather').classList.toggle('off', !wOn.checked);
    if (weatherState.on && !weatherState.grid) refreshWeather();
    renderWeather();
  });
  const wTemp = $<HTMLInputElement>('weather-temp');
  wTemp.addEventListener('change', () => ((weatherState.temp = wTemp.checked), renderWeather()));
  const wWind = $<HTMLInputElement>('weather-wind');
  wWind.addEventListener('change', () => ((weatherState.wind = wWind.checked), renderWeather()));
  $('weather-temp-legend').style.background = tempLegendCss;
  $('weather-wind-legend').style.background = windLegendCss;

  // 航空機
  const fOn = $<HTMLInputElement>('flights-on');
  fOn.addEventListener('change', () => {
    flightState.on = fOn.checked;
    $('layer-flights').classList.toggle('off', !fOn.checked);
    // オンに戻しただけでは再取得しない(5分以上経っていれば取得)
    if (flightState.on && (!flightState.snap || Date.now() - flightState.snap.time > 5 * 60 * 1000)) refreshFlights();
    renderParticles();
  });
  const fAuto = $<HTMLInputElement>('flights-auto');
  fAuto.addEventListener('change', () => (flightState.auto = fAuto.checked));
  $('flights-refresh').addEventListener('click', () => refreshFlights());
  $('flights-legend-bar').style.background = altLegendCss;

  // 人工衛星
  const groupsEl = $('sats-groups');
  for (const g of Object.keys(SAT_GROUPS) as SatGroup[]) {
    const label = document.createElement('label');
    label.className = 'row check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = satState.groups.has(g);
    cb.addEventListener('change', () => {
      if (cb.checked) satState.groups.add(g);
      else satState.groups.delete(g);
      if (satState.on) refreshSats();
    });
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = SAT_GROUPS[g].color;
    label.append(cb, sw, ` ${SAT_GROUPS[g].label}`);
    groupsEl.append(label);
  }
  const sOn = $<HTMLInputElement>('sats-on');
  sOn.addEventListener('change', () => {
    satState.on = sOn.checked;
    $('layer-sats').classList.toggle('off', !sOn.checked);
    if (satState.on) refreshSats();
    else renderParticles();
  });

  // 地表画像(NASA GIBS)
  const kindSel = $<HTMLSelectElement>('gibs-kind');
  for (const [k, v] of Object.entries(GIBS_KINDS)) kindSel.add(new Option(v.label, k));
  const yearSel = $<HTMLSelectElement>('gibs-year');
  for (const y of NIGHT_YEARS) yearSel.add(new Option(`${y}年`, y));
  const monthIn = $<HTMLInputElement>('gibs-month');
  monthIn.min = NDVI_FIRST;
  monthIn.max = ndviLatestMonth();
  monthIn.value = gibsState.month;
  kindSel.addEventListener('change', () => {
    gibsState.kind = kindSel.value as GibsKind;
    updateGibsUi();
    applySurface();
  });
  yearSel.addEventListener('change', () => ((gibsState.year = yearSel.value), applySurface()));
  monthIn.addEventListener('change', () => {
    const v = monthIn.value;
    if (!v || v < NDVI_FIRST || v > monthIn.max) return;
    if (NDVI_MISSING.has(v)) {
      $('gibs-count').textContent = `${v.replace('-', '年')}月のデータは GIBS にありません`;
      return;
    }
    gibsState.month = v;
    applySurface();
  });
  const gOn = $<HTMLInputElement>('gibs-on');
  gOn.addEventListener('change', () => {
    gibsState.on = gOn.checked;
    $('layer-gibs').classList.toggle('off', !gOn.checked);
    applySurface();
  });
  updateGibsUi();
}

setupUi();
refreshQuakes();
refreshCountries();
// 地震は5分ごとに更新(USGS のフィードは1分ごとに更新される)
setInterval(() => quakeState.on && refreshQuakes(), 5 * 60 * 1000);
// 航空機は自動更新をオンにしたときだけ5分ごと(匿名利用の上限を考慮)
setInterval(() => flightState.on && flightState.auto && refreshFlights(), 5 * 60 * 1000);
