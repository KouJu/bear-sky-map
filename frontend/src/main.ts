import maplibregl from "maplibre-gl";

// Lorenz atlas omits pure-ocean tiles (404). The author's own viewer falls
// back to a black tile there ("ocean = dark sky"), so mirror that behavior
// and keep the console free of 404 noise.
let blackTile: Promise<ArrayBuffer> | null = null;
function getBlackTile(): Promise<ArrayBuffer> {
  blackTile ??= fetch(
    "https://djlorenz.github.io/astronomy/image_tiles/tiles2025/black.png",
  ).then((r) => r.arrayBuffer());
  return blackTile;
}

maplibregl.addProtocol("lp", async (params) => {
  const url = params.url.replace("lp://", "https://");
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${r.status}`);
    return { data: await r.arrayBuffer() };
  } catch {
    return { data: await getBlackTile() };
  }
});

const INITIAL_VIEW = {
  center: [140.6, 38.0] as [number, number], // between Tokyo and Miyagi
  zoom: 6,
  bearing: 0,
  pitch: 0,
};

const map = new maplibregl.Map({
  container: "map",
  style: {
    version: 8,
    // font glyphs for map labels. NOTE: fonts.openmaptiles.org returns an
    // HTML page to browsers (breaks PBF parsing and silently kills every
    // layer of any source that needs glyphs) — use the maplibre demo fonts.
    // CJK characters are still generated locally (localIdeographFontFamily).
    glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
    sources: {
      // GSI (国土地理院) tiles: explicitly cleared for public reuse with
      // attribution, unlike tile.openstreetmap.org whose volunteer-run servers
      // ask apps not to rely on them. "pale" is their muted basemap, intended
      // for overlaying data on. Japan-only coverage, which is all this app needs.
      base: {
        type: "raster",
        tiles: ["https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png"],
        tileSize: 256,
        minzoom: 2,
        maxzoom: 18,
        attribution:
          '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>',
      },
    },
    layers: [
      {
        id: "base",
        type: "raster",
        source: "base",
        // grayscale the basemap so data layers (green safe areas, red risk
        // buffers, LP colors) stand out against it
        paint: { "raster-saturation": -1, "raster-opacity": 0.85 },
      },
    ],
  },
  ...INITIAL_VIEW,
  // the default attribution bar wraps to two lines on a phone and covers the
  // bottom of the colour key; the compact form keeps the credits one tap away
  attributionControl: { compact: true },
});

// MapLibre renders the compact attribution expanded on load, which still
// spans the full width of the map. Collapse it to the (i) button so the
// credits stay reachable without covering the colour key.
map.on("load", () => {
  document
    .querySelector(".maplibregl-ctrl-attrib")
    ?.classList.remove("maplibregl-compact-show");
});

// expose for debugging in the browser console
(window as any)._map = map;

// visualizePitch: clicking the compass resets tilt (pitch) as well as bearing
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");

// home view button: fly back to the initial center/zoom with no tilt/rotation
class HomeControl implements maplibregl.IControl {
  private container!: HTMLDivElement;
  onAdd(m: maplibregl.Map): HTMLElement {
    this.container = document.createElement("div");
    this.container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.title = "最初の表示に戻る";
    btn.setAttribute("aria-label", "最初の表示に戻る");
    btn.style.fontSize = "18px";
    btn.textContent = "⌂";
    btn.addEventListener("click", () => m.flyTo({ ...INITIAL_VIEW }));
    this.container.appendChild(btn);
    return this.container;
  }
  onRemove(): void {
    this.container.remove();
  }
}
map.addControl(new HomeControl(), "top-right");

/** Diagonal stripes on a transparent background, for use as a fill-pattern.
 *
 * Kept thin and widely spaced: this layer covers exactly the places a user
 * wants to read on the basemap — the peak and valley names they would drive
 * to — so it has to mark the area without hiding what is underneath.
 */
function makeHatchImage(color: string, size = 14): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  // draw the stripe three times so it tiles seamlessly across edges
  for (const offset of [-size, 0, size]) {
    ctx.beginPath();
    ctx.moveTo(offset, size);
    ctx.lineTo(offset + size, 0);
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, size, size);
}

/** Colour key for the light pollution overlay.
 *
 * Colours and thresholds are the atlas's own zone definitions (from its
 * viewer source), so the key matches what is actually drawn on the map. The
 * atlas classifies by artificial/natural brightness ratio; the SQM figure
 * shown here is that ratio converted with SQM = 22 - 2.5*log10(1 + ratio),
 * which is the same formula the double-click readout uses.
 */
// Listed darkest first. `floor` is the lowest SQM in that zone, i.e. the
// boundary with the next brighter one, so reading a swatch's label gives the
// darkness you are guaranteed at least within that colour.
const LP_ZONES: Array<{ color: string; floor: number; label: string }> = [
  { color: "rgb(0,0,0)", floor: 21.99, label: "21.99 +" },
  { color: "rgb(34,34,34)", floor: 21.94, label: "21.94" },
  { color: "rgb(66,66,66)", floor: 21.89, label: "21.89" },
  { color: "rgb(20,47,114)", floor: 21.81, label: "21.81" },
  { color: "rgb(33,84,216)", floor: 21.69, label: "21.69" },
  { color: "rgb(15,87,20)", floor: 21.5, label: "21.50" },
  { color: "rgb(31,161,42)", floor: 21.25, label: "21.25" },
  { color: "rgb(110,100,30)", floor: 20.91, label: "20.91" },
  { color: "rgb(184,166,37)", floor: 20.49, label: "20.49" },
  { color: "rgb(191,100,30)", floor: 20.02, label: "20.02" },
  { color: "rgb(253,150,80)", floor: 19.5, label: "19.50" },
  { color: "rgb(251,90,73)", floor: 18.95, label: "18.95" },
  { color: "rgb(251,153,138)", floor: 18.38, label: "18.38" },
  { color: "rgb(160,160,160)", floor: 17.8, label: "17.80" },
  { color: "rgb(242,242,242)", floor: -Infinity, label: "17.80 −" },
];

function buildSqmLegend(threshold: number) {
  const scale = document.getElementById("sqm-scale");
  if (!scale) return;
  let cutDrawn = false;
  for (const zone of LP_ZONES) {
    const row = document.createElement("div");
    row.className = "step";
    // draw the cutoff line once, above the first zone that is too bright
    if (!cutDrawn && zone.floor < threshold) {
      row.classList.add("cut");
      cutDrawn = true;
    }
    row.innerHTML =
      `<span class="sw" style="background:${zone.color}"></span>` +
      `<span class="lbl">${zone.label}</span>`;
    scale.appendChild(row);
  }
}

/** Prefectures with sighting data. Adding one here plus a matching
 *  `<region>_kuma.geojson` is all the frontend needs. */
const REGIONS = ["tokyo", "miyagi", "saitama", "kanagawa"] as const;

type FeatureCollection = {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: { type: "Point"; coordinates: [number, number] };
    properties: Record<string, unknown>;
  }>;
};

// "2026/8/12" -> epoch ms (0 when missing/unparsable, which "全て" still shows)
function addTimestamps(fc: FeatureCollection): FeatureCollection {
  for (const f of fc.features) {
    const raw = f.properties.date;
    const ts = typeof raw === "string" ? Date.parse(raw) : NaN;
    f.properties.ts = Number.isNaN(ts) ? 0 : ts;
    // every sighting at this position, newest first, for recounting under a
    // period filter (the backend merged them into this one point)
    const dates = (f.properties.dates as string[] | undefined) ?? [raw as string];
    f.properties.tsList = dates
      .map((d) => Date.parse(d))
      .filter((t) => !Number.isNaN(t));
    f.properties.n = (f.properties.count as number) ?? 1;
  }
  return fc;
}

/** Set `n` to the number of sightings at each point within the active period. */
function recountWithinPeriod(
  sightings: Record<string, FeatureCollection>,
  cutoff: number,
  map: maplibregl.Map,
) {
  for (const [region, fc] of Object.entries(sightings)) {
    for (const f of fc.features) {
      const list = (f.properties.tsList as number[]) ?? [];
      f.properties.n = cutoff === 0 ? list.length : list.filter((t) => t >= cutoff).length;
    }
    (map.getSource(region) as maplibregl.GeoJSONSource | undefined)?.setData(fc as any);
  }
}

// --- Light pollution (Lorenz Light Pollution Atlas 2025) -----------------
// Binary tiles: 5°x5°, 600x600 points at 1/120° resolution. Value decoding
// ported from djlorenz.github.io/astronomy/lp/overlay/dark.html.
const LP_YEAR = 2025;
const lpTileCache = new Map<string, Promise<Int8Array | null>>();

function fetchLpBinaryTile(tilex: number, tiley: number): Promise<Int8Array | null> {
  const key = `${tilex}_${tiley}`;
  if (!lpTileCache.has(key)) {
    const url = `https://djlorenz.github.io/astronomy/binary_tiles/${LP_YEAR}/binary_tile_${tilex}_${tiley}.dat.gz`;
    lpTileCache.set(
      key,
      fetch(url)
        .then((r) => {
          if (!r.ok || !r.body) return null;
          const ds = new DecompressionStream("gzip");
          return new Response(r.body.pipeThrough(ds))
            .arrayBuffer()
            .then((buf) => new Int8Array(buf));
        })
        .catch(() => null),
    );
  }
  return lpTileCache.get(key)!;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

// artificial/natural brightness ratio at zenith
function compressed2ratio(x: number): number {
  return (5.0 / 195.0) * (Math.exp(0.0195 * x) - 1.0);
}

async function predictedSqm(lng: number, lat: number): Promise<number | null> {
  const lonFromDateLine = mod(lng + 180.0, 360.0);
  const latFromStart = lat + 65.0;
  const tilex = Math.floor(lonFromDateLine / 5.0) + 1;
  const tiley = Math.floor(latFromStart / 5.0) + 1;
  if (tiley < 1 || tiley > 28) return null; // atlas covers lat -65..+75

  const data = await fetchLpBinaryTile(tilex, tiley);
  if (!data) return null;

  const ix = Math.round(120 * (lonFromDateLine - 5.0 * (tilex - 1) + 1 / 240));
  const iy = Math.round(120 * (latFromStart - 5.0 * (tiley - 1) + 1 / 240));

  // first point is a 2-byte value; the rest are 1-byte deltas along the grid
  const first = 128 * Number(data[0]) + Number(data[1]);
  let change = 0;
  for (let i = 1; i < iy; i++) change += Number(data[600 * i + 1]);
  for (let i = 1; i < ix; i++) change += Number(data[600 * (iy - 1) + 1 + i]);

  const ratio = compressed2ratio(first + change);
  return 22.0 - 5.0 * Math.log(1.0 + ratio) / Math.log(100.0);
}

/** Count sightings, not map points: one dot can stand for dozens of them. */
function updateCounts(sightings: Record<string, FeatureCollection>, cutoff: number) {
  for (const [region, fc] of Object.entries(sightings)) {
    let n = 0;
    for (const f of fc.features) {
      const list = (f.properties.tsList as number[]) ?? [];
      n += cutoff === 0 ? list.length : list.filter((t) => t >= cutoff).length;
    }
    const el = document.getElementById(`count-${region}`);
    if (el) el.textContent = `${n}件`;
  }
}

map.on("load", async () => {
  // BASE_URL is "/" locally and "/bear-sky-map/" on GitHub Pages, so data
  // paths must be built from it rather than hard-coded to the site root
  const base = import.meta.env.BASE_URL;
  const [regionData, safeArea, bearBuffer] = await Promise.all([
    Promise.all(
      REGIONS.map((region) =>
        fetch(`${base}data/${region}_kuma.geojson`).then(
          (r) => r.json() as Promise<FeatureCollection>,
        ),
      ),
    ),
    fetch(`${base}data/safe_area.geojson`).then((r) => r.json()),
    fetch(`${base}data/bear_buffer.geojson`).then((r) => r.json()),
  ]);

  map.addSource("lp", {
    type: "raster",
    tiles: [
      `lp://djlorenz.github.io/astronomy/image_tiles/tiles${LP_YEAR}/tile_{z}_{x}_{y}.png`,
    ],
    tileSize: 1024,
    maxzoom: 6, // tiles exist up to URL z=6 only; MapLibre overzooms beyond
    attribution: "Light Pollution Atlas 2025 (David J. Lorenz)",
  });
  map.addLayer({
    id: "lp-overlay",
    type: "raster",
    source: "lp",
    paint: { "raster-opacity": 0.5 },
  });

  // A diagonal hatch distinguishes the safe area from the light-pollution
  // overlay, which also uses green bands. Relying on texture rather than hue
  // alone keeps the two readable together (and for colour-blind viewers).
  map.addImage("safe-hatch", makeHatchImage("#1a7f37"));

  // core layers: dark-sky minus bear buffers (hatched) and the risk buffers (red)
  map.addSource("safe-area", { type: "geojson", data: safeArea });
  map.addLayer({
    id: "safe-area-fill",
    type: "fill",
    source: "safe-area",
    paint: { "fill-pattern": "safe-hatch", "fill-opacity": 0.5 },
  });
  map.addLayer({
    id: "safe-area-line",
    type: "line",
    source: "safe-area",
    paint: { "line-color": "#1a7f37", "line-width": 1 },
  });

  map.addSource("bear-buffer", { type: "geojson", data: bearBuffer });
  map.addLayer({
    id: "bear-buffer-fill",
    type: "fill",
    source: "bear-buffer",
    paint: { "fill-color": "#cf222e", "fill-opacity": 0.18 },
  });
  map.addLayer({
    id: "bear-buffer-line",
    type: "line",
    source: "bear-buffer",
    paint: { "line-color": "#cf222e", "line-width": 1, "line-dasharray": [2, 2] },
  });

  const sightings: Record<string, FeatureCollection> = {};
  REGIONS.forEach((region, i) => {
    sightings[region] = addTimestamps(regionData[i]);
    map.addSource(region, { type: "geojson", data: regionData[i] as any });
  });

  // Sightings older than the risk window are shown but excluded from the
  // computation (the backend buffer uses the same window), so give them a
  // muted style and an age tag instead of the normal colours.
  // The split is inclusive/exclusive on purpose: exactly RISK_WINDOW_DAYS old
  // still counts as current, and the tags read "より前" to match.
  const DAY = 24 * 60 * 60 * 1000;
  // Anchor every age calculation to the moment the buffers were computed, not
  // to the browser's clock. The 2km buffers are baked into safe_area.geojson
  // at build time, so judging "recent" by today's date would grey out points
  // whose pink buffer is still drawn around them — one day of drift per day
  // since the last pipeline run.
  const areaProps = safeArea.features?.[0]?.properties ?? {};
  const generatedAt = Date.parse(areaProps.generated_at ?? "");
  const now = Number.isNaN(generatedAt) ? Date.now() : generatedAt;
  const RISK_WINDOW_DAYS = areaProps.days ?? 90;
  const cutoffFromData = Date.parse(areaProps.cutoff ?? "");
  const OLD_CUTOFF = Number.isNaN(cutoffFromData)
    ? now - RISK_WINDOW_DAYS * DAY
    : cutoffFromData;
  const RECENT_F: any = [">=", ["get", "ts"], OLD_CUTOFF];
  const OLD_F: any = ["<", ["get", "ts"], OLD_CUTOFF];

  // Staged age tags. "step" needs its stops ascending, and older timestamps are
  // smaller, so the oldest bucket is the default and stops count upward.
  const ageTagExpression: any = [
    "step",
    ["get", "ts"],
    "3年より前",
    now - 1095 * DAY, "2年より前",
    now - 730 * DAY, "1年より前",
    now - 365 * DAY, "90日より前",
  ];

  // Grow the dot with how many sightings share the spot, so a place with 76
  // reports does not look like a place with one. Logarithmic, or the busiest
  // locations would swamp the map.
  //
  // The zoom interpolation has to stay the outermost expression — MapLibre
  // rejects a zoom curve nested inside arithmetic — so the count term is
  // added inside each stop instead.
  const countBoost: any = ["*", 2.6, ["log10", ["max", 1, ["coalesce", ["get", "n"], 1]]]];
  const pointRadius: any = [
    "interpolate",
    ["linear"],
    ["zoom"],
    5, ["+", 4, countBoost],
    12, ["+", 9, countBoost],
  ];
  const recentPaint = (color: string): any => ({
    "circle-radius": pointRadius,
    "circle-color": color,
    "circle-opacity": 0.75,
    "circle-stroke-width": 1,
    "circle-stroke-color": "#ffffff",
  });
  const oldPaint: any = {
    "circle-radius": pointRadius,
    "circle-color": "#9a9fa5",
    "circle-opacity": 0.55,
    "circle-stroke-width": 1,
    // Sightings from the last year carry a black outline so "recent but no
    // longer counted" stands apart from genuinely old history at a glance,
    // even at zoom levels where the age tags are hidden.
    "circle-stroke-color": [
      "step",
      ["get", "ts"],
      "#ffffff",
      now - 365 * DAY, "#000000",
    ],
  };

  // One colour for every prefecture: which authority filed the report says
  // nothing about the risk, and a second hue competed with the layers that do
  // carry meaning. Age still drives the styling (red / grey / stroke colour).
  const SIGHTING_RED = "#e63946";

  // Older points sit underneath, so a recent sighting is never hidden by
  // history drawn on top of it.
  for (const region of REGIONS) {
    map.addLayer({
      id: `${region}-points-old`, type: "circle", source: region,
      filter: OLD_F, paint: oldPaint,
    });
  }
  for (const region of REGIONS) {
    map.addLayer({
      id: `${region}-points`, type: "circle", source: region,
      filter: RECENT_F, paint: recentPaint(SIGHTING_RED),
    });
  }

  for (const region of REGIONS) {
    map.addLayer({
      id: `${region}-old-label`,
      type: "symbol",
      source: region,
      filter: OLD_F,
      // Only label once zoomed into a specific area. Across a whole prefecture
      // there are hundreds of old sightings and the labels bury the map; the
      // grey colour plus the legend already carries the meaning at that scale.
      minzoom: 12.5,
      layout: {
        "text-field": ageTagExpression,
        "text-font": ["Noto Sans Regular"],
        "text-size": 10,
        "text-anchor": "bottom",
        "text-offset": [0, -0.8],
        // labels collide-hide automatically when points are dense
      },
      paint: {
        "text-color": "#57606a",
        "text-halo-color": "#ffffff",
        "text-halo-width": 1.2,
      },
    });
  }

  // A plain outbound link to Google Maps, for route guidance and Street View.
  // This is an ordinary <a href>, not the Maps JavaScript API: it needs no API
  // key, costs nothing per view, and keeps this map on 地理院タイル, so none of
  // the Maps Platform billing or terms apply. rel="noopener" stops the opened
  // tab from reaching back into this one through window.opener.
  const googleMapsLink = (lat: number, lng: number) => {
    const q = `${lat.toFixed(6)},${lng.toFixed(6)}`;
    return (
      `<a href="https://www.google.com/maps/search/?api=1&amp;query=${q}"` +
      ` target="_blank" rel="noopener noreferrer"` +
      ` style="display:inline-block;margin-top:8px;padding:4px 10px;border-radius:6px;` +
      `background:#1a73e8;color:#fff;font-size:12px;text-decoration:none">` +
      `Google Mapsで開く ↗</a>`
    );
  };

  // single click: bear point details only
  map.on("click", (e) => {
    const hits = map.queryRenderedFeatures(e.point, {
      layers: REGIONS.flatMap((r) => [`${r}-points`, `${r}-points-old`]),
    });
    if (hits.length === 0) return;
    const f = hits[0];
    const props = f.properties ?? {};
    // This point may stand for several sightings at the same place, so lead
    // with how many and list their dates — that history is the reason the
    // records were merged rather than dropped.
    const dates: string[] = Array.isArray(props.dates)
      ? props.dates
      : typeof props.dates === "string"
        ? JSON.parse(props.dates)
        : [props.date];
    const internal = new Set(["ts", "tsList", "n", "dates", "count", "date_oldest", "date"]);
    const details = Object.entries(props)
      .filter(([k, v]) => !internal.has(k) && v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `<b>${k}</b>: ${v}`)
      .join("<br/>");
    const header =
      dates.length > 1
        ? `<b>この地点で ${dates.length}件</b><br/>` +
          `<small>${dates.slice(0, 12).join("、")}` +
          (dates.length > 12 ? ` ほか${dates.length - 12}件` : "") +
          "</small>"
        : `<b>出没日</b>: ${props.date}`;
    const [lng, lat] = (f.geometry as any).coordinates as [number, number];
    const html =
      `${header}<hr style="margin:6px 0;border:none;border-top:1px solid #d8dee4"/>${details}` +
      `<br/>${googleMapsLink(lat, lng)}`;
    new maplibregl.Popup()
      .setLngLat((f.geometry as any).coordinates)
      .setHTML(html)
      .addTo(map);
  });

  // predicted sky brightness (SQM) popup for a spot on the map
  const showSqmAt = async (lngLat: maplibregl.LngLat) => {
    const { lng, lat } = lngLat;
    const sqm = await predictedSqm(lng, lat);
    const body =
      sqm === null
        ? "SQMデータを取得できませんでした"
        : `<b>予測SQM</b>: ${sqm.toFixed(2)} mag/arcsec²<br/>` +
          (sqm >= 20
            ? '<span style="color:#1a7f37"><b>暗空条件 (SQM≥20) を満たす</b></span>'
            : '<span style="color:#cf222e">暗空条件 (SQM≥20) を満たさない</span>');
    new maplibregl.Popup()
      .setLngLat(lngLat)
      .setHTML(
        `${body}<br/><small>${lat.toFixed(4)}, ${lng.toFixed(4)} / Atlas ${LP_YEAR}</small>` +
          `<br/>${googleMapsLink(lat, lng)}`,
      )
      .addTo(map);
  };

  // Double-tapping a touch screen does not produce a DOM dblclick event, so
  // the mouse handler alone left this feature unreachable on a phone. Detect
  // the second tap ourselves, and turn off the built-in double-tap zoom so the
  // map does not jump while reading the value.
  map.doubleClickZoom.disable();
  map.on("dblclick", (e) => {
    e.preventDefault();
    void showSqmAt(e.lngLat);
  });

  const DOUBLE_TAP_MS = 350;
  const DOUBLE_TAP_PX = 30;
  let lastTapAt = 0;
  let lastTapXY: [number, number] = [0, 0];
  map.getCanvasContainer().addEventListener(
    "touchend",
    (ev: TouchEvent) => {
      if (ev.touches.length > 0 || ev.changedTouches.length !== 1) return; // pinch, not a tap
      const touch = ev.changedTouches[0];
      const now = Date.now();
      const moved = Math.hypot(touch.clientX - lastTapXY[0], touch.clientY - lastTapXY[1]);
      if (now - lastTapAt < DOUBLE_TAP_MS && moved < DOUBLE_TAP_PX) {
        const rect = map.getCanvas().getBoundingClientRect();
        void showSqmAt(map.unproject([touch.clientX - rect.left, touch.clientY - rect.top]));
        lastTapAt = 0; // a third tap starts a fresh pair
      } else {
        lastTapAt = now;
        lastTapXY = [touch.clientX, touch.clientY];
      }
    },
    { passive: true },
  );

  for (const layerId of REGIONS.flatMap((r) => [`${r}-points`, `${r}-points-old`])) {
    map.on("mouseenter", layerId, () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", layerId, () => (map.getCanvas().style.cursor = ""));
  }

  // light pollution overlay controls
  buildSqmLegend(areaProps.sqm_threshold ?? 20);

  // say which day the data speaks for, and how long ago that was
  const asOf = document.getElementById("as-of");
  if (asOf && areaProps.generated_at) {
    const ageDays = Math.floor((Date.now() - now) / DAY);
    asOf.textContent =
      `データ基準日: ${areaProps.generated_at}` + (ageDays > 0 ? `（${ageDays}日前）` : "（本日）");
    if (ageDays > 7) asOf.classList.add("old");
  }

  // The buffers cover a window fixed when the data was built, so name that
  // window explicitly instead of saying "the last 90 days" as if it were
  // counted from whenever the page is opened.
  const bufferRange = document.getElementById("buffer-range");
  if (bufferRange && areaProps.cutoff && areaProps.generated_at) {
    bufferRange.textContent = `${areaProps.cutoff}〜${areaProps.generated_at}`;
  }

  const sqmBar = document.getElementById("sqm-bar")!;
  document.getElementById("lp-toggle")!.addEventListener("change", (ev) => {
    const on = (ev.target as HTMLInputElement).checked;
    map.setLayoutProperty("lp-overlay", "visibility", on ? "visible" : "none");
    sqmBar.hidden = !on; // the key is meaningless with the layer switched off
  });

  // safe-area / bear-buffer layer toggles
  const layerToggles: Array<[string, string[]]> = [
    ["safe-toggle", ["safe-area-fill", "safe-area-line"]],
    ["buffer-toggle", ["bear-buffer-fill", "bear-buffer-line"]],
  ];
  for (const [inputId, layerIds] of layerToggles) {
    document.getElementById(inputId)!.addEventListener("change", (ev) => {
      const on = (ev.target as HTMLInputElement).checked;
      for (const id of layerIds) {
        map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      }
    });
  }
  document.getElementById("lp-opacity")!.addEventListener("input", (ev) => {
    const v = Number((ev.target as HTMLInputElement).value) / 100;
    map.setPaintProperty("lp-overlay", "raster-opacity", v);
  });

  // A prefecture whose feed has stopped updating produces no risk buffers at
  // all, which would read as "hardly any bears here". Say so explicitly rather
  // than letting the empty result speak for itself.
  const staleRegions = (safeArea.features as any[])
    .map((f) => f.properties)
    .filter((p) => p.stale);
  if (staleRegions.length > 0) {
    const banner = document.getElementById("stale-warning")!;
    banner.innerHTML =
      "⚠️ " +
      staleRegions
        .map(
          (p) =>
            `<b>${p.prefecture}</b>の出没情報は${p.age_days}日前(${p.latest})が最新で、` +
            `直近${p.days}日の記録が${p.recent_points}件です。` +
            `熊がいないのではなく情報が更新されていない可能性が高く、` +
            `この県の「低頻出エリア」は信頼できません。`,
        )
        .join("<br/>");
    banner.hidden = false;
  }

  updateCounts(sightings, 0);

  // period filter buttons: "all" clears the filter, otherwise keep features
  // whose timestamp is within the last N days
  const buttons = document.querySelectorAll<HTMLButtonElement>(".filter-btn");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      buttons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      const days = btn.dataset.days!;
      let cutoff = 0;
      if (days !== "all") {
        // The period buttons are the viewer's own filter, so they count back
        // from the viewer's clock: "1日" has to mean yesterday, not a day
        // before whenever the data happened to be built. (The red/grey split
        // is a different thing and stays anchored to the build, because it
        // shows which points produced the drawn buffers.)
        cutoff = Date.now() - Number(days) * DAY;
      }
      // keep the recent/old split intact and AND the period condition onto it
      const withCutoff = (base: any) =>
        cutoff === 0 ? base : ["all", base, [">=", ["get", "ts"], cutoff]];
      for (const id of REGIONS.map((r) => `${r}-points`)) {
        map.setFilter(id, withCutoff(RECENT_F));
      }
      for (const id of REGIONS.flatMap((r) => [`${r}-points-old`, `${r}-old-label`])) {
        map.setFilter(id, withCutoff(OLD_F));
      }
      // dot size reflects how many sightings fall inside the chosen period
      recountWithinPeriod(sightings, cutoff, map);
      updateCounts(sightings, cutoff);
    });
  });
});
