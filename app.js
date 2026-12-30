import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { Sky } from "three/addons/objects/Sky.js";
import { STOPS, SITES, LAYERS, REFERENCES, curl, esc, stopHTML } from "./story.js?v=35t";

// The ground is drawn 1.5x taller than life so the hills read from the air (?ex=1 for true scale); buildings and
// trees keep their real heights. Sun placed to match the shadows in the county's 2025 flight.
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const PHONE = matchMedia("(max-width: 899px), (pointer: coarse)").matches;
const $ = (s) => document.querySelector(s);
const COLORS = { farm: 0xa8c495, chadwick: 0xe8c27a, quarry: 0xe9a46a, selib: 0xe9a46a, route: 0xe9a46a };
const CSSC = { farm: "#a8c495", chadwick: "#e8c27a", quarry: "#e9a46a", selib: "#e9a46a", cowell: "#d9a3c7" };
const LAYER_SW = { frame: "#a8c495", campus: "#e8dccb", route: "#e9a46a", beyond: "#c98d5f" };
// ?sun=az,el overrides the sun for tuning against a still (with the hi tiles loaded)
const SUN_Q = (new URLSearchParams(location.search).get("sun") || "").split(",");
const sunArg = (s, d) => (s != null && s.trim() !== "" && Number.isFinite(+s) ? +s : d);
// degrees: azimuth from north, clockwise. The 2025 county photo's shadows fall due east (darkest footprint band at
// az 265-270): a summer afternoon. (az 296 at el 40 is impossible at 37 N.)
const SUN_AZ = sunArg(SUN_Q[0], 266), SUN_EL = sunArg(SUN_Q[1], 40);

const stage = $("#stage");
const canvas = $("#scene");
const state = { i: -1, layers: {}, anim: null, routeAnim: null, user: false, seen: new Set() };
// how fast this screen refreshes, measured in the first frames while the page is still light (see PACE)
const REFRESH = { min: 99 };
{ let p = 0, n = 0; const f = (t) => { if (p && t - p > 4) REFRESH.min = Math.min(REFRESH.min, t - p); p = t; if (++n < 40) requestAnimationFrame(f); }; requestAnimationFrame(f); }

// ---------------------------------------------------------------- load heights
const setLoading = (t) => ($("#loadingText").textContent = t);
async function heightsFrom(url, cols, rows, scale = 0.1) {
  const blob = await take(url);
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const c = document.createElement("canvas");
  c.width = cols; c.height = rows;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, cols, rows).data;
  const h = new Float32Array(cols * rows);
  const b = new Uint8Array(cols * rows);
  for (let k = 0; k < h.length; k++) { h[k] = ((d[k * 4] << 8) | d[k * 4 + 1]) * scale; b[k] = d[k * 4 + 2]; }
  bmp.close?.();
  h.blue = b;
  return h;
}
function sampler(h, cols, rows, xmin, xmax, ymin, ymax) {
  const cw = (xmax - xmin) / cols, ch = (ymax - ymin) / rows;
  return (x, y) => {
    const c = THREE.MathUtils.clamp((x - xmin) / cw - 0.5, 0, cols - 1.001);
    const r = THREE.MathUtils.clamp((ymax - y) / ch - 0.5, 0, rows - 1.001);
    const c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0, i = r0 * cols + c0;
    return (h[i] * (1 - fc) + h[i + 1] * fc) * (1 - fr) + (h[i + cols] * (1 - fc) + h[i + cols + 1] * fc) * fr;
  };
}
const BUILD = "20261130j"; // bump with every deploy: data files are fetched by this version, never from an old cache
const DV = (p) => p + (p.includes("?") ? "&" : "?") + "v=" + BUILD;
const S = await fetch("data/scene.json?v=" + BUILD, { cache: "no-cache" }).then((r) => r.json());
const STRUCT_JSON = fetch(DV("data/structures.json")).then((r) => (r.ok ? r.json() : null)).catch(() => null); // fetched once, early
const E = S.extent, SF = S.surface, C = S.context;
// Files, asked for up front. Each step below used to ask for its own when it got there, so the connection sat idle while
// the map was being built. Now they're asked for here, a few at a time and in the order they're used. take() hands a step
// its file, already here or still on its way, and every file is downloaded once.
const FILES = new Map(); // address -> its download; null once a step has taken it
const download = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(r.status + " " + url); return r.blob(); });
function take(url) { const p = FILES.get(url) || download(url); FILES.set(url, null); return p; }
const takeJSON = (url) => take(url).then((b) => b.text()).then(JSON.parse);
async function fileTex(file) { // the same texture TextureLoader makes from an address
  const u = URL.createObjectURL(file);
  try { return await new THREE.TextureLoader().loadAsync(u); } finally { URL.revokeObjectURL(u); }
}
const takeTex = async (url) => fileTex(await take(url));
const AHEAD = { list: [], next: 0, busy: 0, done: 0, shown: 0, then: new Map() }; // then: what a file asks for once it has arrived
AHEAD.all = new Promise((r) => (AHEAD.finish = r)); // everything the map opens on has arrived
function ahead(urls) {
  AHEAD.list.push(...urls);
  while (AHEAD.busy < 6 && AHEAD.next < AHEAD.list.length) {
    const url = AHEAD.list[AHEAD.next++], over = () => { AHEAD.done++; showLoaded(); };
    if (FILES.has(url)) { over(); continue; }
    const p = download(url); FILES.set(url, p); AHEAD.busy++;
    p.then(AHEAD.then.get(url)).catch(() => {}).then(() => { AHEAD.busy--; over(); ahead([]); }); // a failed one is reported by the step that needs it
  }
  if (!AHEAD.busy && AHEAD.done) AHEAD.finish();
}
const showLoaded = () => { // the thin line over the buttons
  if (!document.body.classList.contains("is-loading")) return;
  AHEAD.shown = Math.max(AHEAD.shown, AHEAD.done / AHEAD.list.length); // the list grows a little on the way: never step back
  $("#prog").style.transform = `scaleX(${AHEAD.shown.toFixed(3)})`;
};
{
  const n = C.tgrid || 1, ring = C.tiles ? [...Array(n * n)].map((_, k) => C.tiles.replace(".webp", "_2k.webp").replace("{r}", Math.floor(k / n)).replace("{c}", k % n)) : []; // the small ring photos: the full ones come later
  // the city's roof photos are named inside city.json
  AHEAD.then.set(DV("data/city.json"), async (b) => ahead(JSON.parse((await b.text()).match(/"lo":\s*(\[[^\]]*\])/)?.[1] || "[]").map((f) => DV("data/" + f))));
  ahead([SF.file, SF.ground, C.file, C.fine?.file, S.ao || "ao.png", S.tiles.base, S.trees.file, "city_trees.json", "city_trees.bin", S.crops?.file, ...ring, "city/index.json", S.outer.file, S.outer.image, C.shore, C.depth?.file, ...(S.roofAtlas || []), ...(PHONE ? [] : ["city.json", "rides.json"])].filter(Boolean).map((f) => DV("data/" + f)));
  STRUCT_JSON.then((j) => ahead((j?.deckPages || []).map((f) => DV("data/" + f))));
  ahead(STOPS.flatMap((s) => (s.media || []).map((m) => (m.type === "video" ? m.poster : m.thumb || m.src)))); // the photos that float over the stops
}
setLoading("Reading the land");
const [surfH, groundH, ctxH, fineH] = await Promise.all([
  heightsFrom(DV("data/" + SF.file), SF.cols, SF.rows),
  heightsFrom(DV("data/" + SF.ground), SF.cols, SF.rows),
  heightsFrom(DV("data/" + C.file), C.cols, C.rows),
  // the city and the coast at 4 m (USGS 3DEP lidar), so bluffs, beaches and river banks keep their shape
  C.fine ? heightsFrom(DV("data/" + C.fine.file), C.fine.cols, C.fine.rows).catch(() => null) : Promise.resolve(null),
]);
// vertical exaggeration of the land only: canopy and roofs keep their real height above the stretched ground
const EXAG = (() => { const q = parseFloat(new URLSearchParams(location.search).get("ex")); return q > 0 ? Math.min(q, 4) : 1.5; })();
if (EXAG !== 1) {
  for (let k = 0; k < groundH.length; k++) { const g = groundH[k]; surfH[k] = g * EXAG + (surfH[k] - g); groundH[k] = g * EXAG; }
  for (let k = 0; k < ctxH.length; k++) ctxH[k] *= EXAG;
  if (fineH) for (let k = 0; k < fineH.length; k++) fineH[k] *= EXAG;
}
const surfAt = sampler(surfH, SF.cols, SF.rows, E.xmin, E.xmax, E.ymin, E.ymax);
const groundAt = sampler(groundH, SF.cols, SF.rows, E.xmin, E.xmax, E.ymin, E.ymax);
const ctx16At = sampler(ctxH, C.cols, C.rows, C.xmin, C.xmax, C.ymin, C.ymax);
const FINE = C.fine, fineAt = fineH ? sampler(fineH, FINE.cols, FINE.rows, FINE.xmin, FINE.xmax, FINE.ymin, FINE.ymax) : null;
// the ring's ground: the 4 m lidar model where it exists, blended into the 16 m model over its last 150 m
const ctxAt = !fineAt ? ctx16At : (x, y) => {
  const d = Math.min(x - FINE.xmin, FINE.xmax - x, y - FINE.ymin, FINE.ymax - y);
  if (d <= 0) return ctx16At(x, y);
  const f = fineAt(x, y);
  if (d >= 150) return f;
  const c = ctx16At(x, y);
  return c + (f - c) * (d / 150);
};
const crownGrid = Float32Array.from(surfH.blue, (v) => v / 255);
const crownAt = sampler(crownGrid, SF.cols, SF.rows, E.xmin, E.xmax, E.ymin, E.ymax);
const inMain = (x, y) => x > E.xmin && x < E.xmax && y > E.ymin && y < E.ymax;
// the ring is drawn 1.2 m under its model height (so the sea plane and the campus edge never fight it), so anything
// standing on the ring stands on that drawn ground
const RING_DROP = 1.2;
// drawn sea level in DEM metres, half a 0.1 m step off the lidar's hydro-flattened water so nothing is coplanar with it
const SEA_DEM = 1.25, SEA_Y = SEA_DEM * EXAG - RING_DROP;
const topAt = (x, y) => (inMain(x, y) ? Math.max(surfAt(x, y), groundAt(x, y)) : ctxAt(x, y) - RING_DROP);
const groundY = (x, y) => (inMain(x, y) ? groundAt(x, y) : ctxAt(x, y) - RING_DROP);
const toWorld = (x, y, lift = 0) => new THREE.Vector3(x, groundY(x, y) + lift, -y);
const siteXY = (key) => (Array.isArray(key) ? key : S.sites[key]);

// ---------------------------------------------------------------- renderer, sky, light
// Log depth costs every fragment early-Z (and Apple's hidden-surface removal); without it the near plane follows the
// camera's height instead (frame()). ?ld=1 / ?ld=0 picks one.
const LOGZ = new URLSearchParams(location.search).get("ld") === "1";
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: LOGZ, powerPreference: "high-performance" }); } catch (e) {
  document.body.classList.remove("cardui"); document.body.classList.add("no3d"); // the words are already in the page: let them all be read
  setLoading("This browser can’t draw the 3D map. Here is the story in words."); throw e;
}
// resolution: set once (1.25x on Retina, see QUALITY), checked in the first seconds of the walk (calibrate), then fixed
// 1.25x on Retina screens: still sharp with antialiasing, and it keeps the redwood stops at 60 fps (1.5x held
// them near 45). A 1080p projector is 1x anyway. ?pr=1.5 forces a value (for stills).
const PR_ASK = parseFloat(new URLSearchParams(location.search).get("pr"));
const QUALITY = { pr: PR_ASK > 0 ? Math.min(PR_ASK, 3) : Math.min(devicePixelRatio, 1.25), cal: null };
renderer.setPixelRatio(QUALITY.pr);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = !PHONE;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
// Photos are closed once they're on the GPU (halves their memory), so three.js can't re-send them after a GPU reset.
// Reload instead: go() keeps the stop in the hash, so the walk comes back at the same stop.
canvas.addEventListener("webglcontextrestored", () => {
  let prev = 0; try { prev = +sessionStorage.getItem("glReload") || 0; } catch { /* storage blocked */ }
  if (Date.now() - prev < 60000) { // the GPU keeps dropping us: don't loop
    $("#loading").classList.remove("done"); document.body.classList.add("is-loading"); setLoading("The graphics reset. Reload the page to continue."); return;
  }
  try { sessionStorage.setItem("glReload", String(Date.now())); } catch { /* storage blocked */ }
  location.reload();
});

const scene = new THREE.Scene();
const FOG = new THREE.Color(0xbcc8d2);
scene.fog = new THREE.FogExp2(FOG.clone(), 0.000037); // a clear coastal day: the bay stays blue out to the horizon
const camera = new THREE.PerspectiveCamera(38, 1, 1, 400000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.screenSpacePanning = false;
controls.maxPolarAngle = THREE.MathUtils.degToRad(86);
controls.minDistance = 25;
controls.maxDistance = 30000;
controls.rotateSpeed = 0.6;
controls.zoomSpeed = 0.9;

const az = THREE.MathUtils.degToRad(SUN_AZ), el = THREE.MathUtils.degToRad(SUN_EL);
const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
function makeSky() {
  const sky = new Sky();
  sky.scale.setScalar(300000);
  const u = sky.material.uniforms;
  u.turbidity.value = 4.4;
  u.rayleigh.value = 1.7;
  u.mieCoefficient.value = 0.0045;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(sunDir);
  return sky;
}
const skyMesh = makeSky(); skyMesh.renderOrder = 10; scene.add(skyMesh); // after every opaque thing: hidden sky is skipped
let SKY_CUBE; // the raw (linear, un-tonemapped) sky, rendered once: the haze takes its colour from the sky at the horizon
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky());
  scene.environment = pmrem.fromScene(envScene, 0, 1, 500000).texture;
  scene.environmentIntensity = 0.55;
  const skyRT = new THREE.WebGLCubeRenderTarget(32, { type: THREE.HalfFloatType });
  new THREE.CubeCamera(1, 1e6, skyRT).update(renderer, envScene);
  SKY_CUBE = skyRT.texture;
}
// Light is calibrated for Lambert surfaces (both terms divide by pi): flat sunlit ground = (sun*sin(el) + sky) / pi ~ 1.0,
// so the aerial photo shows its own colours in the sun, and shade (sky only) sits near half.
// Blue skylight (~10,000 K) against a warm sun (~5,500 K): flat sunlit ground = (sun*sin(el)*sunCol + sky*skyCol)/pi = 1,
// so the aerial photo shows its own colours in the sun; flat shade ~0.33 with B/R ~1.33. Re-solve LIGHT.sun if SUN_EL changes.
const LIGHT = { sky: 1.22, sun: 3.47 };
const hemi = new THREE.HemisphereLight(0xe1efff, 0x7d6f5c, LIGHT.sky);
scene.add(hemi);
const lam = (o) => new THREE.MeshLambertMaterial({ toneMapped: false, ...o });
const sun = new THREE.DirectionalLight(0xfff8ef, LIGHT.sun);
sun.castShadow = !PHONE;
sun.shadow.mapSize.set(2048, 2048);
renderer.shadowMap.autoUpdate = false; // shadows are recomputed only when the view moves (see the frame loop)
sun.shadow.bias = -0.0003;
sun.shadow.camera.near = 10;
sun.shadow.camera.far = 12000;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- shared land shader: the frame + beyond the map
const U = {
  uFocus: { value: new THREE.Vector3(0, 0, 99999) },
  uFocusAmt: { value: 0 },
  uFrameRot: { value: 0 },
  uBeyond: { value: 0 },
  uTime: { value: 0 },
  uGreen: { value: 1 },
  uSunDir: { value: new THREE.Vector3() },
  uSunHaze: { value: new THREE.Color(0xf3dcc0) },
  uSkyCube: { value: SKY_CUBE },
  uHazeWarm: { value: new THREE.Color(0xc9b49a) }, // the beyond stop's warm haze
  uAO: { value: null },
  uAOBox: { value: new THREE.Vector4(E.xmin, E.xmax, E.ymin, E.ymax) },
  // the County photo is white-balanced warm: a luminance-neutral cool correction for anything coloured from it
  uWB: { value: new THREE.Vector3(0.95, 1.0, 1.15) },
};
const CROP_FAR = PHONE ? 110 : 140; // beyond this (m from the eye) the Farm beds are the photo; nearer, tilled soil + 3D plants
// where the photo shows crops (tools/crops.py): up close those pixels turn to tilled soil and the 3D plants stand in
{
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true;
  U.uCropA = { value: blank }; U.uCropBoxA = { value: new THREE.Vector4(0, 0, 1, 1) };
  U.uCropB = { value: blank }; U.uCropBoxB = { value: new THREE.Vector4(0, 0, 1, 1) };
  U.uCropShow = { value: 0 };
  const ms = (S.crops && S.crops.masks) || [];
  ms.slice(0, 2).forEach((m, i) => {
    new THREE.TextureLoader().load(DV("data/" + m.file), (t) => {
      t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
      U[i ? "uCropB" : "uCropA"].value = t;
      U[i ? "uCropBoxB" : "uCropBoxA"].value.set(...m.box);
    });
  });
}
const NOISE_GLSL = `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float vnoise2(vec2 x) {
  vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  vec3 I = vec3(i, 0.0);
  return mix(mix(hash3(I), hash3(I + vec3(1,0,0)), f.x), mix(hash3(I + vec3(0,1,0)), hash3(I + vec3(1,1,0)), f.x), f.y);
}`;
const CLOUD_Y = 1700; // the cloud deck (clouds mesh); its shadows are cast from here
const FRAME_GLSL = `
      // crops in the photo become bare tilled soil once the 3D plants are standing on it
      if (uCropShow > 0.001 && uIsBuilding < 0.5) {
        float fpc = length(fwidth(vWPos)); // metres per pixel (outside the per-pixel branch: derivatives need every pixel)
        float cDist = distance(cameraPosition, vWPos);
        float cropNear = 1.0 - smoothstep(${(CROP_FAR * 0.64).toFixed(1)}, ${CROP_FAR.toFixed(1)}, cDist); // farther, the beds stay the photo
        if (cropNear > 0.001) {
          vec2 wp = vec2(vWPos.x, -vWPos.z);
          vec2 a = (wp - uCropBoxA.xy) / (uCropBoxA.zw - uCropBoxA.xy), b = (wp - uCropBoxB.xy) / (uCropBoxB.zw - uCropBoxB.xy);
          float cm = 0.0;
          if (a.x > 0.0 && a.y > 0.0 && a.x < 1.0 && a.y < 1.0) cm = texture2D(uCropA, a).r;
          if (b.x > 0.0 && b.y > 0.0 && b.x < 1.0 && b.y < 1.0) cm = max(cm, texture2D(uCropB, b).r);
          // each clod octave only where a pixel is finer than its cells; beyond that it settles to its mean (no sparkle)
          float clod = mix(0.5, vnoise(vWPos * 4.0), 1.0 - smoothstep(0.0625, 0.125, fpc)) * 0.6
                     + mix(0.5, vnoise(vWPos * 13.0), 1.0 - smoothstep(0.019, 0.038, fpc)) * 0.4;
          vec3 soil = vec3(0.19, 0.12, 0.055) * mix(0.72, 1.12, clod);
          diffuseColor.rgb = mix(diffuseColor.rgb, soil, smoothstep(0.15, 0.7, cm) * uCropShow * 0.9 * cropNear);
        }
      }
      // lush season: the 2025 flight was in dry summer; show grass and leaves green (soil, paths, roofs untouched)
      vec3 wbP = mix(vec3(1.0), uWB, uPhoto); // the photo's warm white balance, corrected
      if (uGrade > 0.5) {
        vec3 c0 = diffuseColor.rgb;
        float L0 = dot(c0, vec3(0.2126, 0.7152, 0.0722));
        float gr = c0.g / max(c0.r, 1e-4), bg = c0.b / max(c0.g, 1e-4);
        float veg = smoothstep(0.58, 0.7, gr) * (1.0 - smoothstep(0.5, 0.64, bg)) * smoothstep(0.004, 0.02, L0);
        vec3 lush = L0 * vec3(0.58, 1.06, 0.42) * mix(0.62, 0.9, smoothstep(0.85, 1.1, gr));
        // keep some of the photo's own texture and warmth so it reads as real grass, not paint
        // and the small-scale light/dark of real turf (mowing stripes, clumps, bare patches) comes through from the photo
        lush = mix(lush, c0 * vec3(0.62, 0.97, 0.62), 0.4);
        lush *= mix(0.9, 1.08, vnoise(vWPos * 0.21)) * mix(0.94, 1.04, vnoise(vWPos * 1.3));
        diffuseColor.rgb = mix(c0 * wbP, lush, veg * uGrade * uGreen);
      } else diffuseColor.rgb *= wbP;
      // shade: the County photo clips tree and building shadows to near-black. Real shade under a clear sky is a dark slate
      // green-grey, so the darkest pixels get a cool floor (additive, fading out by linear luminance 0.05). Land only.
      if (uIsBuilding < 0.5) {
        float Ls = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb += vec3(0.016, 0.023, 0.025) * (1.0 - smoothstep(0.0, 0.05, Ls));
      }
      // up close the 3-inch photo goes soft; fine clods and grain in the soil (and grass) fill in below its pixels
      if (uIsBuilding < 0.5) {
        float fpw = length(fwidth(vWPos)); // ground metres per pixel; outside the per-pixel branch below
        float near = 1.0 - smoothstep(40.0, 260.0, distance(cameraPosition, vWPos));
        if (near > 0.001 && fpw < 0.071) { // each octave fades to its mean once a pixel is wider than its cells
          float grain = (vnoise(vWPos * 7.0) - 0.5) * 0.55 * (1.0 - smoothstep(0.036, 0.071, fpw));
          if (fpw < 0.022) grain += (vnoise(vWPos * 23.0) - 0.5) * 0.3 * (1.0 - smoothstep(0.011, 0.022, fpw));
          if (fpw < 0.0082) grain += (vnoise(vWPos * 61.0) - 0.5) * 0.15 * (1.0 - smoothstep(0.0041, 0.0082, fpw));
          diffuseColor.rgb *= 1.0 + grain * 0.32 * near;
        }
      }
      // cloud shadows: follow the sun ray up to the cloud deck (clouds mesh, y = ${CLOUD_Y}) and read the same cloud field
      // (scale and drift mirror cloudMat). They go when the clouds go (camera above 900-1550 m), in the beyond stop, and
      // while a story frame is up. Applied to the sun only (landShader, lights_fragment_end).
      float cloudSh = 0.0;
      {
        float cfade = (1.0 - smoothstep(900.0, 1550.0, cameraPosition.y)) * (1.0 - uBeyond) * (1.0 - uFocusAmt);
        if (cfade > 0.001) {
          vec2 cpos = vWPos.xz + uSunDir.xz / max(uSunDir.y, 0.2) * (${CLOUD_Y.toFixed(1)} - vWPos.y);
          vec2 cp = cpos * 0.00022 + vec2(uTime * 0.0015, uTime * 0.0006);
          float cn = 0.5 * vnoise2(cp); cp *= 2.03;
          cn += 0.25 * vnoise2(cp); cp *= 2.03;
          cn += 0.125 * vnoise2(cp);
          cloudSh = smoothstep(0.55, 0.66, cn + 0.047) * cfade; // +0.047: the mean of the 2 finer octaves the sky adds
        }
      }
      // steep faces (tree crowns, quarry walls) can't show the photo, which was taken from above: shade them as foliage in shadow
      // contact shading where the ground meets building walls (baked from the footprints)
      if (uIsBuilding < 0.5) {
        vec2 auv = vec2((vWPos.x - uAOBox.x) / (uAOBox.y - uAOBox.x), (-vWPos.z - uAOBox.z) / (uAOBox.w - uAOBox.z));
        float inA = step(0.0, auv.x) * step(auv.x, 1.0) * step(0.0, auv.y) * step(auv.y, 1.0);
        diffuseColor.rgb *= mix(1.0, texture2D(uAO, clamp(auv, 0.0, 1.0)).r, inA);
      }
      // no extra relief term: the aerial photo already holds the real sun's slope shading (~1.6:1 sun-facing vs away on
      // open campus slopes), and Lambert on the 1.5x normals adds more. A third pass made ravines muddy and sunny faces chalky.
      float steep = (1.0 - uIsBuilding) * smoothstep(0.18, 0.7, 1.0 - normalize(vWNrm).y);
      // forest floor: when the 3D trees stand on this ground, the photo's treetops become shaded understory
      float under = uGround * smoothstep(2.0, 6.0, vFol.x);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.36, 0.38, 0.32), under);
      // forest seen as the flat photo (before its 3D trees load in) takes the same tone as the 3D forest:
      // darker, with the shade between crowns, so the switch to 3D trees doesn't change the colour
      float flatCan = (1.0 - uGround) * (1.0 - uIsBuilding) * smoothstep(2.0, 6.0, vFol.x);
      if (flatCan > 0.001) {
        float gaps = mix(0.62, 1.0, smoothstep(0.3, 0.7, vnoise(vWPos * 0.22) * 0.65 + vnoise(vWPos * 0.6) * 0.35));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.85, 0.95, 1.05) * gaps, flatCan);
      }
      // low, steep faces by the sea are the sandstone and mudstone bluffs (West Cliff, Natural Bridges): layered rock in
      // tan and grey, darker at the wet foot; steep faces inland are wooded ravines, so they keep a foliage-in-shade tone
      float bluff = steep * (1.0 - smoothstep(28.0, 75.0, vWPos.y));
      vec3 strata = vec3(0.58, 0.52, 0.43) * mix(0.72, 1.12, vnoise(vec3(vWPos.x * 0.25, vWPos.y * 1.7, vWPos.z * 0.25)) * 0.7 + vnoise(vWPos * 1.9) * 0.3);
      strata *= mix(0.55, 1.0, smoothstep(0.8, 5.0, vWPos.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.58, 0.48), steep * 0.6 * (1.0 - bluff));
      diffuseColor.rgb = mix(diffuseColor.rgb, strata, bluff * 0.85);
      float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
      vec2 rel = vWPos.xz - uFocus.xy;
      float cr = cos(uFrameRot), sr = sin(uFrameRot);
      vec2 q = abs(vec2(cr * rel.x - sr * rel.y, sr * rel.x + cr * rel.y));
      float d = max(q.x, q.y);
      float k = smoothstep(uFocus.z, uFocus.z + 6.0 + uFocus.z * 0.02, d) * uFocusAmt;
      // outside the frame the world stays real, just quieter: colour drains most of the way and the light drops, like the edge of a print
      vec3 quiet = mix(vec3(lum), diffuseColor.rgb, 0.22) * vec3(0.52, 0.5, 0.47);
      diffuseColor.rgb = mix(diffuseColor.rgb, quiet, k);
      // viewfinder light: a warm band along the border, heavier crop marks at the corners
      float corner = step(uFocus.z * 0.74, min(q.x, q.y));
      float lw = (2.0 + uFocus.z * 0.007) * mix(1.0, 2.2, corner);
      float edge = (1.0 - smoothstep(0.0, lw, abs(d - uFocus.z))) * uFocusAmt;
      float glow = (1.0 - smoothstep(0.0, lw * 6.0, uFocus.z - d)) * step(d, uFocus.z) * uFocusAmt;
      diffuseColor.rgb *= 1.0 + glow * 0.1;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.62) * 1.1, edge * mix(0.42, 0.9, corner));
      vec3 duo = mix(vec3(0.16, 0.10, 0.06), vec3(0.96, 0.80, 0.56), smoothstep(0.02, 0.62, lum));
      diffuseColor.rgb = mix(diffuseColor.rgb, duo, uBeyond * 0.8);`;
// aerial perspective: a marine layer thickest in the low air (exponential, real-metre scale height), mixed in display-linear
// light after tone mapping, coloured by the sky just above the horizon at that azimuth, so far land and sea meet the
// sky without a seam. ?haze= in 1e-5 per metre (0 = off).
// Off by default (Ian prefers the clear view); ?haze=5 brings the marine layer back for comparison.
const HZ_B0 = (() => { const q = parseFloat(new URLSearchParams(location.search).get("haze")); return q >= 0 ? q * 1e-5 : 0; })();
const HZ_HS = 700; // marine-layer scale height, real metres
const HAZE_GLSL = `
  {
    vec3 hr = vWPos - cameraPosition;
    float fd = length(hr);
    vec3 vdir = hr / max(fd, 1e-3);
    float h0 = max(cameraPosition.y, 0.0) * ${(1 / EXAG).toFixed(5)}, h1 = max(vWPos.y, 0.0) * ${(1 / EXAG).toFixed(5)}, dh = h1 - h0;
    float e0 = exp(-h0 / ${HZ_HS.toFixed(1)});
    float dens = abs(dh) > 0.5 ? ${HZ_HS.toFixed(1)} * (e0 - exp(-h1 / ${HZ_HS.toFixed(1)})) / dh : e0;
    float ff = ${HZ_B0 > 0 ? "1.0" : "0.0"} * (1.0 - exp(-${HZ_B0.toExponential(3)} * fd * dens));
    // in-scatter colour: the sky just above the horizon at this azimuth (never the zenith or the sun: no blob under a top-down camera)
    vec2 hz = vdir.xz; float hl = length(hz); hz = hl > 1e-4 ? hz / hl : vec2(1.0, 0.0);
    vec3 sk = min(textureCube(uSkyCube, normalize(vec3(hz.x, max(vdir.y, 0.0) + 0.05, hz.y))).rgb, vec3(4.0));
    // the same ACES fit three applies to the Sky mesh (exposure ${renderer.toneMappingExposure})
    sk *= ${(renderer.toneMappingExposure / 0.6).toFixed(5)};
    sk = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * sk;
    sk = (sk * (sk + 0.0245786) - 0.000090537) / (sk * (0.983729 * sk + 0.4329510) + 0.238081);
    sk = clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * sk, 0.0, 1.0);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(sk, uHazeWarm, uBeyond), ff);
  }`;
// opts.leak: share of the sun that gets through a 3D shadow (the photo already holds the real shadows, sun matched to it)
// opts.photo: 1 = colour comes from the County photo, so it takes the white-balance fix (uWB)
function landShader(mat, key, isBuilding = 0, grade = isBuilding ? 0 : 1, opts = {}) {
  const leak = opts.leak ?? (isBuilding ? 0 : 0.4), photo = opts.photo ?? 0;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nattribute vec2 aFol;\nvarying vec2 vFol;")
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);\nvFol = aFol;")
      .replace("#include <fog_vertex>", "#include <fog_vertex>\n#ifdef USE_INSTANCING\nvWPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif");
    sh.uniforms.uGround = mat.userData.uGround || { value: 0 };
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nvarying vec2 vFol;\n${NOISE_GLSL}\nuniform float uGround;\nuniform vec3 uFocus;\nuniform float uFocusAmt;\nuniform float uFrameRot;\nuniform float uBeyond;\nuniform float uTime;\nuniform float uGreen;\nuniform vec3 uSunDir;\nuniform vec3 uSunHaze;\nuniform sampler2D uAO;\nuniform vec4 uAOBox;\nuniform sampler2D uCropA;\nuniform vec4 uCropBoxA;\nuniform sampler2D uCropB;\nuniform vec4 uCropBoxB;\nuniform float uCropShow;\nuniform vec3 uWB;\nuniform samplerCube uSkyCube;\nuniform vec3 uHazeWarm;\nconst float uIsBuilding = ${isBuilding.toFixed(1)};\nconst float uGrade = ${grade.toFixed(1)};\nconst float uPhoto = ${photo.toFixed(1)};`)
      .replace("#include <color_fragment>", "#include <color_fragment>\n" + FRAME_GLSL)
      .replace("#include <tonemapping_fragment>", "#include <tonemapping_fragment>\n" + HAZE_GLSL).replace("#include <fog_fragment>", "")
      // cloud shadows take 70% of the sun (and its glitter on the sea), none of the sky
      .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.directDiffuse *= 1.0 - 0.7 * cloudSh;\nreflectedLight.directSpecular *= 1.0 - 0.7 * cloudSh;");
    if (leak > 0) {
      // the photo already holds these same shadows: let some sun through 3D shadows here so they don't double up
      const chunk = THREE.ShaderChunk.lights_fragment_begin, hook = "? getShadow( directionalShadowMap";
      if (!chunk.includes(hook)) console.warn("landShader: shadow leak hook not found");
      sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_begin>",
        chunk.replace(hook, `? ${leak.toFixed(3)} + ${(1 - leak).toFixed(3)} * getShadow( directionalShadowMap`));
    }
  };
  mat.customProgramCacheKey = () => key + "|" + isBuilding + "|" + grade + "|" + leak + "|" + photo;
  return mat;
}

U.uSunDir.value.copy(sunDir);
U.uAO.value = await takeTex(DV("data/" + (S.ao || "ao.png"))).catch(() => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t;
});

// ---------------------------------------------------------------- imagery tiles (County of Santa Cruz 2025, 3-inch)
setLoading("Loading the aerial photos");
const TL = S.tiles;
const TW = (E.xmax - E.xmin) / TL.cols, TH = (E.ymax - E.ymin) / TL.rows;
const baseFile = await take(DV("data/" + TL.base)), baseTex = await fileTex(baseFile);
baseTex.colorSpace = THREE.SRGBColorSpace;
baseTex.anisotropy = MAX_ANISO;
const bmLoader = new THREE.ImageBitmapLoader();
bmLoader.setOptions({ imageOrientation: "flipY" });
async function loadBitmapTex(url) {
  const t = new THREE.Texture(await createImageBitmap(await take(url), { imageOrientation: "flipY", colorSpaceConversion: "none" })); // as bmLoader does
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO; t.needsUpdate = true;
  return t;
}

function heightNormal(f, x, y, e = 2) {
  const hx = (f(x + e, y) - f(x - e, y)) / (2 * e);
  const hy = (f(x, y + e) - f(x, y - e)) / (2 * e);
  return new THREE.Vector3(-hx, 1, hy).normalize();
}
const SEG = PHONE ? 66 : 128;
// Coarser index buffers for the campus tiles' grid (one set shared by every tile: same grid, same vertices).
// Inside, cells of s x s; along the tile's own border every vertex is kept, so a neighbour drawn at any level meets
// it vertex for vertex: no cracks. Far tiles drew ~1 triangle per pixel (2.8M at Chadwick) for ground that's smooth.
const TILE_IDX = {};
function tileIndex(g, s) {
  const W = g.parameters.widthSegments, H = g.parameters.heightSegments, key = W + "x" + H + "/" + s;
  if (TILE_IDX[key]) return TILE_IDX[key];
  const W1 = W + 1, V = (i, j) => j * W1 + i;
  const turn = (a, b, c) => { const ai = a % W1, aj = (a / W1) | 0, bi = b % W1, bj = (b / W1) | 0, ci = c % W1, cj = (c / W1) | 0;
    return (bi - ai) * (cj - aj) - (bj - aj) * (ci - ai); };
  const ref = g.index.array, sgn = Math.sign(turn(ref[0], ref[1], ref[2])); // the plane's own front-facing turn
  const out = [];
  const tri = (a, b, c) => { const t = turn(a, b, c); if (!t) return; if (Math.sign(t) === sgn) out.push(a, b, c); else out.push(a, c, b); };
  const fine = (x0, x1, y0, y1) => { for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) { tri(V(i, j), V(i, j + 1), V(i + 1, j)); tri(V(i, j + 1), V(i + 1, j + 1), V(i + 1, j)); } };
  const lines = (n) => { const l = []; for (let v = 0; v < n; v += s) l.push(v); l.push(n); return l; };
  const xs = lines(W), ys = lines(H);
  for (let b = 0; b < ys.length - 1; b++) for (let a = 0; a < xs.length - 1; a++) {
    const x0 = xs[a], x1 = xs[a + 1], y0 = ys[b], y1 = ys[b + 1];
    const fT = y0 === 0, fB = y1 === H, fL = x0 === 0, fR = x1 === W;
    // the cell's outline: its corners, plus every vertex along an edge that is the tile's border
    const loop = [];
    for (let i = x0; i < x1; i++) if (i === x0 || fT) loop.push(V(i, y0));
    for (let j = y0; j < y1; j++) if (j === y0 || fR) loop.push(V(x1, j));
    for (let i = x1; i > x0; i--) if (i === x1 || fB) loop.push(V(i, y1));
    for (let j = y1; j > y0; j--) if (j === y1 || fL) loop.push(V(x0, j));
    // fan from a corner whose two edges are both coarse (the cell is convex, so the fan covers it exactly)
    const root = [[V(x0, y0), !fT && !fL], [V(x1, y0), !fT && !fR], [V(x1, y1), !fB && !fR], [V(x0, y1), !fB && !fL]].find((c) => c[1]);
    if (!root) { fine(x0, x1, y0, y1); continue; }
    const r = loop.indexOf(root[0]), n = loop.length;
    for (let k = 1; k < n - 1; k++) tri(loop[r], loop[(r + k) % n], loop[(r + k + 1) % n]);
  }
  return (TILE_IDX[key] = new THREE.BufferAttribute(W1 * (H + 1) < 65536 ? new Uint16Array(out) : new Uint32Array(out), 1));
}
const tiles = [];
for (let r = 0; r < TL.rows; r++) {
  for (let c = 0; c < TL.cols; c++) {
    const x0 = E.xmin + c * TW, y1 = E.ymax - r * TH;
    const segY = Math.round((SEG * TH) / TW);
    const g = new THREE.PlaneGeometry(TW, TH, SEG, segY);
    g.rotateX(-Math.PI / 2);
    g.translate(x0 + TW / 2, 0, -(y1 - TH / 2));
    const p = g.attributes.position, n = g.attributes.normal;
    const fol = new Float32Array(p.count * 2);
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), y = -p.getZ(k);
      const gH = groundAt(x, y);
      p.setY(k, gH);
      fol[k * 2] = Math.max(0, surfAt(x, y) - gH);
      fol[k * 2 + 1] = crownAt(x, y);
      const nn = heightNormal(groundAt, x, y);
      n.setXYZ(k, nn.x, nn.y, nn.z);
    }
    g.setAttribute("aFol", new THREE.BufferAttribute(fol, 2));
    g.computeBoundingSphere();
    const gg = g;
    const map = baseTex.clone();
    map.repeat.set(1 / TL.cols, 1 / TL.rows);
    map.offset.set(c / TL.cols, 1 - (r + 1) / TL.rows);
    const mat = lam({ map });
    mat.userData.uGround = { value: 0 };
    landShader(mat, "land", 0, 1, { photo: 1 });
    const mesh = new THREE.Mesh(g, mat);
    // the ground takes shadows but doesn't cast them: with a 40-degree sun its own shadows cover <0.1% of any view,
    // and as a caster it was ~3/4 of every shadow-map redraw
    mesh.castShadow = false; mesh.receiveShadow = !PHONE;
    scene.add(mesh);
    const cx = x0 + TW / 2, cy = y1 - TH / 2;
    tiles.push({ r, c, mesh, mat, baseMap: map, tex: {}, loading: {}, target: 0, px: 0, surfGeo: g, groundGeo: gg, idx1: g.index, gStep: 1, trees: {}, treeLvl: 0,
      center: new THREE.Vector3(cx, surfAt(cx, cy), -cy), radius: Math.hypot(TW, TH) / 2 + 30 });
  }
}

// the two gardens' outlines (the Farm, the Chadwick Garden)
const inRing = (x, y, ring) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) c = !c;
  }
  return c;
};
const GARDENS = ["farm", "chadwick"].map((k) => S.places[k].ring);
const inGarden = (x, y) => GARDENS.some((r) => inRing(x, y, r));

// ---------------------------------------------------------------- trees: every crown found in the 3-inch photo, as a 3D tree
setLoading("Growing the trees");
const TR = S.trees;
const treeBytes = await (async () => {
  const blob = await take(DV("data/" + TR.file));
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const c = document.createElement("canvas");
  c.width = TR.width; c.height = TR.rows;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, TR.width, TR.rows).data;
  const out = new Uint8Array(TR.width * TR.rows * 3);
  for (let i = 0, j = 0; i < d.length; i += 4) { out[j++] = d[i]; out[j++] = d[i + 1]; out[j++] = d[i + 2]; }
  bmp.close?.();
  return out;
})();
// ---------------------------------------------------------------- foliage artwork, drawn once in code at high resolution
function makeCanvas(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }
let aseed = 5;
const arnd = () => (aseed = (aseed * 16807) % 2147483647) / 2147483647;
// Foliage art: 2 x 2 atlases (a card picks one cell), drawn grey and tinted per tree. Phones draw them at half size.
const greyS = (v) => { v = Math.max(0, Math.min(255, Math.round(v))); return `rgb(${v},${v},${v})`; };
// conifer: each 512 x 1024 cell is one branch, a curved axis with flat two-ranked redwood sprays fanning out to fill the
// card's visible trapezoid (u 0.42-0.58 at the base, 0-1 at the tip); outer tips light, inner and lower foliage darker
function sprayTexture() {
  const CW = 512, CH = 1024, k = PHONE ? 0.5 : 1, [c, g] = makeCanvas(CW * 2 * k, CH * 2 * k);
  if (PHONE) g.scale(0.5, 0.5);
  g.lineCap = "round";
  for (let cell = 0; cell < 4; cell++) {
    const ox = (cell & 1) * CW, oy = (cell >> 1) * CH;
    g.save(); g.translate(ox, oy);
    g.beginPath(); g.rect(8, 8, CW - 16, CH - 16); g.clip();
    const yOf = (v) => CH - 10 - v * (CH - 24);                 // v: 0 at the trunk (cell bottom) .. 1 at the tip (cell top)
    const vOf = (y) => (CH - 10 - y) / (CH - 24);
    const hw = (v) => CW * (0.08 + 0.42 * v) - 12;              // half-width of the card's visible trapezoid at v
    const axX = (v) => CW / 2 + Math.sin(v * 2.2 + cell) * 14 * v;
    const inside = (x, y) => { const v = vOf(y); return v > 0.01 && v < 0.985 && Math.abs(x - axX(v)) < hw(v); };
    const shade = (x, y) => { const v = vOf(y); return 120 + 115 * Math.min(1, Math.max(0, 0.12 + 0.5 * v + 0.42 * Math.abs(x - axX(v)) / Math.max(30, hw(v)) + (arnd() - 0.5) * 0.18)); };
    // one flat spray: a short rachis with two-ranked needles; one path per half-spray (inner darker, outer lighter)
    const spray = (x0, y0, ang, len) => {
      const steps = Math.max(4, Math.floor(len / (2.4 + arnd() * 1.0)));
      const mxp = x0 + Math.cos(ang) * len * 0.5, myp = y0 + Math.sin(ang) * len * 0.5;
      const pIn = new Path2D(), pOut = new Path2D();
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, x = x0 + Math.cos(ang) * len * t, y = y0 + Math.sin(ang) * len * t;
        if (!inside(x, y)) break;
        const l = (7 + arnd() * 6) * Math.pow(Math.sin(Math.PI * (0.15 + 0.8 * t)), 0.7);
        for (const sd of [-1, 1]) {
          if (arnd() < 0.06) continue;
          const a = ang + sd * (1.0 + arnd() * 0.4), ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l;
          const pp = t < 0.5 ? pIn : pOut; pp.moveTo(x, y); pp.lineTo(ex, ey);
        }
      }
      const sh = shade(mxp, myp);
      g.lineWidth = 2.3; g.strokeStyle = greyS(sh - 14); g.stroke(pIn); g.strokeStyle = greyS(sh + 10); g.stroke(pOut);
    };
    // a branchlet: curved stem from the axis toward the trapezoid edge, sprays alternating along it (a foliage pad)
    const branchlet = (v0, side) => {
      const v1 = Math.min(0.95, v0 + 0.05 + arnd() * 0.09);
      const x0 = axX(v0), y0 = yOf(v0), x1 = axX(v1) + side * hw(v1) * (0.8 + arnd() * 0.15), y1 = yOf(v1);
      const mx = (x0 + x1) / 2 + side * 10, my = (y0 + y1) / 2 + 25;
      const P = (t) => [(1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * mx + t * t * x1, (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * my + t * t * y1];
      g.strokeStyle = greyS(105); g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke();
      const blen = Math.hypot(x1 - x0, y1 - y0), n = Math.max(3, Math.floor(blen / (6 + arnd() * 3)));
      let gap = 0;
      for (let i = 1; i <= n; i++) {
        const t = i / n, [x, y] = P(t), [xa, ya] = P(Math.min(1, t + 0.02)), ang = Math.atan2(ya - y, xa - x);
        if (gap > 0) { gap--; continue; }
        if (arnd() < 0.07) { gap = 1 + Math.floor(arnd() * 3); continue; } // holes between sprays
        const env = Math.pow(Math.sin(Math.PI * (0.1 + 0.85 * t)), 0.6), len = (44 + arnd() * 46) * env;
        const sd = i % 2 ? 1 : -1;
        spray(x, y, ang + sd * (0.55 + arnd() * 0.4), len);
        if (arnd() < 0.5) spray(x, y, ang + (arnd() - 0.5) * 0.3, len * 0.6);
      }
      spray(x1, y1, Math.atan2(y1 - my, x1 - mx), 24 + arnd() * 14);
    };
    g.strokeStyle = greyS(100); g.lineWidth = 7;
    g.beginPath(); g.moveTo(axX(0), yOf(0)); for (let v = 0.05; v <= 0.96; v += 0.05) g.lineTo(axX(v), yOf(v)); g.stroke();
    const m = 9 + Math.floor(arnd() * 4);
    for (let j = 0; j < m; j++) { const v0 = 0.04 + ((j + 0.1 + arnd() * 0.8) / m) * 0.84; if (arnd() < 0.12) continue; branchlet(v0, j % 2 ? 1 : -1); if (arnd() < 0.7) branchlet(v0 + 0.02, j % 2 ? -1 : 1); }
    for (let v = 0.12; v < 0.95; v += 0.03 + arnd() * 0.03) spray(axX(v), yOf(v), -Math.PI / 2 + (arnd() - 0.5) * 1.6, 22 + arnd() * 18);
    g.restore();
  }
  return c;
}
// broadleaf: each 512 x 512 cell is one dense, ragged leaf clump, lit at the top and rim, darker low in the centre,
// with twig stubs below (the card UVs put the canvas top at the card top)
function leafTexture() {
  const CW = 512, k = PHONE ? 0.5 : 1, [c, g] = makeCanvas(CW * 2 * k, CW * 2 * k);
  if (PHONE) g.scale(0.5, 0.5);
  for (let cell = 0; cell < 4; cell++) {
    const ox = (cell & 1) * CW, oy = (cell >> 1) * CW;
    g.save(); g.translate(ox, oy);
    g.beginPath(); g.rect(8, 8, CW - 16, CW - 16); g.clip();
    // several overlapping sub-clumps, not one disc: the card's outline breaks up into lobes and gaps
    const cx = CW / 2, cy = CW / 2 + 8, R = CW * 0.44 - 8;
    g.lineCap = "round";
    for (let q = 0; q < 3; q++) { g.strokeStyle = greyS(95); g.lineWidth = 6 - q; const x = cx + (arnd() - 0.5) * 120; g.beginPath(); g.moveTo(x, CW - 10); g.quadraticCurveTo(x + (arnd() - 0.5) * 60, CW * 0.75, cx + (arnd() - 0.5) * 160, cy + (arnd() - 0.3) * 60); g.stroke(); }
    const subs = [];
    const ns = 5 + Math.floor(arnd() * 3);
    for (let j = 0; j < ns; j++) {
      const a = arnd() * Math.PI * 2, d = (j === 0 ? 0.08 : 0.3 + arnd() * 0.28) * R;
      subs.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * 0.85 - 0.08 * R, r: R * (j === 0 ? 0.56 : 0.38 + arnd() * 0.16), ph: arnd() * 6.28 });
    }
    for (const sc of subs) {
      const n = Math.round(1900 * (sc.r / R) ** 2 * 3.6);
      for (let i = 0; i < n; i++) {
        const a = arnd() * Math.PI * 2, rr = Math.sqrt(arnd());
        const edge = sc.r * (0.9 + 0.1 * Math.sin(4 * a + sc.ph) + 0.06 * Math.sin(9 * a + sc.ph * 2));
        if (arnd() < 0.08 + 0.35 * rr ** 6) continue;  // gaps, thinning to a ragged rim
        const x = sc.x + Math.cos(a) * edge * rr, y = sc.y + Math.sin(a) * edge * rr;
        if (Math.hypot(x - cx, y - cy) > R) continue;
        const up = (cy - y) / R, sv = 0.5 + 0.34 * up + 0.22 * rr + (arnd() - 0.5) * 0.22; // lit top and outer leaves
        g.fillStyle = greyS(110 + 125 * Math.min(1, Math.max(0, sv)));
        const L = 8 + arnd() * 6, Wd = 3.5 + arnd() * 3, rot = a + (arnd() - 0.5) * 1.8;
        g.beginPath(); g.ellipse(x, y, L, Wd, rot, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
  }
  return c;
}
// which atlas cell a card shows: from its own sequence (rnd() would reshape every tree), one 0.5 x 0.5 window each
const atlasCells = (seed0) => { let cs = seed0; return () => { cs = (cs * 16807) % 2147483647; const q = cs % 4; return [(q & 1) * 0.5, (q >> 1) * 0.5]; }; };
const cuv = (uvs, [ou, ov]) => uvs.map((x, i) => (i % 2 ? ov : ou) + x * 0.5);
function foliageTex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = MAX_ANISO;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.premultiplyAlpha = true; // the canvas is premultiplied already: no black fringes in the mipmaps (treeShader undoes it)
  return t;
}
const SPRAY_TEX = foliageTex(sprayTexture()), LEAF_TEX = foliageTex(leafTexture());

// ---------------------------------------------------------------- tree geometry from cards (unit height, crown radius 1)
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function cardBuilder() {
  const pos = [], nor = [], uv = [], at = [];
  return {
    quad(a, b, c, d, n, uvs) {
      // a b c d counter-clockwise; uvs [ua,va, ub,vb, uc,vc, ud,vd]
      for (const [p, k] of [[a, 0], [b, 1], [c, 2], [a, 0], [c, 2], [d, 3]]) {
        pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); uv.push(uvs[k * 2], uvs[k * 2 + 1]); at.push(p[1]);
      }
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute("aT", new THREE.Float32BufferAttribute(at, 1));
      return g;
    },
  };
}
const nrm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
// redwood / Douglas fir: drooping branch sprays in whorls, narrowing to a spire
// irr (0..1) makes a real-looking individual: uneven whorls, missing branches, a crown heavier on one side
function coniferCards(tiers, per, base = 0.15, span = 0.8, width = 1, irr = 0, leader = true, asp = 6) {
  const B = cardBuilder();
  const cell = atlasCells(7 + tiers * 131 + per * 17 + Math.round(irr * 1000));
  const leanA = rnd() * Math.PI * 2, leanK = irr * 0.38;
  for (let i = 0; i < tiers; i++) {
    const f = THREE.MathUtils.clamp((i + 0.5 + (rnd() - 0.5) * irr * 0.7) / tiers, 0.02, 0.98);
    const y = base + f * span;
    const Rt = width * Math.pow(1 - f * 0.94, 1.05) * (0.82 + rnd() * 0.32);
    for (let k = 0; k < per; k++) {
      if (irr && rnd() < 0.16 * irr) continue;
      const ang = (k / per + i * 0.37 + rnd() * 0.18) * Math.PI * 2;
      const R = Rt * (1 + leanK * Math.cos(ang - leanA)) * (1 - irr * 0.3 + rnd() * irr * 0.6);
      // droop as a real angle after the (r, h, r) scale: tan 0.7 (35 deg) on the lowest whorl easing to tan 0.2 (11 deg) at the top
      const L = Math.max(0.07, R), droop = (0.7 - 0.5 * f) * (0.8 + 0.4 * rnd()) * L / asp;
      const dx = Math.cos(ang), dz = Math.sin(ang), px = -dz, pz = dx;
      const wB = 0.05, wT = Math.max(0.1, 0.62 * L), yb = y + 0.01 / asp, yt = y - droop, tilt = (rnd() - 0.5) * 1.1 * wT / asp; // card roll up to +-29 deg
      const n = nrm(dx * 0.7, 0.72, dz * 0.7);
      B.quad([px * wB, yb, pz * wB], [-px * wB, yb, -pz * wB],
             [dx * L - px * wT, yt - tilt, dz * L - pz * wT], [dx * L + px * wT, yt + tilt, dz * L + pz * wT],
             n, cuv([0.42, 0, 0.58, 0, 1, 1, 0, 1], cell()));
    }
  }
  // the leader: two crossed sprays standing up at the top (old redwoods often lose theirs)
  if (leader) for (const a of [0, Math.PI / 2]) {
    const px = Math.cos(a) * 0.09, pz = Math.sin(a) * 0.09;
    B.quad([-px, 0.8, -pz], [px, 0.8, pz], [px * 0.5, 1.0, pz * 0.5], [-px * 0.5, 1.0, -pz * 0.5], [0, 1, 0], cuv([0, 0, 1, 0, 1, 1, 0, 1], cell()));
  }
  return B.build();
}
// a dark inner volume so the crown never reads as hollow
function coniferCore(seg, base = 0.16, span = 0.82, width = 1) {
  const g = new THREE.ConeGeometry(0.42 * width, span, seg, 1, true);
  g.translate(0, base + span / 2, 0);
  const p = g.attributes.position, n = g.attributes.normal;
  for (let k = 0; k < p.count; k++) { const v = nrm(p.getX(k), 0.5, p.getZ(k)); n.setXYZ(k, v[0], v[1], v[2]); }
  g.deleteAttribute("uv");
  return withT(g.index ? g.toNonIndexed() : g);
}
// coast live oak / bay / madrone: leafy clusters facing out from a few masses; crown from ~35% of the height
function makeBlobs(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = i === 0 ? 0.55 + rnd() * 0.12 : 0.36 + rnd() * 0.24, a = rnd() * Math.PI * 2, d = i === 0 ? rnd() * 0.12 : 0.3 + rnd() * 0.3;
    out.push({ s, c: [Math.cos(a) * d, 0.64 + (i === 0 ? 0.08 : rnd() * 0.2 - 0.08), Math.sin(a) * d] });
  }
  return out;
}
let BLOBS = makeBlobs(4);
function broadleafCards(blobs, per) {
  const B = cardBuilder();
  const cell = atlasCells(11 + blobs * 97 + per);
  for (const { s, c } of BLOBS.slice(0, blobs)) {
    for (let k = 0; k < per; k++) {
      // directions biased upward and outward (light-seeking)
      let dx = rnd() * 2 - 1, dy = rnd() * 1.4 - 0.4, dz = rnd() * 2 - 1;
      [dx, dy, dz] = nrm(dx, dy, dz);
      const p = [c[0] + dx * s * 0.9, c[1] + dy * s * 0.62 * 0.9, c[2] + dz * s * 0.9];
      const q = s * (0.5 + rnd() * 0.2);
      let ux = -dz, uz = dx; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
      const vx = dy * uz, vy = (dz * ux - dx * uz) * 0.55, vz = -dy * ux;
      const n = nrm(dx, dy + 0.35, dz);
      B.quad([p[0] - ux * q - vx * q, p[1] - vy * q, p[2] - uz * q - vz * q], [p[0] + ux * q - vx * q, p[1] - vy * q, p[2] + uz * q - vz * q],
             [p[0] + ux * q + vx * q, p[1] + vy * q, p[2] + uz * q + vz * q], [p[0] - ux * q + vx * q, p[1] + vy * q, p[2] - uz * q + vz * q],
             n, cuv([0, 1, 1, 1, 1, 0, 0, 0], cell())); // flipped: the canvas top (lit rim) at the card top
    }
  }
  return B.build();
}
function broadleafCore(blobs, detail) {
  const parts = [];
  for (const { s, c } of BLOBS.slice(0, blobs)) {
    const g = new THREE.IcosahedronGeometry(s * 0.78, detail);
    g.scale(1, 0.62, 1);
    g.translate(c[0], c[1], c[2]);
    g.deleteAttribute("uv");
    const gp = g.index ? g.toNonIndexed() : g, pp = gp.attributes.position, nn = gp.attributes.normal;
    for (let k = 0; k < pp.count; k++) { const v = nrm(pp.getX(k) - c[0], (pp.getY(k) - c[1]) * 1.6 + 0.2, pp.getZ(k) - c[2]); nn.setXYZ(k, v[0], v[1], v[2]); }
    parts.push(gp);
  }
  return withT(mergeGeometries(parts));
}
function withT(g) {
  const p = g.attributes.position, t = new Float32Array(p.count);
  for (let k = 0; k < p.count; k++) t[k] = p.getY(k);
  g.setAttribute("aT", new THREE.BufferAttribute(t, 1));
  return g;
}
const trunkGeo = (() => {
  const g = new THREE.CylinderGeometry(0.42, 0.6, 1, 7, 1, true);
  g.translate(0, 0.5, 0);
  g.deleteAttribute("uv");
  return withT(g.index ? g.toNonIndexed() : g);
})();
// close up, every tree is one of several individuals (no two neighbours share a silhouette); far off, one shape each
const NV = PHONE ? 2 : 4;
const variants = (n, make) => Array.from({ length: n }, (_, v) => { seed = 101 + v * 977; return make(v); });
// conifer crowns measured in the photo run narrow (real redwoods and firs are cones 6-10 m across): a floor by height
const crownR = (h, r, kind) => (kind === 0 ? Math.max(r, 0.12 * h + 1.4) : r);
// median height / crown radius per conifer kind: cards are built in (radius, height, radius) units, so a vertical offset
// per unit of reach is divided by this to come out as a real angle after each tree's scale
const CON_ASP = (() => {
  const a = { con: [], tall: [] };
  for (let i = 0; i < TR.count; i++) { // TR.count: the PNG has padding records
    const o = i * 12;
    if (treeBytes[o + 7] !== 0) continue;
    const h = ((treeBytes[o + 4] << 8) | treeBytes[o + 5]) / 100;
    (h >= 24 ? a.tall : a.con).push(h / Math.max(0.5, crownR(h, treeBytes[o + 6] / 10, 0)));
  }
  const med = (v) => (v.length ? v.sort((p, q) => p - q)[v.length >> 1] : 6);
  return { con: med(a.con), tall: med(a.tall) };
})();
const TREE_GEO = {
  con: [null, [{ cards: coniferCards(5, 3, 0.15, 0.8, 1, 0, true, CON_ASP.con * 0.5), core: coniferCore(5) }],
        variants(NV, (v) => ({ cards: coniferCards(PHONE ? 9 : 12, PHONE ? 5 : 6, 0.15, 0.8, 1, 0.35 + v * 0.18, true, CON_ASP.con), core: coniferCore(7, 0.16, 0.82, 0.75) }))],
  // old-growth redwoods: a long bare trunk, crown from about a third of the way up, narrow, clumpy, some with broken tops
  tall: [null, [{ cards: coniferCards(5, 3, 0.34, 0.62, 1.0, 0, true, CON_ASP.tall * 0.5), core: coniferCore(5, 0.34, 0.64, 1.0) }],
         variants(NV, (v) => ({ cards: coniferCards(PHONE ? 9 : 12, PHONE ? 5 : 6, 0.34, v % 2 ? 0.56 : 0.62, 1.0, 0.5 + v * 0.15, v % 2 === 0, CON_ASP.tall), core: coniferCore(7, 0.34, 0.64, 0.75) }))],
  brd: [null, [{ cards: broadleafCards(2, 7), core: broadleafCore(2, 0) }],
        variants(NV, (v) => { BLOBS = makeBlobs(3 + (v % 2)); const nb = PHONE ? 3 : 3 + (v % 2); return { cards: broadleafCards(nb, PHONE ? 10 : 15), core: broadleafCore(nb, 1) }; })],
};
// broadleaf crowns keep their own proportions: where each one's foliage tops out and (5th percentile) starts
for (const lv of [TREE_GEO.brd[1], TREE_GEO.brd[2]]) for (const g of lv) {
  const p = g.cards.attributes.position, ys = [];
  for (let k = 0; k < p.count; k++) ys.push(p.getY(k));
  ys.sort((a, b) => a - b);
  g.top = ys[ys.length - 1]; g.bot = ys[Math.floor(ys.length * 0.05)];
}
// thin needles and leaves: light wraps round the crown and sprays seen against the sun glow (still x the shadowed sun colour)
const LAMBERT_TRANSLUCENT = THREE.ShaderChunk.lights_lambert_pars_fragment.replace(
  "float dotNL = saturate( dot( geometryNormal, directLight.direction ) );",
  "float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 ) + 0.45 * pow( saturate( dot( -geometryViewDir, directLight.direction ) ), 4.0 );");
console.assert(LAMBERT_TRANSLUCENT.includes("+ 0.35"), "foliage wrap patch did not apply");
const FOLIAGE_GAIN = 2.0;                       // the grey needle and leaf art averages ~0.5: back up to the crown colour
const SKY_TINT = "vec3(0.92, 0.98, 1.15)";      // shade on leaves is lit by blue sky
// o: { foliage, translucent, photo = 1, leak = 0.3, grade }. Every material sampling a foliageTex sheet comes through here.
function treeShader(mat, key, o = {}) {
  landShader(mat, key, 1, o.foliage ? 0 : (o.grade ?? 1), { leak: o.leak ?? 0.3, photo: o.photo ?? 1 });
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    base(sh);
    if (o.translucent) sh.fragmentShader = sh.fragmentShader.replace("#include <lights_lambert_pars_fragment>", LAMBERT_TRANSLUCENT);
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
#ifdef USE_MAP
  diffuseColor.rgb /= max(sampledDiffuseColor.a, 0.05); // foliage sheets are premultiplied
  ${o.foliage ? `diffuseColor.rgb *= ${FOLIAGE_GAIN.toFixed(2)};` : ""}
#endif`);
    if (o.foliage) sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
  reflectedLight.indirectDiffuse *= mix(vec3(1.0), ${SKY_TINT}, 1.0 - uBeyond);`);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aT;\nvarying float vT;\nuniform float uTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vT = aT;
        // wind: crowns sway, tops most, with slow gusts rolling across the stand
        #ifdef USE_INSTANCING
          vec2 ip = instanceMatrix[3].xz;
        #else
          vec2 ip = vec2(0.0);
        #endif
        float sway = sin(uTime * 1.1 + ip.x * 0.05 + ip.y * 0.03) * 0.6 + sin(uTime * 2.3 + ip.x * 0.11) * 0.25;
        float gust = 0.5 + 0.5 * sin(uTime * 0.21 + ip.x * 0.004 + ip.y * 0.003);
        transformed.xz += vec2(0.8, 0.45) * sway * aT * aT * (0.01 + 0.022 * gust);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vT;")
      .replace("#include <color_fragment>", `#include <color_fragment>
        // each tree a little different; inner and lower foliage sits in its own shade; older foliage a touch warmer
        diffuseColor.rgb *= mix(0.86, 1.1, vnoise(vWPos * 0.35)) * mix(0.6, 1.0, smoothstep(0.1, 0.95, vT));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.1, 0.97, 0.84), (1.0 - vT) * 0.3);`);
  };
  return mat;
}
// when a patch of forest changes detail, the old trees dissolve into the new ones pixel by pixel instead of popping.
// fade.value = (mode, p): mode 0 = arriving (draw where noise < p), mode 1 = leaving (draw where noise >= p)
function withFade(mat, fade, far = 0) { // far: also dissolve out with distance (crops only; 0 keeps trees byte-identical)
  const b = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  const lim = far ? `uFade.y * (1.0 - smoothstep(${(far * 0.64).toFixed(1)}, ${far.toFixed(1)}, distance(cameraPosition, vWPos)))` : "uFade.y";
  mat.onBeforeCompile = (sh) => {
    b(sh);
    sh.uniforms.uFade = fade;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec2 uFade;")
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
        {
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (uFade.x < 0.5 ? ign >= ${lim} : ign < uFade.y) discard;
        }`);
  };
  mat.customProgramCacheKey = () => key + "|fade" + (far ? far : "");
  return mat;
}
// thin foliage is lit the same from either side; otherwise a card seen from behind takes its light from below and goes black
function twoSided(mat) {
  const b = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh) => { b(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);"); };
  mat.customProgramCacheKey = () => key + "|2s";
  return mat;
}
const cardMat = (map, key) => twoSided(treeShader(lam({ map, side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true }), key, { foliage: true, translucent: true }));
function makeCoreMat() {
  const coreMat = treeShader(lam({ color: 0xb4b4b4 }), "foliageCore", { foliage: true });
  // the inner crown volume: break it into dark gaps and lit clumps so it never reads as a smooth cone
  const b = coreMat.onBeforeCompile;
  coreMat.onBeforeCompile = (sh) => { b(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
        float cc = vnoise(vWPos * 0.9) * 0.6 + vnoise(vWPos * 2.6) * 0.4;
        diffuseColor.rgb *= mix(0.42, 1.05, smoothstep(0.25, 0.75, cc));`); };
  coreMat.customProgramCacheKey = () => "foliageCoreClumps";
  return coreMat;
}
// bark: deep vertical fibres and furrows (redwood is reddish and stringy; oak darker and blockier, via the instance colour)
function barkShader(mat) {
  const b0 = mat.onBeforeCompile, key = mat.customProgramCacheKey();
  mat.onBeforeCompile = (sh) => { b0(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      {
        float fib = vnoise(vec3(vWPos.x * 4.5, vWPos.y * 0.22, vWPos.z * 4.5)) * 0.65 + vnoise(vec3(vWPos.x * 13.0, vWPos.y * 0.6, vWPos.z * 13.0)) * 0.35;
        float furrow = smoothstep(0.35, 0.62, fib);
        diffuseColor.rgb *= mix(0.45, 1.18, furrow) * mix(0.9, 1.05, vnoise(vWPos * 2.2));
      }`); };
  mat.customProgramCacheKey = () => key + "|bark";
  return mat;
}
// each patch of trees gets its own copies of the materials (same shader programs) so it can fade on its own
function forestMats() {
  const fade = { value: new THREE.Vector2(0, 1) };
  return {
    fade,
    con: withFade(cardMat(SPRAY_TEX, "spray"), fade), brd: withFade(cardMat(LEAF_TEX, "leaves"), fade),
    core: withFade(makeCoreMat(), fade), bark: withFade(barkShader(treeShader(lam({}), "bark", { photo: 0, leak: 0 })), fade),
  };
}
const TCORE = new THREE.Color(), IDQ = new THREE.Quaternion();
const TCOLOR = new THREE.Color(), TQ = new THREE.Quaternion(), TS = new THREE.Vector3(), TP = new THREE.Vector3(), TM = new THREE.Matrix4(), UPY = new THREE.Vector3(0, 1, 0);
const HSL = {};
// a crown's colour from the photo, lifted to make up for the darker foliage artwork. Crowns that sat in shadow in the
// photo are nearly black: give them a floor, in a redwood or oak green, so a tree beside the camera is never a black shape
function liftCrown(kind) {
  TCOLOR.getHSL(HSL); // linear values in r170
  const brd = kind === "brd";
  const dark = 1 - THREE.MathUtils.smoothstep(HSL.l, 0.06, 0.16);
  let dh = (brd ? 0.30 : 0.37) - HSL.h; dh -= Math.round(dh); // shortest way round the hue circle
  const h = HSL.h + dh * Math.max(dark, 0.6);
  const sat = THREE.MathUtils.clamp(HSL.s, 0.25, 0.45);
  const l = Math.max(Math.min(1, HSL.l * (brd ? 1.25 : 1.3)), brd ? 0.2 : 0.17);
  TCOLOR.setHSL(h, sat, l);
}
// bark seen in the forest's shade: weathered cinnamon-grey redwood/fir, grey oak. Phones draw no shadow map,
// so their bark takes a fixed share of the canopy's shade instead (0.45 of linear light)
const BARK_K = PHONE ? 0.45 : 1;
const REDWOOD_BARK = new THREE.Color(0x6a4c3e).multiplyScalar(BARK_K), OAK_BARK = new THREE.Color(0x5a554e).multiplyScalar(BARK_K);
function buildTrees(t, lvl) {
  const ti = t.r * TL.cols + t.c, a = TR.offsets[ti], b = TR.offsets[ti + 1];
  const recs = { con: [], tall: [], brd: [] };
  for (let i = a; i < b; i++) {
    const o = i * 12, B = treeBytes;
    const x = ((B[o] << 8) | B[o + 1]) * 0.05 + E.xmin, y = ((B[o + 2] << 8) | B[o + 3]) * 0.05 + E.ymin;
    const h = ((B[o + 4] << 8) | B[o + 5]) / 100, r = crownR(h, B[o + 6] / 10, B[o + 7]);
    (B[o + 7] === 0 ? (h >= 24 ? recs.tall : recs.con) : recs.brd).push([x, y, h, r, B[o + 8], B[o + 9], B[o + 10], i]);
  }
  const under = [];
  { // conifers whose tops sit inside a taller neighbour's crown are the same crown: keep the tallest
    const coni = recs.con.concat(recs.tall).sort((p, q) => q[2] - p[2] || p[7] - q[7]);
    const CELL = 8, grid = new Map(), drop = new Set(); // CELL >= the largest s (0.16 x 46 m)
    for (const rec of coni) {
      const x = rec[0], y = rec[1], s = Math.max(2.5, 0.16 * rec[2]);
      const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      let hit = false;
      for (let ix = gx - 1; ix <= gx + 1 && !hit; ix++) for (let iy = gy - 1; iy <= gy + 1 && !hit; iy++) {
        const cell = grid.get(ix * 4096 + iy);
        if (cell) for (const q of cell) if ((q[0] - x) ** 2 + (q[1] - y) ** 2 < s * s) { hit = true; break; }
      }
      if (hit) { drop.add(rec); under.push(rec); continue; }
      const key = gx * 4096 + gy;
      (grid.get(key) || grid.set(key, []).get(key)).push(rec);
    }
    recs.con = recs.con.filter((q) => !drop.has(q));
    recs.tall = recs.tall.filter((q) => !drop.has(q));
  }
  const group = new THREE.Group();
  const FOL = forestMats();
  group.userData.fade = FOL.fade;
  const trunks = [], orchard = [];
  for (const kind of ["con", "tall", "brd"]) {
    const list = recs[kind];
    if (!list.length) continue;
    const geos = TREE_GEO[kind][lvl];
    const byV = geos.map(() => []);
    for (const rec of list) byV[(rec[7] * 2246822519 >>> 7) % geos.length].push(rec);
    byV.forEach((sub, v) => { if (!sub.length) return;
    const geo = geos[v];
    const cards = new THREE.InstancedMesh(geo.cards, FOL[kind === "tall" ? "con" : kind], sub.length);
    const core = new THREE.InstancedMesh(geo.core, FOL.core, sub.length);
    sub.forEach(([x, y, h, r, cr, cg, cb, i], k) => {
      const spin = ((i * 2654435761) % 1000) / 1000 * Math.PI * 2;
      // a slight lean, as trees on a slope or in the wind have
      const la = ((i * 2246822519) % 1000) / 1000 * Math.PI * 2, lk = (((i * 3266489917) % 1000) / 1000) * 0.045;
      TQ.setFromEuler(new THREE.Euler(Math.cos(la) * lk, spin, Math.sin(la) * lk, "YXZ"));
      const g0 = groundAt(x, y);
      const jw = 0.88 + (((i * 40503) % 1000) / 1000) * 0.24;
      // broadleaf: the crown keeps its own proportions, top at the measured height, base between 0.2h and 0.4h
      let sx = r * jw, sy = h, yo = 0, D = 0;
      if (kind === "brd") { const span = geo.top - geo.bot; sy = THREE.MathUtils.clamp(2.4 * r * jw, 0.6 * h / span, 0.8 * h / span); D = span * sy; yo = h - sy * geo.top; }
      TP.set(x, g0 - 0.4 + yo, -y); TS.set(sx, sy, sx);
      TM.compose(TP, TQ, TS);
      cards.setMatrixAt(k, TM);
      core.setMatrixAt(k, TM);
      // the crown's own colour from the photo, lifted to make up for the darker needle artwork
      TCOLOR.setRGB(cr / 255, cg / 255, cb / 255, THREE.SRGBColorSpace);
      TCOLOR.getHSL(HSL);
      liftCrown(kind);
      cards.setColorAt(k, TCOLOR);
      core.setColorAt(k, lvl === 2 && kind !== "brd" ? TCORE.copy(TCOLOR).multiplyScalar(0.55) : TCOLOR); // flatter tiers show the core
      // small trees inside the gardens are the orchards: apples, and persimmons like the one in my 10/21 photos
      if (lvl === 2 && kind === "brd" && h < 8 && inGarden(x, y)) orchard.push([x, y, g0, h, r * jw, i, D]);
      trunks.push([x, y, g0, h, kind === "tall" ? Math.max(0.35, h * 0.032) : kind === "con" ? Math.max(0.18, h * 0.024) : Math.max(0.2, 0.1 * r * jw), kind, TQ.clone(), // leans with its crown
        kind === "tall" ? h * 0.62 : kind === "con" ? h * 0.42 : h - 0.65 * D + 0.1]); // oaks: up into the dome
    });
    for (const m of [cards, core]) {
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
      // mid-distance trees (level 1) still cast shadows but don't take them: at that range it looks the same
      // and it saves ~15% of the frame over the redwoods
      m.castShadow = !PHONE; m.receiveShadow = !PHONE && lvl === 2;
      m.computeBoundingSphere();
      group.add(m);
    }
    });
  }
  if (orchard.length) {
    const fr = [];
    for (const [x, y, g0, h, r, i, D] of orchard) {
      const persimmon = hash01(i * 0.37, 1.3) < 0.3, nf = PHONE ? 10 : persimmon ? 34 : 22;
      for (let k = 0; k < nf; k++) {
        const a = hash01(i + k * 1.7, k) * Math.PI * 2, u = hash01(k * 3.1, i) * 2 - 1, rr = r * (0.62 + 0.3 * hash01(i, k * 2.3));
        const cy = g0 - 0.4 + h - D * (0.5 - u * 0.3), w = Math.sqrt(1 - u * u * 0.6);
        fr.push([x + Math.cos(a) * rr * w, cy, y + Math.sin(a) * rr * w, persimmon ? 0.038 : 0.036,
          persimmon ? [0.86, 0.38, 0.06] : hash01(i, 9) < 0.6 ? [0.6, 0.1, 0.07] : [0.72, 0.66, 0.22]]);
      }
    }
    const fm = new THREE.InstancedMesh(fruitGeo, withFade(landShader(lam({}), "orchardFruit", 1), FOL.fade), fr.length);
    const fc = new THREE.Color();
    fr.forEach(([x, yy, y, rad, c], k) => { TM.compose(TP.set(x, yy, -y), TQ.identity(), TS.set(rad, rad, rad)); fm.setMatrixAt(k, TM); fm.setColorAt(k, fc.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace)); });
    fm.castShadow = !PHONE;
    fm.computeBoundingSphere();
    group.add(fm);
  }
  if (lvl === 2) for (const [x, y, h] of under) trunks.push([x, y, groundAt(x, y), h, h >= 24 ? Math.max(0.35, h * 0.032) : Math.max(0.18, h * 0.024), h >= 24 ? "tall" : "con", IDQ, h >= 24 ? h * 0.62 : h * 0.42]);
  if (lvl === 2 && trunks.length) {
    const tm = new THREE.InstancedMesh(trunkGeo, FOL.bark, trunks.length);
    trunks.forEach(([x, y, g0, h, rt, kind, q, len], k) => {
      TM.compose(TP.set(x, g0 - 0.5, -y), q, TS.set(rt, len, rt));
      tm.setMatrixAt(k, TM);
      tm.setColorAt(k, kind === "brd" ? OAK_BARK : REDWOOD_BARK);
    });
    tm.instanceMatrix.needsUpdate = true;
    tm.instanceColor.needsUpdate = true;
    tm.castShadow = !PHONE;
    tm.receiveShadow = !PHONE; // trunks stand in the canopy's shade
    tm.computeBoundingSphere();
    group.add(tm);
  }
  return group;
}
// ---------------------------------------------------------------- far forest: the surrounding hills, as light crossed-card trees in 1 km chunks
function silhouette(kind) {
  const W = kind === "con" ? 256 : 512, H = kind === "con" ? 1024 : 512;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.lineCap = "round";
  const grey = (v) => `rgb(${v},${v},${v})`;
  if (kind === "con") {
    g.fillStyle = grey(70); g.fillRect(W / 2 - 6, H * 0.72, 12, H * 0.28);
    for (let y = H * 0.76; y > 8; y -= 9) {
      const f = 1 - y / H, half = (W / 2 - 6) * Math.pow(Math.min(1, (1 - f) / 0.78), 1.05) * (0.85 + arnd() * 0.3);
      for (let k = 0; k < 9; k++) {
        const side = arnd() < 0.5 ? -1 : 1, len = half * (0.5 + arnd() * 0.5);
        g.strokeStyle = grey(120 + Math.floor(arnd() * 130)); g.lineWidth = 3 + arnd() * 3;
        g.beginPath(); g.moveTo(W / 2, y); g.lineTo(W / 2 + side * len, y + len * 0.35 + arnd() * 6); g.stroke();
      }
    }
  } else {
    g.fillStyle = grey(70); g.fillRect(W / 2 - 9, H * 0.55, 18, H * 0.45);
    for (let i = 0; i < 900; i++) {
      const a = arnd() * Math.PI * 2, r = Math.sqrt(arnd()) * W * 0.44;
      const x = W / 2 + Math.cos(a) * r, y = H * 0.42 + Math.sin(a) * r * 0.78;
      const v = 110 + Math.floor(arnd() * 140);
      g.fillStyle = grey(v);
      g.beginPath(); g.ellipse(x, y, 9 + arnd() * 7, 5 + arnd() * 4, arnd() * Math.PI, 0, Math.PI * 2); g.fill();
    }
  }
  return foliageTex(c);
}
function crossedCards(n) {
  const B = cardBuilder();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI, cx = Math.cos(a), cz = Math.sin(a);
    const nl = nrm(cx * 0.5, 0.75, cz * 0.5), nr = nrm(-cx * 0.5, 0.75, -cz * 0.5);
    B.quad([-cx, 0, -cz], [cx, 0, cz], [cx, 1, cz], [-cx, 1, -cz], nrm(0, 1, 0), [0, 0, 1, 0, 1, 1, 0, 1]);
  }
  const g = B.build(), nn = g.attributes.normal, pp = g.attributes.position;
  for (let k = 0; k < pp.count; k++) { const v = nrm(pp.getX(k) * 0.55, 0.8, pp.getZ(k) * 0.55); nn.setXYZ(k, v[0], v[1], v[2]); }
  return g;
}
const FARPIX = { n: PHONE ? 512 : 1024, pix: null }; // the ring photo, small, for the hill trees' colour (see farPhoto)
const FAR = {
  geo: { con: crossedCards(2), brd: crossedCards(3) },
  mat: {
    con: twoSided(treeShader(lam({ map: silhouette("con"), side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true }), "farCon", { foliage: true, translucent: true })),
    brd: twoSided(treeShader(lam({ map: silhouette("brd"), side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true }), "farBrd", { foliage: true, translucent: true })),
  },
  chunks: [], size: 1000, radius: PHONE ? 2600 : 5200,
};
const ctxCanopyAt = sampler(Float32Array.from(ctxH.blue, (v) => v / 4), C.cols, C.rows, C.xmin, C.xmax, C.ymin, C.ymax);
// urban Santa Cruz: every tree crown found in the 1 m canopy height model, with its height, crown and photo colour
// (tools/city_trees.py). Inside that area these replace the 16 m canopy guesses.
const CT = { idx: null, buf: null };
try {
  const [j, b] = await Promise.all([
    takeJSON(DV("data/city_trees.json")),
    take(DV("data/city_trees.bin")).then((f) => f.arrayBuffer()),
  ]);
  if (j && b) { CT.idx = j; CT.buf = new Uint8Array(b); }
} catch { /* no city trees: the canopy guesses stay */ }
const inFine = (x, y) => !!(CT.buf && FINE && x > FINE.xmin && x < FINE.xmax && y > FINE.ymin && y < FINE.ymax);
for (let y0 = C.ymin; y0 < C.ymax; y0 += FAR.size) {
  for (let x0 = C.xmin; x0 < C.xmax; x0 += FAR.size) {
    const inside = x0 >= E.xmin && x0 + FAR.size <= E.xmax && y0 >= E.ymin && y0 + FAR.size <= E.ymax;
    if (inside) continue;
    const cx = x0 + FAR.size / 2, cy = y0 + FAR.size / 2;
    const key = (x0 - C.xmin) / FAR.size + "_" + (C.ymax - y0 - FAR.size) / FAR.size;
    FAR.chunks.push({ x0, y0, center: new THREE.Vector3(cx, ctxAt(cx, cy) + 15, -cy), group: null, built: false,
      ct: (CT.idx && CT.idx.blocks[key]) || null, near: null, nearOn: false, nf: null });
  }
}
const hash01 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
// the far forest takes its colour from the campus trees themselves (their crowns, measured in the photo, with the same lift),
// so there is no seam where the 3D campus forest meets the hills around it
let NEAR_TONE = null;
// the photo's colour under a guessed hill tree: the brightest green-leaning pixel nearby (skips dry grass, soil, roads,
// roofs and the sea, which is black in the ring photo); null if there's none
function farPhoto(x, y) {
  const P = FARPIX.pix, N = FARPIX.n, n = QT.n1;
  if (!P) return null;
  const sz = (C.xmax - C.xmin) / n, c = Math.floor((x - C.xmin) / sz), r = Math.floor((C.ymax - y) / sz);
  const d = c >= 0 && c < n && r >= 0 && r < n ? P[r * n + c] : null;
  if (!d) return null;
  const i = Math.floor(((x - C.xmin - c * sz) / sz) * N), j = Math.floor(((y - (C.ymax - (r + 1) * sz)) / sz) * N);
  let best = -1, o0 = 0;
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const o = (Math.min(N - 1, Math.max(0, j + dj)) * N + Math.min(N - 1, Math.max(0, i + di))) * 4, R = d[o], G = d[o + 1], B = d[o + 2], L = 0.2126 * R + 0.7152 * G + 0.0722 * B;
    if (G < R * 0.96 || Math.max(R, G, B) >= 150 || L < 8) continue;
    if (L > best) { best = L; o0 = o; }
  }
  return best < 0 ? null : d.subarray(o0, o0 + 3);
}
function nearTone() {
  if (NEAR_TONE) return NEAR_TONE;
  const acc = { con: [0, 0, 0, 0], brd: [0, 0, 0, 0] }, n = treeBytes.length / 12, stride = Math.max(1, Math.floor(n / 60000));
  for (let i = 0; i < n; i += stride) {
    const o = i * 12, kind = treeBytes[o + 7] === 0 ? "con" : "brd";
    TCOLOR.setRGB(treeBytes[o + 8] / 255, treeBytes[o + 9] / 255, treeBytes[o + 10] / 255, THREE.SRGBColorSpace);
    TCOLOR.getHSL(HSL);
    liftCrown(kind);
    const a = acc[kind]; a[0] += TCOLOR.r; a[1] += TCOLOR.g; a[2] += TCOLOR.b; a[3]++;
  }
  NEAR_TONE = {};
  for (const k of ["con", "brd"]) { const a = acc[k], m = Math.max(1, a[3]); NEAR_TONE[k] = new THREE.Color(a[0] / m, a[1] / m, a[2] / m); }
  return NEAR_TONE;
}
const FAR_DIM = 0.33; // simple cards catch more sun than a full crown with a shaded core (no core, wrap light, no premultiply loss): matched to the campus forest at its edge
function buildFarChunk(ch) {
  dbg("far");
  const lists = { con: [], brd: [] }, step = 16;
  for (let y = ch.y0 + step / 2; y < ch.y0 + FAR.size; y += step) {
    for (let x = ch.x0 + step / 2; x < ch.x0 + FAR.size; x += step) {
      const c = ctxCanopyAt(x, y);
      if (c < 5) continue;
      const n = c > 14 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const jx = x + (hash01(x + k, y) - 0.5) * step, jy = y + (hash01(y, x + k * 3) - 0.5) * step;
        if (jx > E.xmin && jx < E.xmax && jy > E.ymin && jy < E.ymax) continue;
        if (inFine(jx, jy)) continue; // the real trees are placed below
        const raw = ctxAt(jx, jy);
        if (raw < 1.2) continue;
        const g0 = raw - RING_DROP; // stand on the ring's drawn ground
        const r0 = hash01(jx * 0.7, jy * 1.3), h = c * (1.15 + 0.3 * r0);
        const con = h > 22 ? r0 < 0.85 : r0 < 0.35;
        (con ? lists.con : lists.brd).push([jx, jy, g0, h, r0]);
      }
    }
  }
  // the real trees of this kilometre, if it is in town
  const key = (ch.x0 - C.xmin) / FAR.size + "_" + (C.ymax - ch.y0 - FAR.size) / FAR.size;
  const rg = CT.idx && CT.idx.blocks[key];
  if (rg) for (let i = rg[0]; i < rg[1]; i++) {
    const o = i * 12, B = CT.buf;
    const x = CT.idx.x0 + (B[o] | (B[o + 1] << 8)) / 4, y = CT.idx.y0 + (B[o + 2] | (B[o + 3] << 8)) / 4;
    if (inMain(x, y)) continue; // the campus model has its own trees here
    const h = (B[o + 4] | (B[o + 5] << 8)) / 100, r = B[o + 6] / 10;
    (B[o + 7] === 0 ? lists.con : lists.brd).push([x, y, groundY(x, y) + 0.5, h, hash01(x * 0.37, y * 0.71), r, B[o + 8], B[o + 9], B[o + 10]]);
  }
  const group = new THREE.Group();
  for (const kind of ["con", "brd"]) {
    const L = lists[kind];
    if (!L.length) continue;
    const im = new THREE.InstancedMesh(FAR.geo[kind], FAR.mat[kind], L.length);
    L.forEach(([x, y, g0, h, r0, cr, pr, pg, pb], k) => {
      TQ.setFromAxisAngle(UPY, r0 * Math.PI * 2);
      // a real crown keeps its measured width; a guessed one takes a typical shape for its height
      const w = cr ? cr * 1.05 : kind === "con" ? h * 0.2 : h * 0.42;
      TM.compose(TP.set(x, g0 - 0.5, -y), TQ, TS.set(w, h, w));
      im.setMatrixAt(k, TM);
      if (cr) {
        TCOLOR.setRGB(pr / 255, pg / 255, pb / 255, THREE.SRGBColorSpace);
        liftCrown(kind);
        TCOLOR.multiplyScalar(FAR_DIM * (0.9 + 0.2 * r0));
      } else {
        const px = farPhoto(x, y); // a guessed hill tree takes the photo's colour where it stands
        if (px) { TCOLOR.setRGB(px[0] / 255, px[1] / 255, px[2] / 255, THREE.SRGBColorSpace); liftCrown(kind); TCOLOR.multiplyScalar(FAR_DIM * (0.9 + 0.2 * r0)); }
        else TCOLOR.copy(nearTone()[kind]).multiplyScalar(FAR_DIM * (0.82 + 0.36 * r0));
      }
      im.setColorAt(k, TCOLOR);
    });
    im.instanceMatrix.needsUpdate = true;
    im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    group.add(im);
  }
  scene.add(group);
  ch.group = group;
  ch.built = true;
}
function updateFar() {
  
  const near = [];
  for (const ch of FAR.chunks) {
    const d = camera.position.distanceTo(ch.center);
    sph.set(ch.center, FAR.size * 0.75);
    const want = d < FAR.radius && frustum.intersectsSphere(sph);
    if (want && !ch.built) near.push([d, ch]);
    if (ch.ct && ch.built && !PHONE) { // town crowns within 1.6 km (at most one built per update)
      const close = d < (ch.nearOn ? CITY_NEAR.off : CITY_NEAR.on) && (want || ch.nearOn);
      if (close !== ch.nearOn) {
        if (!close || ch.near) setCityNear(ch, close);
        else queueJob(`n${ch.x0}_${ch.y0}`, 1.5e6 - d, () => { if (!ch.near) ch.near = buildCityNear(ch); }); // switches on the next tick
      }
      else if (ch.near && !ch.nearOn && !ch.nf && d > FAR.radius) disposeCityNear(ch);
    }
    // three.js culls each mesh per frame; want only orders builds. Cards hide once the crowns have fully dissolved in
    if (ch.group) ch.group.visible = d < FAR.radius && !(ch.nearOn && !ch.nf);
  }
  near.sort((a, b) => a[0] - b[0]);
  for (const [d, ch] of near) queueJob(`f${ch.x0}_${ch.y0}`, 1e6 - d, () => { if (!ch.built && camera.position.distanceTo(ch.center) < FAR.radius) buildFarChunk(ch); });
}

// background builders: a few ms of work per frame, so no single frame pays for several builds at once
const JOBS = new Map(); // key -> { prio, run }
function queueJob(key, prio, run) { const j = JOBS.get(key); if (j) j.prio = prio; else JOBS.set(key, { prio, run }); }
function runJobs(ms) {
  if (!JOBS.size) return;
  const list = [...JOBS].sort((a, b) => b[1].prio - a[1].prio), t0 = performance.now();
  for (const [key, j] of list) { JOBS.delete(key); j.run(); if (performance.now() - t0 >= ms) break; } // always runs at least one
}
const FADING = new Set(), FADE_S = 0.9;
function setTreeLevel(t, lvl) {
  t.wantTree = lvl;
  if (t.treeLvl === lvl) return;
  if (lvl && !t.trees[lvl]) {
    // build in the background; the tile keeps its current trees until the new level exists, then switches with the dissolve
    queueJob(`t${t.r}_${t.c}_${lvl}`, 2e6 + t.px, () => {
      if (t.trees[lvl] || t.wantTree !== lvl) return; // already built, or no longer wanted
      dbg("trees" + lvl);
      const g = buildTrees(t, lvl); g.visible = false; scene.add(g); t.trees[lvl] = g;
    });
    return;
  }
  const now = performance.now() / 1000;
  // finish any dissolve already running on this tile before starting the next one
  if (t.fade) endFade(t);
  const from = t.treeLvl;
  if (lvl) {
    t.trees[lvl].visible = true;
  }
  t.mesh.geometry = t.groundGeo;
  t.treeLvl = lvl;
  if (REDUCED || !t.px) {
    if (from) t.trees[from].visible = false;
    if (lvl) t.trees[lvl].userData.fade.value.set(0, 1);
    t.mat.userData.uGround.value = lvl ? 1 : 0;
    return;
  }
  t.fade = { from, to: lvl, t0: now, g0: t.mat.userData.uGround.value };
  if (lvl) t.trees[lvl].userData.fade.value.set(0, 0);
  if (from) t.trees[from].userData.fade.value.set(1, 0);
  FADING.add(t);
}
function endFade(t) {
  const f = t.fade;
  if (f.from && f.from !== t.treeLvl) { t.trees[f.from].visible = false; t.trees[f.from].userData.fade.value.set(0, 1); }
  if (f.to) t.trees[f.to].userData.fade.value.set(0, 1);
  t.mat.userData.uGround.value = t.treeLvl ? 1 : 0;
  t.fade = null;
  FADING.delete(t);
}
function stepFades() {
  const now = performance.now() / 1000;
  for (const t of FADING) {
    const f = t.fade, p = THREE.MathUtils.smoothstep(now - f.t0, 0, FADE_S);
    if (f.to) t.trees[f.to].userData.fade.value.set(0, p);
    if (f.from) t.trees[f.from].userData.fade.value.set(1, p);
    t.mat.userData.uGround.value = THREE.MathUtils.lerp(f.g0, f.to ? 1 : 0, p);
    if (p >= 1) endFade(t);
  }
}
// town trees near the camera: the campus's level-1 crowns (same shapes, same colour lift), from the same city_trees
// records as the far cards; they dissolve in over the cards within 1.6 km and out past 1.9 km
const CITY_NEAR = { on: 1600, off: 1900, fading: new Set() };
function buildCityNear(ch) {
  dbg("cityNear");
  const FOL = forestMats(), group = new THREE.Group(), B = CT.buf, recs = { con: [], tall: [], brd: [] };
  group.userData.fade = FOL.fade; group.userData.mats = FOL;
  for (let i = ch.ct[0]; i < ch.ct[1]; i++) {
    const o = i * 12, x = CT.idx.x0 + (B[o] | (B[o + 1] << 8)) / 4, y = CT.idx.y0 + (B[o + 2] | (B[o + 3] << 8)) / 4;
    if (inMain(x, y)) continue;
    const h = (B[o + 4] | (B[o + 5] << 8)) / 100, r = crownR(h, B[o + 6] / 10, B[o + 7]);
    (B[o + 7] === 0 ? (h >= 24 ? recs.tall : recs.con) : recs.brd).push([x, y, h, r, B[o + 8], B[o + 9], B[o + 10], i]);
  }
  for (const kind of ["con", "tall", "brd"]) {
    const L = recs[kind]; if (!L.length) continue;
    const geo = TREE_GEO[kind][1][0];
    const cards = new THREE.InstancedMesh(geo.cards, FOL[kind === "tall" ? "con" : kind], L.length);
    const core = new THREE.InstancedMesh(geo.core, FOL.core, L.length);
    L.forEach(([x, y, h, r, cr, cg, cb, i], k) => {
      const jw = 0.88 + (((i * 40503) % 1000) / 1000) * 0.24;
      let sy = h, yo = 0;
      if (kind === "brd") { const span = geo.top - geo.bot; sy = THREE.MathUtils.clamp(2.4 * r * jw, 0.6 * h / span, 0.8 * h / span); yo = h - sy * geo.top; }
      TQ.setFromAxisAngle(UPY, (((i * 2654435761) % 1000) / 1000) * Math.PI * 2);
      TM.compose(TP.set(x, groundY(x, y) - 0.4 + yo, -y), TQ, TS.set(r * jw, sy, r * jw));
      cards.setMatrixAt(k, TM); core.setMatrixAt(k, TM);
      TCOLOR.setRGB(cr / 255, cg / 255, cb / 255, THREE.SRGBColorSpace); liftCrown(kind);
      cards.setColorAt(k, TCOLOR); core.setColorAt(k, TCOLOR);
    });
    // no shadows: the photo under them already holds their real shadows
    for (const m of [cards, core]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; m.castShadow = false; m.receiveShadow = false; m.computeBoundingSphere(); group.add(m); }
  }
  group.visible = false; scene.add(group); return group;
}
function setCityNear(ch, on) {
  if (on && !ch.near) ch.near = buildCityNear(ch);
  ch.nearOn = on;
  const f = ch.near.userData.fade.value;
  if (REDUCED) { f.set(0, 1); ch.near.visible = on; ch.nf = null; CITY_NEAR.fading.delete(ch); return; }
  ch.near.visible = true; f.set(on ? 0 : 1, 0); // 0 = arriving, 1 = leaving (see withFade)
  ch.nf = { on, t0: performance.now() / 1000 }; CITY_NEAR.fading.add(ch);
}
function stepCityFades() {
  const now = performance.now() / 1000;
  for (const ch of CITY_NEAR.fading) {
    const p = THREE.MathUtils.smoothstep(now - ch.nf.t0, 0, FADE_S);
    ch.near.userData.fade.value.y = p;
    if (p < 1) continue;
    if (!ch.nf.on) { ch.near.visible = false; ch.near.userData.fade.value.set(0, 1); }
    ch.nf = null; CITY_NEAR.fading.delete(ch);
  }
}
function disposeCityNear(ch) {
  scene.remove(ch.near);
  for (const m of ch.near.children) m.dispose(); // instance buffers only: TREE_GEO is shared
  for (const k of ["con", "brd", "core", "bark"]) ch.near.userData.mats[k].dispose();
  ch.near = null;
}
const TREES = { full: PHONE ? 4 : 9, simple: PHONE ? 14 : 46 };

// sharper imagery streams in as the camera gets close; far tiles fall back to lighter versions
const LOD = { hi: PHONE ? 5 : 18, md: PHONE ? 22 : 56, busy: 0, max: 4, queue: [] };
function tileURL(t, lvl) { return DV("data/" + (lvl === 2 ? TL.hi : TL.md).replace("{r}", t.r).replace("{c}", t.c)); }
function requestTile(t, lvl) {
  if (t.retryAt && t.retryAt[lvl] > performance.now()) return;
  if (t.tex[lvl] || t.loading[lvl]) return;
  t.loading[lvl] = true;
  LOD.queue.push({ t, lvl });
}
// Tiles arrive decoded off the main thread, but sending one to the GPU while the GPU is busy stalls the
// frame (70-200 ms in a flight). So decoded tiles wait here and go up one per frame, never mid-flight.
const UPLOADS = [];
const lodPri = (t) => t.px || (t.rank || 0) * 1e-3; // on-screen first, then nearest off-screen
function stepUploads(flying, frameMs) {
  if (!UPLOADS.length || flying || frameMs > 24) return;
  let bi = 0;
  for (let i = 1; i < UPLOADS.length; i++) if (lodPri(UPLOADS[i].t) > lodPri(UPLOADS[bi].t)) bi = i;
  const { t, lvl, tx } = UPLOADS.splice(bi, 1)[0];
  t.loading[lvl] = false;
  if (t.target < lvl) { tx.image?.close?.(); tx.dispose(); pump(); return; }
  renderer.initTexture(tx); tx.image?.close?.(); // on the GPU now; drop the decoded CPU copy
  t.tex[lvl] = tx;
  applyTile(t);
  pump();
  return true;
}
function pump() {
  LOD.queue.sort((a, b) => lodPri(b.t) * (b.lvl === 1 ? 1.3 : 1) - lodPri(a.t) * (a.lvl === 1 ? 1.3 : 1));
  while (LOD.busy < LOD.max && UPLOADS.length < 8 && LOD.queue.length) {
    const { t, lvl } = LOD.queue.shift();
    if (t.target < lvl) { t.loading[lvl] = false; continue; }
    LOD.busy++;
    bmLoader.load(tileURL(t, lvl), (bmp) => {
      LOD.busy--;
      if (t.target < lvl) { t.loading[lvl] = false; bmp.close?.(); pump(); return; }
      const tx = new THREE.Texture(bmp);
      tx.flipY = false;
      tx.colorSpace = THREE.SRGBColorSpace;
      tx.anisotropy = MAX_ANISO;
      tx.needsUpdate = true;
      UPLOADS.push({ t, lvl, tx }); // t.loading stays set until it's on the GPU, so it isn't fetched twice
      pump();
    }, undefined, () => {
      LOD.busy--; t.loading[lvl] = false;
      t.tries ||= {}; t.retryAt ||= {};
      t.tries[lvl] = (t.tries[lvl] || 0) + 1;
      t.retryAt[lvl] = performance.now() + 1000 * 2 ** Math.min(5, t.tries[lvl]); // back off instead of refetching every 6 frames
      pump();
    });
  }
}
function applyTile(t) {
  const lvl = t.tex[2] && t.target >= 2 ? 2 : t.tex[1] && t.target >= 1 ? 1 : t.tex[2] && t.target >= 1 ? 2 : 0;
  const map = lvl ? t.tex[lvl] : t.baseMap;
  if (t.mat.map !== map) t.mat.map = map;
  for (const l of [1, 2]) {
    if (t.tex[l] && l > t.target && l !== lvl) {
      t.tex[l].image?.close?.();
      t.tex[l].dispose();
      delete t.tex[l];
    }
  }
}
const frustum = new THREE.Frustum(), pmat = new THREE.Matrix4(), sph = new THREE.Sphere();
let VIEW_H = 1; // stage height in CSS px, set by resize()
// device pixels per metre at 1 m: follows calibrate()'s setPixelRatio on its own
const lodK = () => (VIEW_H * renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
function updateFrustum() {
  camera.updateMatrixWorld();
  pmat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(pmat);
}
function updateLOD() {
  updateFrustum();
  const k = lodK();
  for (const t of tiles) {
    sph.set(t.center, t.radius);
    const vis = frustum.intersectsSphere(sph);
    const d = Math.max(20, camera.position.distanceTo(t.center) - t.radius * 0.6);
    const pxD = (TW * k) / d;
    t.px = vis ? pxD : 0;            // trees, fades and upload priority use it
    t.rank = vis ? pxD : pxD * 0.5;  // off-screen tiles keep a photo by distance, at half weight
    // mesh detail: once a grid cell is under ~1.5 px (3 px), draw from every 4th (2nd) vertex; borders stay whole
    const cell = pxD / SEG, st = t.gStep;
    const gs = cell < (st === 4 ? 1.7 : 1.5) ? 4 : cell < (st >= 2 ? 3.4 : 3) ? 2 : 1;
    if (gs !== st) { t.gStep = gs; t.mesh.geometry.setIndex(gs === 1 ? t.idx1 : tileIndex(t.mesh.geometry, gs)); }
  }
  // on-screen tiles claim the budget first; nearby off-screen tiles keep photos only with what is left
  const order = [...tiles].sort((a, b) => (b.px > 0) - (a.px > 0) || b.rank - a.rank);
  let hi = 0, md = 0;
  for (const t of order) {
    let want = t.rank > (t.target === 2 ? 900 : 1100) ? 2 : t.rank > (t.target >= 1 ? 210 : 260) ? 1 : 0;
    if (want === 2 && hi >= LOD.hi) want = 1;
    if (want >= 1 && md >= LOD.md) want = 0;
    if (want === 2) hi++;
    if (want >= 1) md++;
    t.target = want;
    if (want >= 1) requestTile(t, 1);
    if (want === 2) requestTile(t, 2);
    applyTile(t);
  }
  pump();
  qtStream();
  updateCityRoofs(k);
  updateFar();
  // 3D trees for the nearest tiles; farther tiles keep the canopy surface.
  // Tree detail follows how big a tile looks in CSS pixels, not device pixels: on a Retina screen the
  // device-pixel test put full-detail redwoods 650 m out, where a tree is 80 px tall and the simple version
  // looks the same. That alone held the Pop-Up and Chadwick stops near 35 fps.
  const cssK = 1 / renderer.getPixelRatio();
  let full = 0, simple = 0;
  // tiles that already have trees keep their place in the queue unless another tile is clearly closer
  const torder = [...tiles].sort((a, b) => b.px * (1 + 0.35 * (b.treeLvl || 0)) - a.px * (1 + 0.35 * (a.treeLvl || 0)));
  for (const t of torder) {
    // a margin around each threshold so a tile near the line doesn't flip back and forth as the camera drifts
    const cur = t.treeLvl || 0, up = (th) => t.px * cssK > th * (cur >= 1 && th === 140 ? 0.7 : cur === 2 && th === 800 ? 0.7 : 1);
    let lvl = up(800) ? 2 : up(140) ? 1 : 0;
    if (lvl === 2 && full >= TREES.full) lvl = 1;
    if (lvl === 1 && simple >= TREES.simple) lvl = 0;
    if (lvl === 2) full++;
    if (lvl >= 1) simple++;
    if (!t.px && t.treeLvl) lvl = t.treeLvl; // keep what's built just off screen; avoids pop when turning
    setTreeLevel(t, lvl);
  }
}

// ---------------------------------------------------------------- the crops: every plant found in the Farm and Chadwick beds
// Each green plant in the 3-inch photo becomes a 3D plant of its row's crop (see tools/crops.py). They grow in as you come
// down close to the beds. Crop types follow what my photos show growing there: carrots, kale, dry-farmed tomatoes, plus
// salad greens, squash and cover crop. Which row holds which crop is read from colour and form, not from a planting map.
setLoading("Planting the beds");
const CROP = { ready: false, group: null, fade: { value: new THREE.Vector2(0, 0) }, p: 0, spot: null };
const cropBytes = S.crops ? await (async () => {
  const CR = S.crops;
  const blob = await take(DV("data/" + CR.file));
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const [c, g] = makeCanvas(CR.width, CR.rows);
  g.drawImage(bmp, 0, 0);
  const d = g.getImageData(0, 0, CR.width, CR.rows).data;
  const out = new Uint8Array(CR.width * CR.rows * 3);
  for (let i = 0, j = 0; i < d.length; i += 4) { out[j++] = d[i]; out[j++] = d[i + 1]; out[j++] = d[i + 2]; }
  bmp.close?.();
  return out;
})().catch(() => null) : null;

// leaf artwork (grey, tinted per plant): one sheet per crop, leaf base at the bottom centre
function cropLeafTex(kind) {
  const W = 256, H = 512, [c, g] = makeCanvas(W, H);
  const grey = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;
  const leaf = (wf, x0, y0, len, ang, wmax, ruffle = 0, shade = 205) => {
    g.save(); g.translate(x0, y0); g.rotate(ang);
    g.beginPath(); g.moveTo(0, 0);
    for (let i = 0; i <= 48; i++) { const t = i / 48; g.lineTo(wf(t) * wmax * (1 + ruffle * Math.sin(t * 60)), -t * len); }
    for (let i = 48; i >= 0; i--) { const t = i / 48; g.lineTo(-wf(t) * wmax * (1 + ruffle * Math.sin(t * 60 + 1.3)), -t * len); }
    g.closePath(); g.fillStyle = grey(shade); g.fill();
    g.strokeStyle = grey(shade + 35); g.lineWidth = Math.max(1.5, wmax * 0.06);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len * 0.96); g.stroke();
    g.lineWidth = Math.max(1, wmax * 0.025); g.strokeStyle = grey(shade - 30);
    for (let k = 1; k < 9; k++) { const t = k / 9, w = wf(t) * wmax * 0.9; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, -t * len); g.lineTo(s * w, -t * len - w * 0.6); g.stroke(); } }
    g.restore();
  };
  aseed = { lettuce: 7, kale: 13, carrot: 17, tomato: 23, squash: 29, grain: 31 }[kind];
  if (kind === "lettuce") leaf((t) => Math.sin(Math.PI * Math.pow(t, 0.75)) * (0.55 + 0.45 * t), W / 2, H - 4, H - 16, 0, W * 0.46, 0.06, 215);
  if (kind === "kale") {
    // lacinato: a long dark strap leaf, its surface blistered all over
    leaf((t) => Math.sin(Math.PI * Math.pow(t, 0.6)) * 0.95, W / 2, H - 4, H - 12, 0, W * 0.2, 0.05, 165);
    for (let i = 0; i < 520; i++) {
      const t = arnd(), w = Math.sin(Math.PI * Math.pow(t, 0.6)) * 0.9 * W * 0.2, x = W / 2 + (arnd() * 2 - 1) * w, y = H - 4 - t * (H - 12);
      g.fillStyle = grey(arnd() < 0.5 ? 120 : 200); g.beginPath(); g.arc(x, y, 2 + arnd() * 3, 0, Math.PI * 2); g.fill();
    }
  }
  if (kind === "carrot") {
    // feathery fronds: a stalk with finely divided leaflets
    g.lineCap = "round";
    for (let f = 0; f < 3; f++) {
      const ang = (f - 1) * 0.28, len = H * (0.82 + arnd() * 0.15);
      g.save(); g.translate(W / 2, H - 4); g.rotate(ang);
      g.strokeStyle = grey(190); g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -len); g.stroke();
      for (let k = 4; k < 30; k++) {
        const y = -len * k / 30, span = (1 - k / 30) * W * 0.32 + 8;
        for (const s of [-1, 1]) {
          g.strokeStyle = grey(150 + arnd() * 90); g.lineWidth = 2;
          const x1 = s * span, y1 = y - span * 0.5;
          g.beginPath(); g.moveTo(0, y); g.lineTo(x1, y1); g.stroke();
          for (let m = 1; m < 5; m++) { const xm = x1 * m / 5, ym = y + (y1 - y) * m / 5; g.beginPath(); g.moveTo(xm, ym); g.lineTo(xm + s * 7, ym - 9); g.moveTo(xm, ym); g.lineTo(xm - s * 2, ym - 10); g.stroke(); }
        }
      }
      g.restore();
    }
  }
  if (kind === "tomato") {
    // compound leaf: a stem with paired, toothed leaflets
    g.strokeStyle = grey(150); g.lineWidth = 5; g.beginPath(); g.moveTo(W / 2, H - 4); g.lineTo(W / 2, 20); g.stroke();
    for (let k = 0; k < 7; k++) {
      const y = H - 60 - k * 62;
      for (const s of [-1, 1]) leaf((t) => Math.sin(Math.PI * Math.pow(t, 0.8)), W / 2, y, 95 - k * 6, s * (1.05 - k * 0.06), 30, 0.12, 180 + arnd() * 40);
    }
    leaf((t) => Math.sin(Math.PI * Math.pow(t, 0.8)), W / 2, 70, 60, 0, 26, 0.12, 200);
  }
  if (kind === "squash") {
    // a broad lobed leaf, pale mottling along the veins, on a long stalk
    g.strokeStyle = grey(170); g.lineWidth = 9; g.beginPath(); g.moveTo(W / 2, H - 4); g.lineTo(W / 2, H * 0.52); g.stroke();
    g.save(); g.translate(W / 2, H * 0.5);
    g.beginPath();
    for (let i = 0; i <= 120; i++) { const a = -Math.PI * 0.95 + (i / 120) * Math.PI * 0.9 * 2.1, r = W * 0.46 * (0.82 + 0.18 * Math.abs(Math.cos(a * 2.5))); g.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.95 - W * 0.1); }
    g.closePath(); g.fillStyle = grey(185); g.fill();
    g.strokeStyle = grey(235); g.lineWidth = 4;
    for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + (k - 2) * 0.6; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * W * 0.4, Math.sin(a) * W * 0.4 - W * 0.05); g.stroke(); }
    for (let i = 0; i < 300; i++) { const a = arnd() * Math.PI * 2, r = arnd() * W * 0.38; g.fillStyle = grey(arnd() < 0.5 ? 160 : 215); g.fillRect(Math.cos(a) * r, Math.sin(a) * r - W * 0.1, 3, 3); }
    g.restore();
  }
  if (kind === "grain") {
    g.lineCap = "round";
    for (let k = 0; k < 9; k++) {
      const x = W / 2 + (arnd() - 0.5) * 60, bend = (arnd() - 0.5) * 140, top = 10 + arnd() * 90;
      g.strokeStyle = grey(170 + arnd() * 70); g.lineWidth = 8 + arnd() * 6;
      g.beginPath(); g.moveTo(x, H - 4); g.quadraticCurveTo(x + bend * 0.3, H / 2, x + bend, top); g.stroke();
    }
  }
  return foliageTex(c);
}
// plant forms, unit size (about 1 m across), leaf bases near the middle of the plant
function rosette(n, tilt0, tilt1, len, wid, base = 0.02, rise = 0) {
  const B = cardBuilder();
  for (let k = 0; k < n; k++) {
    const inner = k / n;
    const ang = k * 2.39996 + rnd() * 0.4, tilt = THREE.MathUtils.lerp(tilt1, tilt0, inner) + (rnd() - 0.5) * 0.2;
    const L = len * (0.75 + rnd() * 0.35) * (1 - inner * 0.35), w = wid * (0.85 + rnd() * 0.3);
    const dx = Math.cos(ang), dz = Math.sin(ang), px = -dz * w / 2, pz = dx * w / 2;
    const y0 = base + rise * rnd(), tx = dx * Math.sin(tilt) * L, ty = y0 + Math.cos(tilt) * L, tz = dz * Math.sin(tilt) * L;
    B.quad([px, y0, pz], [-px, y0, -pz], [tx - px, ty, tz - pz], [tx + px, ty, tz + pz], nrm(dx * 0.5, 1, dz * 0.5), [0, 0, 1, 0, 1, 1, 0, 1]);
  }
  const g = B.build(), at = g.attributes.aT, p = g.attributes.position;
  let top = 0; for (let k = 0; k < p.count; k++) top = Math.max(top, p.getY(k));
  for (let k = 0; k < p.count; k++) at.setX(k, p.getY(k) / top);
  return g;
}
function bush(n, h, r, len, wid) {
  const B = cardBuilder();
  for (let k = 0; k < n; k++) {
    const y = 0.06 + Math.pow(rnd(), 0.8) * (h - 0.3), ang = rnd() * Math.PI * 2, rr = rnd() * r * 0.35;
    const ox = Math.cos(ang) * rr, oz = Math.sin(ang) * rr;
    const tilt = 0.75 + rnd() * 0.85, L = len * (0.7 + rnd() * 0.5), w = wid * (0.8 + rnd() * 0.4);
    const dx = Math.cos(ang), dz = Math.sin(ang), px = -dz * w / 2, pz = dx * w / 2;
    const tx = ox + dx * Math.sin(tilt) * L, ty = y + Math.cos(tilt) * L, tz = oz + dz * Math.sin(tilt) * L;
    B.quad([ox + px, y, oz + pz], [ox - px, y, oz - pz], [tx - px, ty, tz - pz], [tx + px, ty, tz + pz], nrm(dx * 0.6, 1, dz * 0.6), [0, 0, 1, 0, 1, 1, 0, 1]);
  }
  const g = B.build(), at = g.attributes.aT, p = g.attributes.position;
  for (let k = 0; k < p.count; k++) at.setX(k, Math.min(1, p.getY(k) / h));
  return g;
}
seed = 4242;
// type: 0 lettuce, 1 kale, 2 squash, 3 tomato, 4 carrot, 5 cover crop
const CROP_KIND = [
  { tex: "lettuce", geo: rosette(PHONE ? 8 : 11, 0.35, 1.25, 0.5, 0.42), h: 0.42, s: [0.24, 0.42], base: [0.64, 0.84, 0.38], cluster: 1 },
  { tex: "kale", geo: rosette(PHONE ? 8 : 11, 0.12, 0.55, 0.95, 0.2, 0.18, 0.15), h: 1.0, s: [0.42, 0.7], base: [0.38, 0.52, 0.48], cluster: 1 },
  { tex: "squash", geo: rosette(PHONE ? 6 : 8, 1.05, 1.35, 0.62, 0.62, 0.03, 0.08), h: 0.55, s: [0.9, 1.5], base: [0.44, 0.62, 0.3], cluster: 1 },
  { tex: "tomato", geo: bush(PHONE ? 18 : 30, 0.85, 0.9, 0.5, 0.5), h: 0.85, s: [0.6, 1.0], base: [0.36, 0.56, 0.24], cluster: 1 },
  { tex: "carrot", geo: rosette(PHONE ? 7 : 10, 0.15, 0.6, 0.5, 0.3, 0.02), h: 0.85, s: [0.3, 0.45], base: [0.44, 0.68, 0.27], cluster: PHONE ? 3 : 5 },
  { tex: "grain", geo: rosette(6, 0.05, 0.35, 1.0, 0.16, 0.0), h: 1.0, s: [0.4, 0.75], base: [0.64, 0.7, 0.36], cluster: PHONE ? 3 : 6 },
  // assumed from what the UCSC Farm is known for growing (not from a planting map): strawberries, cut flowers, cabbage/broccoli
  { tex: "lettuce", geo: rosette(PHONE ? 6 : 9, 0.7, 1.25, 0.32, 0.3, 0.01), h: 0.3, s: [0.24, 0.34], base: [0.34, 0.52, 0.22], cluster: 2 },
  { tex: "carrot", geo: rosette(PHONE ? 6 : 8, 0.05, 0.3, 0.85, 0.22, 0.0), h: 1.0, s: [0.5, 0.8], base: [0.36, 0.56, 0.24], cluster: 2 },
  { tex: "kale", geo: rosette(PHONE ? 8 : 10, 0.7, 1.2, 0.55, 0.42, 0.04), h: 0.5, s: [0.5, 0.75], base: [0.44, 0.58, 0.52], cluster: 1 },
];
function cropMats() {
  const f = CROP.fade;
  return CROP_KIND.map((k, i) => {
    const m = withFade(treeShader(lam({ map: cropLeafTex(k.tex), side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true }), "crop" + i, { photo: 0 }), f, CROP_FAR);
    // a leaf is lit the same from either side (thin, translucent); without this its underside takes light from below and goes black
    const b = m.onBeforeCompile, key = m.customProgramCacheKey();
    m.onBeforeCompile = (sh) => { b(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\n  normal = normalize(vNormal);"); };
    m.customProgramCacheKey = () => key + "|twoSidedLeaf";
    return m;
  });
}
const fruitGeo = new THREE.IcosahedronGeometry(1, PHONE ? 0 : 1);
const pumpkinGeo = (() => { const g = new THREE.SphereGeometry(1, PHONE ? 8 : 14, PHONE ? 6 : 10); const p = g.attributes.position;
  for (let k = 0; k < p.count; k++) { const x = p.getX(k), z = p.getZ(k), a = Math.atan2(z, x), rib = 1 - 0.07 * Math.pow(Math.abs(Math.cos(a * 5)), 0.5); p.setXYZ(k, x * rib, p.getY(k), z * rib); }
  g.computeVertexNormals(); return g; })();
const stakeGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const shoulderGeo = new THREE.SphereGeometry(1, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
function buildCrops() {
  const B = cropBytes, n = S.crops.count, mats = cropMats();
  const lists = CROP_KIND.map(() => []);
  const fruit = [], pumpkins = [], stakes = [], shoulders = [], blooms = [], heads = [];
  const C = new THREE.Color(), P = new THREE.Color();
  let sx = 0, sy = 0, cnt = new Map();
  for (let i = 0; i < n; i++) {
    const o = i * 12;
    const x = ((B[o] << 8) | B[o + 1]) * 0.05 + E.xmin, y = ((B[o + 2] << 8) | B[o + 3]) * 0.05 + E.ymin;
    let t = B[o + 4];
    // my assumptions about what's in each row, decided once per row so a row stays one crop
    const bed = ((B[o + 10] * 37 + 11) % 100) / 100;
    if (t === 0 && bed < 0.3) t = 6;            // strawberries
    else if (t === 0 && bed < 0.5) t = 7;       // cut flowers (zinnias, dahlias, sunflowers)
    else if (t === 4 && bed > 0.8) t = 7;
    else if (t === 1 && bed < 0.45) t = 8;      // cabbage and broccoli among the brassicas
    const K = CROP_KIND[t]; if (!K) continue;
    const s0 = (B[o + 5] / 255) * 1.5, rot = (B[o + 6] / 255) * Math.PI * 2;
    P.setRGB(B[o + 7] / 255, B[o + 8] / 255, B[o + 9] / 255, THREE.SRGBColorSpace);
    const lum = THREE.MathUtils.clamp((P.r + P.g + P.b) / 3 / 0.3, 0.7, 1.3);
    // the landing spot for "Into the rows": the 16 m patch with the most different crops in view
    const cellKey = Math.floor(x / 16) + "," + Math.floor(y / 16);
    if (inRing(x, y, GARDENS[0])) { const e = cnt.get(cellKey) || { n: 0, kinds: new Set() }; e.n++; e.kinds.add(t); cnt.set(cellKey, e); }
    for (let c = 0; c < K.cluster; c++) {
      const h = hash01(x * 3.1 + c, y * 1.7 - c);
      const jx = c ? x + (hash01(y + c, x) - 0.5) * 0.55 : x, jy = c ? y + (hash01(x - c, y + 2) - 0.5) * 0.55 : y;
      const s = THREE.MathUtils.clamp(s0 * (0.8 + 0.4 * h), K.s[0], K.s[1]);
      C.setRGB(K.base[0], K.base[1], K.base[2], THREE.SRGBColorSpace).multiplyScalar(lum * (0.85 + 0.3 * h));
      if (t === 0 && h > 0.82) C.setRGB(0.42, 0.2, 0.2, THREE.SRGBColorSpace).multiplyScalar(lum); // a red-leaf lettuce now and then
      lists[t].push([jx, jy, s, rot + c * 2.1, C.clone()]);
      if (t === 4 && h > 0.35) shoulders.push([jx, jy, 0.016 + h * 0.012]);
      if (t === 6) for (let k = 0; k < (PHONE ? 2 : 4); k++) {
        const a = hash01(jx + k, jy) * Math.PI * 2, r = s * (0.25 + 0.25 * hash01(jy, jx + k)), ripe = hash01(k * 1.3 + jx, jy);
        fruit.push([jx + Math.cos(a) * r, groundAt(jx, jy) + 0.03, jy + Math.sin(a) * r, 0.016, ripe > 0.25 ? [0.7, 0.06, 0.06] : [0.85, 0.85, 0.6]]);
      }
      if (t === 7) {
        const palette = [[0.95, 0.42, 0.1], [0.85, 0.12, 0.35], [0.98, 0.8, 0.15], [0.95, 0.9, 0.85], [0.6, 0.2, 0.55]];
        const c0 = palette[Math.floor(hash01(B[o + 10], 3.3) * palette.length)];
        for (let k = 0; k < (PHONE ? 2 : 4); k++) {
          const a = hash01(jx - k, jy) * Math.PI * 2, r = s * 0.25 * hash01(jy + k, jx), hh = s * (0.75 + 0.25 * hash01(k, jx));
          const c = hash01(k + jy, 7) < 0.8 ? c0 : palette[k % palette.length];
          blooms.push([jx + Math.cos(a) * r, groundAt(jx, jy) + hh, jy + Math.sin(a) * r, 0.035 + 0.02 * hash01(jx, k), c]);
        }
      }
      if (t === 8) heads.push([jx, jy, s * (0.17 + 0.05 * h), hash01(jy, jx) < 0.6]);
    }
    const g0 = groundAt(x, y);
    if (t === 3) {
      // dry-farmed tomatoes: a stake, and fruit hanging low in the bush, mostly ripe
      if (hash01(y * 1.3, x) < 0.5) stakes.push([x + 0.12, y + 0.05, s0, hash01(x, y) < 0.6]);
      const nf = PHONE ? 4 : 9;
      for (let k = 0; k < nf; k++) {
        const a = hash01(x + k, y - k) * Math.PI * 2, r = (0.12 + 0.3 * hash01(y + k, x)) * Math.max(0.6, s0 * 0.8), hy = 0.15 + 0.5 * hash01(x * 2 + k, y);
        const ripe = hash01(k + x, k - y);
        fruit.push([x + Math.cos(a) * r, g0 + hy * Math.max(0.6, s0), y + Math.sin(a) * r, 0.03 + 0.015 * ripe,
          ripe > 0.3 ? [0.62, 0.08, 0.04] : ripe > 0.15 ? [0.85, 0.42, 0.1] : [0.38, 0.5, 0.18]]);
      }
    }
    if (t === 2 && hash01(y, x) > 0.35) {
      const a = rot, r = 0.25 + 0.3 * hash01(x, y + 1), big = hash01(x + 9, y);
      pumpkins.push([x + Math.cos(a) * r, y + Math.sin(a) * r, 0.11 + big * 0.1, big > 0.5 ? [0.86, 0.45, 0.08] : [0.78, 0.62, 0.38]]);
    }
  }
  // the most planted spot on the Farm, for "Into the rows"
  let best = null, bn = 0;
  for (const [k, v] of cnt) { const score = v.kinds.size * 60 + Math.min(v.n, 120); if (score > bn) { bn = score; best = k; } }
  if (best) { const [cx, cy] = best.split(",").map(Number); CROP.spot = [cx * 16 + 8, cy * 16 + 8]; }
  const group = new THREE.Group();
  const geoOf = (t) => CROP_KIND[t].geo;
  lists.forEach((L, t) => {
    if (!L.length) return;
    const im = new THREE.InstancedMesh(geoOf(t), mats[t], L.length);
    L.forEach(([x, y, s, r, col], k) => {
      TQ.setFromAxisAngle(UPY, r);
      TM.compose(TP.set(x, groundAt(x, y) - 0.02, -y), TQ, TS.set(s, s * CROP_KIND[t].h, s));
      im.setMatrixAt(k, TM); im.setColorAt(k, col);
    });
    // plants cast shadows on the soil, but thin leaves don't take shadows on themselves (it turns them black)
    im.castShadow = !PHONE; im.receiveShadow = false;
    im.computeBoundingSphere();
    group.add(im);
  });
  const solid = (geo, list, place, key) => {
    if (!list.length) return;
    const m = withFade(landShader(lam({}), key, 1), CROP.fade, CROP_FAR);
    const im = new THREE.InstancedMesh(geo, m, list.length);
    list.forEach((it, k) => { place(it); im.setMatrixAt(k, TM); im.setColorAt(k, C); });
    im.castShadow = !PHONE; im.receiveShadow = false;
    im.computeBoundingSphere();
    group.add(im);
  };
  TQ.identity();
  solid(fruitGeo, fruit, ([x, yy, y, r, c]) => { TM.compose(TP.set(x, yy, -y), TQ, TS.set(r, r * 0.9, r)); C.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); }, "tomatoFruit");
  solid(pumpkinGeo, pumpkins, ([x, y, r, c]) => { TM.compose(TP.set(x, groundAt(x, y) + r * 0.55, -y), TQ, TS.set(r, r * 0.78, r)); C.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); }, "squashFruit");
  solid(stakeGeo, stakes, ([x, y, s, metal]) => { TM.compose(TP.set(x, groundAt(x, y) - 0.1, -y), TQ, TS.set(metal ? 0.025 : 0.03, 0.95, metal ? 0.025 : 0.03)); C.setRGB(...(metal ? [0.18, 0.4, 0.24] : [0.45, 0.33, 0.2]), THREE.SRGBColorSpace); }, "stakes");
  solid(shoulderGeo, shoulders, ([x, y, r]) => { TM.compose(TP.set(x, groundAt(x, y) - 0.005, -y), TQ, TS.set(r, r * 0.8, r)); C.setRGB(0.9, 0.42, 0.08, THREE.SRGBColorSpace); }, "carrotTops");
  solid(fruitGeo, blooms, ([x, yy, y, r, c]) => { TM.compose(TP.set(x, yy, -y), TQ, TS.set(r, r * 0.45, r)); C.setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); }, "blooms");
  solid(fruitGeo, heads, ([x, y, r, cab]) => { TM.compose(TP.set(x, groundAt(x, y) + r * 0.7, -y), TQ, TS.set(r, r * (cab ? 0.85 : 0.7), r)); C.setRGB(...(cab ? [0.62, 0.74, 0.6] : [0.24, 0.36, 0.22]), THREE.SRGBColorSpace); }, "heads");
  scene.add(group);
  CROP.group = group;
  CROP.ready = true;
}
const CROP_C = (() => { const r = GARDENS[0]; let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return new THREE.Vector3(x / r.length, 0, -y / r.length); })();
const CROP_C2 = (() => { const r = GARDENS[1]; let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return new THREE.Vector3(x / r.length, 0, -y / r.length); })();
function updateCrops(dt) {
  if (!cropBytes) return;
  // only worth drawing when you're down close to a garden: from the stops a plant is smaller than a pixel
  const flat = (v) => Math.hypot(camera.position.x - v.x, camera.position.z - v.z);
  const h = camera.position.y - groundAt(camera.position.x, -camera.position.z);
  const near = Math.min(flat(CROP_C) - 260, flat(CROP_C2) - 120) < 120 && h < (PHONE ? 110 : 150) && !state.layers.beyond; // above, every plant is past CROP_FAR
  if (near && !CROP.ready) buildCrops();
  CROP.p += ((near ? 1 : 0) - CROP.p) * (1 - Math.exp(-dt * 2.2));
  if (CROP.group) { CROP.group.visible = CROP.p > 0.01; CROP.fade.value.set(0, CROP.p > 0.99 ? 1 : CROP.p); }
  U.uCropShow.value = CROP.ready ? CROP.p : 0;
}

// ---------------------------------------------------------------- Santa Cruz around campus: aerial photos that sharpen as you fly in
// A quadtree over the 16 km ring. Level 1 is the four 8 km County photos (about 2 m per pixel); levels 2-4 reuse them
// on finer meshes; levels 5, 6 and 7 are 512 px County 2025 tiles at 1 m, 0.5 m and 0.24 m per pixel, streamed from
// data/city as the camera comes close (tools/fetch_city.py: all the land at level 5, urban Santa Cruz down to 7).
// A node hands over to its four children only once they have all loaded, so the ground never shows a hole, and
// skirts hang under every node's edges so neighbours at different levels never show a crack.
const QT = {
  l1Texel: (C.xmax - C.xmin) / 2 / 4096,
  roots: [], group: new THREE.Group(), has: {}, idx: null, l1: null, n1: 2, inset: 60,
  seg: PHONE ? 16 : 24, budget: PHONE ? 40 : 210, maxL: PHONE ? 6 : 8, // level 8: 12 cm photos over central Santa Cruz
  loaded: 0, busy: 0, max: 6, queue: [], uploads: [], stamp: 0, drawn: [],
};
QT.group.name = "cityTiles";
const qtKey = (c, r) => c * 1000 + r;
const DBG = new URLSearchParams(location.search).has("perf") ? [] : null;
const dbg = (e) => { if (DBG) DBG.push([Math.round(performance.now()), e]); };
function qtNode(L, c, r, parent = null) {
  const size = (C.xmax - C.xmin) / 2 ** L, x0 = C.xmin + c * size, y1 = C.ymax - r * size, cx = x0 + size / 2, cy = y1 - size / 2;
  const under = x0 >= E.xmin + QT.inset && x0 + size <= E.xmax - QT.inset && y1 - size >= E.ymin + QT.inset && y1 <= E.ymax - QT.inset;
  const touches = x0 < E.xmax && x0 + size > E.xmin && y1 - size < E.ymax && y1 > E.ymin;
  return { L, c, r, parent, size, x0, y1, under, touches, kids: null, mesh: null, tex: null, state: L <= 4 ? 2 : 0, used: 0, prio: 0,
    center: new THREE.Vector3(cx, ctxAt(cx, cy), -cy), radius: size * 0.72 + 120 };
}
// which children have photos (levels 5-7 come from the index; levels 2-4 always exist)
function qtKids(n) {
  if (n.kids) return n.kids;
  const L = n.L + 1;
  n.kids = [];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    const c = n.c * 2 + i, r = n.r * 2 + j;
    if (L >= 5 && !(QT.has[L] && QT.has[L].has(qtKey(c, r)))) continue; // all sea, or under the campus model
    n.kids.push(qtNode(L, c, r, n));
  }
  return n.kids;
}
function qtCanSplit(n) {
  if (n.L >= QT.maxL) return false;
  if (n.L < 4) return true;
  const L = n.L + 1, set = QT.has[L];
  if (!set) return false;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) if (set.has(qtKey(n.c * 2 + i, n.r * 2 + j))) return true;
  return false;
}
function qtGeometry(n) {
  const s = n.L >= 8 ? 16 : n.L >= 6 && !PHONE ? 32 : QT.seg, N = s + 1, sp = n.size / s, skirt = Math.max(6, n.size * 0.012);
  const pos = [], nor = [], uv = [], idx = [];
  const inset = QT.inset;
  const hAt = (x, y) => {
    const deep = x > E.xmin + inset && x < E.xmax - inset && y > E.ymin + inset && y < E.ymax - inset;
    // under the campus model the ring sinks well below it, so the two never fight; outside it sits just under its own ground
    return deep ? Math.min(ctxAt(x, y), groundAt(x, y)) - 40 : ctxAt(x, y) - RING_DROP;
  };
  const e = Math.max(6, sp);
  const push = (x, y, h, u, v) => {
    pos.push(x, h, -y);
    const nn = heightNormal(ctxAt, x, y, e);
    nor.push(nn.x, nn.y, nn.z);
    uv.push(u, v);
  };
  // levels 1-4 draw a window of their level-1 photo: their UVs point into it directly (no texture copies: copying a
  // texture in three.js marks its 4096 px image for a fresh upload, a 100+ ms hitch)
  const k = n.L >= 5 ? 1 : 2 ** (n.L - 1), ci = n.L >= 5 ? 0 : n.c % k, ri = n.L >= 5 ? 0 : n.r % k;
  const dp = new Uint8Array(N * N); // vertices deep under the campus model: cells with all four are never seen
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = n.x0 + i * sp, y = n.y1 - j * sp;
    dp[j * N + i] = x > E.xmin + inset && x < E.xmax - inset && y > E.ymin + inset && y < E.ymax - inset ? 1 : 0;
    push(x, y, hAt(x, y), (ci + i / s) / k, (k - 1 - ri + 1 - j / s) / k);
  }
  for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
    const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
    if (dp[a] && dp[b] && dp[c] && dp[d]) continue;
    idx.push(a, c, b, b, c, d);
  }
  // skirts: each edge dropped straight down, so a coarser neighbour's gap is covered with this node's own photo.
  // Sized per edge from the terrain: how far a coarser neighbour's straight edge (1-4 levels up) can sit from this one.
  // The 4 m lidar puts 15-30 m bluffs and levees inside one cell; a fixed 6 m skirt let the sea show through cliffs.
  const skDepth = (list) => {
    let err = 0;
    for (const st of [1, 2, 4, 8]) for (let q = st; q < list.length - st; q++) {
      const h = pos[list[q] * 3 + 1];
      err = Math.max(err, Math.abs(h - (pos[list[q - st] * 3 + 1] + pos[list[q + st] * 3 + 1]) / 2));
    }
    return Math.max(skirt, Math.min(err * 1.3 + 2, 90));
  };
  const edge = (list) => {
    const drop = skDepth(list);
    const base = pos.length / 3;
    for (const k of list) {
      pos.push(pos[k * 3], pos[k * 3 + 1] - drop, pos[k * 3 + 2]);
      nor.push(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]);
      uv.push(uv[k * 2], uv[k * 2 + 1]);
    }
    for (let q = 0; q < list.length - 1; q++) {
      const t0 = list[q], t1 = list[q + 1], b0 = base + q, b1 = base + q + 1;
      idx.push(t0, b0, t1, t1, b0, b1, t0, t1, b0, t1, b1, b0); // both windings: seen from either side
    }
  };
  const row = (j) => Array.from({ length: N }, (_, i) => j * N + i), col = (i) => Array.from({ length: N }, (_, j) => j * N + i);
  edge(row(0)); edge(row(s)); edge(col(0)); edge(col(s));
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
// one shared material per level-1 photo for every node of levels 1-4 inside it
QT.l1Mats = [];
function qtMaterial(n) {
  if (n.L >= 5) return landShader(lam({ map: n.tex }), "land", 0, 1, { photo: 1 });
  const k = 2 ** (n.L - 1), idx = Math.floor(n.r / k) * QT.n1 + Math.floor(n.c / k);
  return (QT.l1Mats[idx] ||= landShader(lam({ map: QT.l1[idx] }), "land", 0, 1, { photo: 1 }));
}
function qtMesh(n) {
  if (n.mesh) return n.mesh;
  dbg("qt" + n.L);
  n.mesh = new THREE.Mesh(qtGeometry(n), qtMaterial(n));
  n.mesh.matrixAutoUpdate = false;
  n.mesh.visible = false;
  QT.group.add(n.mesh);
  return n.mesh;
}
function qtRequest(n) {
  if (n.state !== 0) return;
  n.state = 1;
  QT.queue.push(n);
}
function qtPump() {
  QT.queue.sort((a, b) => b.prio - a.prio);
  while (QT.busy < QT.max && QT.uploads.length < 12 && QT.queue.length) {
    const n = QT.queue.shift();
    if (n.state !== 1) continue;
    if (n.used < QT.stamp - 2) { n.state = 0; continue; } // no longer wanted
    QT.busy++;
    bmLoader.load(DV(`data/city/${n.L}/${n.c}_${n.r}.webp`), (bmp) => {
      QT.busy--;
      const tx = new THREE.Texture(bmp);
      tx.flipY = false; tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = MAX_ANISO; tx.needsUpdate = true;
      tx.wrapS = tx.wrapT = THREE.ClampToEdgeWrapping;
      QT.uploads.push({ n, tx });
      qtPump();
    }, undefined, () => {
      QT.busy--;
      n.tries = (n.tries || 0) + 1;
      if (n.tries >= 4) n.state = 3; // 3 = gave up: the parent keeps drawing this ground (a fresh node after eviction tries again)
      else { n.state = 0; n.retryAt = performance.now() + 1000 * 2 ** n.tries; } // retry after 2 s, 4 s, 8 s
      qtPump();
    });
  }
}
// decoded tiles go to the GPU a few per frame, so streaming never stalls a frame
function qtUploads(frameMs) {
  if (!QT.uploads.length) return;
  const t0 = performance.now(), ms = frameMs > 40 ? 0.5 : frameMs > 22 ? 1.5 : 3; // a time budget; always at least one
  QT.uploads.sort((a, b) => b.n.prio - a.n.prio);
  do {
    const { n, tx } = QT.uploads.shift();
    if (n.dead) { tx.image?.close?.(); tx.dispose(); continue; } // its parent was let go while it loaded
    renderer.initTexture(tx); tx.image?.close?.();
    n.tex = tx;
    n.state = 2;
    QT.loaded++;
    qtMesh(n);
  } while (QT.uploads.length && performance.now() - t0 < ms);
}
// let go of a node's photo and mesh, and everything below it
function qtFree(n) {
  if (n.kids) { for (const c of n.kids) { qtFree(c); c.dead = true; } n.kids = null; }
  // every node owns its geometry; levels 1-4 share QT.l1Mats, so only levels 5-7 dispose their material
  if (n.mesh) { QT.group.remove(n.mesh); n.mesh.geometry.dispose(); if (n.L >= 5) n.mesh.material.dispose(); n.mesh = null; }
  if (n.L < 5) return;
  if (n.tex) { n.tex.image?.close?.(); n.tex.dispose(); n.tex = null; QT.loaded--; }
  n.state = 0;
}
function qtEvict() {
  if (QT.loaded <= QT.budget) return;
  // bottom-up, oldest first: only level 4+ parents whose kids are all leaves and weren't wanted in the last two updates
  const cand = [];
  const walk = (n) => {
    if (!n.kids || !n.kids.length) return;
    let leaves = true, last = 0;
    for (const c of n.kids) { if (c.kids) leaves = false; if (c.used > last) last = c.used; }
    if (leaves && n.L >= 4 && last < QT.stamp - 1) cand.push([last, n]);
    else for (const c of n.kids) walk(c);
  };
  QT.roots.forEach(walk);
  cand.sort((a, b) => a[0] - b[0]);
  for (const [, n] of cand) {
    if (QT.loaded <= QT.budget * 0.85) break;
    for (const c of n.kids) { qtFree(c); c.dead = true; }
    n.kids = null;
  }
}
const qtV = new THREE.Vector3();
// which nodes draw: every frame, against this frame's view (a turn never shows ground picked for the last view)
function qtSelect(k) {
  if (!QT.roots.length) return;
  for (const m of QT.drawn) m.visible = false;
  QT.drawn.length = 0;
  const cam = camera.position, now = performance.now();
  const visit = (n) => {
    if (n.under) return;
    sph.set(n.center, n.radius);
    if (!frustum.intersectsSphere(sph)) return;
    n.used = QT.stamp;
    // nearest distance from the camera to this node's square (with its height)
    const dx = Math.max(n.x0 - cam.x, 0, cam.x - (n.x0 + n.size)), dz = Math.max(-n.y1 - cam.z, 0, cam.z - (-n.y1 + n.size));
    const d = Math.max(1, Math.hypot(dx, dz, cam.y - n.center.y));
    const texel = n.L >= 5 ? n.size / 512 : QT.l1Texel;
    const px = (texel * k) / d;                     // how big one texel of this node's photo is on screen
    const geo = ((n.size / QT.seg) * k) / d;        // how big one of its mesh cells is on screen
    n.prio = px;
    const wantSplit = (px > 1.05 || geo > 70 || (n.touches && n.L < 4)) && qtCanSplit(n);
    if (wantSplit) {
      const kids = qtKids(n);
      let ready = true;
      for (const c of kids) {
        c.used = QT.stamp; c.prio = px * 0.5;
        if (c.state === 2) continue;
        ready = false;
        if (c.state !== 3 && !(c.retryAt > now)) qtRequest(c); // waiting out a retry, or gave up: this node keeps drawing that ground
      }
      if (ready && kids.length) { kids.forEach(visit); return; }
    }
    const m = qtMesh(n);
    m.visible = true;
    QT.drawn.push(m);
  };
  QT.roots.forEach(visit);
}
// loads and evictions: every 6th frame (one stamp per step, so qtPump's and qtEvict's windows keep their ~200 ms)
function qtStream() {
  if (!QT.roots.length) return;
  qtPump();
  qtEvict();
  QT.stamp++;
}

// ---------------------------------------------------------------- surrounding land, ocean
setLoading("Adding the coast");
{
  let ctxTex = null; // fallback single image, only fetched if a tile is missing
  // the 16 km ring in 2 x 2 pieces, each with its own County 2025 photo (~2 m per pixel)
  const n = C.tgrid || 1, cw = (C.xmax - C.xmin) / n, chh = (C.ymax - C.ymin) / n, seg = PHONE ? 110 : 220;
  const inset = 60;
  // the map opens on 2048 px copies of the ring photos (a quarter of the download and the memory). Phones keep them, and the
  // quadtree's sharper tiles take over sooner there; laptops get the full photos a few seconds later (sharpen, below)
  const ringURL = (k, tpl) => DV("data/" + tpl.replace("{r}", Math.floor(k / n)).replace("{c}", k % n));
  const ctxMaps = await Promise.all([...Array(n * n)].map((_, k) => C.tiles
    ? loadBitmapTex(ringURL(k, C.tiles.replace(".webp", "_2k.webp"))).catch(() => loadBitmapTex(ringURL(k, C.tiles))).catch(() => null)
    : Promise.resolve(null)));
  if (ctxMaps.some((m) => !m)) {
    ctxTex = await new THREE.TextureLoader().loadAsync(DV("data/" + C.image));
    ctxTex.colorSpace = THREE.SRGBColorSpace;
    ctxTex.anisotropy = MAX_ANISO;
  }
  void cw; void chh; void seg;
  // the four 8 km County photos are level 1 of the quadtree below; a missing one falls back to the single context image
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (ctxMaps[j * n + i]) continue;
    const map = ctxTex.clone();
    map.repeat.set(1 / n, 1 / n);
    map.offset.set(i / n, 1 - (j + 1) / n);
    ctxMaps[j * n + i] = map;
  }
  if (PHONE || ctxTex) QT.l1Texel = Math.max(...ctxMaps.map((m) => (C.xmax - C.xmin) / n / (m.image.width * m.repeat.x))); // metres per ring-photo pixel (laptops: the full photos' from the start, so the ground picks the same tiles before and after)
  QT.l1 = ctxMaps; QT.n1 = n; QT.inset = inset;
  // FARPIX reads these bitmaps: keep it ABOVE the close below. Row 0 is the SOUTH edge (decoded with flipY)
  FARPIX.pix = ctxMaps.map((m) => {
    const img = m && m.image;
    if (typeof ImageBitmap === "undefined" || !(img instanceof ImageBitmap) || img.width < FARPIX.n) return null;
    try { const [, g] = makeCanvas(FARPIX.n, FARPIX.n); g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, FARPIX.n, FARPIX.n); return g.getImageData(0, 0, FARPIX.n, FARPIX.n).data; } catch { return null; }
  });
  for (const t of ctxMaps) { renderer.initTexture(t); t.image?.close?.(); } // on the GPU; free the decoded copies
  if (!PHONE && C.tiles && !ctxTex) AHEAD.all.then(async function sharpen() { // the full ring photos (18 MB), once everything the map opens on is in
    const coming = ctxMaps.map((_, k) => loadBitmapTex(ringURL(k, C.tiles)).catch(() => null));
    for (const k of ctxMaps.keys()) { // one at a time (each takes about 0.1 s), never in the middle of a flight or a drag
      const full = await coming[k];
      if (!full) continue; // the small copy stays
      while (state.anim || state.routeAnim || document.querySelector(":active")) await new Promise((r) => setTimeout(r, 200));
      const t = ctxMaps[k], img = full.image;
      t.dispose(); t.image = img; t.needsUpdate = true; renderer.initTexture(t); img.close?.();
      await new Promise((r) => setTimeout(r, 120));
    }
    dbg("ring photos sharp");
  });
  QT.idx = await takeJSON(DV("data/city/index.json")).catch(() => null);
  if (QT.idx) for (const [L, list] of Object.entries(QT.idx.levels)) QT.has[L] = new Set(list);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) QT.roots.push(qtNode(1, c, r));
  scene.add(QT.group);

  // skirt where the detailed model meets the wider land, so tree edges don't float
  const edge = [];
  const step = 4;
  for (let x = E.xmin; x <= E.xmax; x += step) edge.push([x, E.ymax]);
  for (let y = E.ymax; y >= E.ymin; y -= step) edge.push([E.xmax, y]);
  for (let x = E.xmax; x >= E.xmin; x -= step) edge.push([x, E.ymin]);
  for (let y = E.ymin; y <= E.ymax; y += step) edge.push([E.xmin, y]);
  const v = [];
  for (let k = 0; k < edge.length - 1; k++) {
    const [x1, y1] = edge[k], [x2, y2] = edge[k + 1];
    const a1 = surfAt(x1, y1), a2 = surfAt(x2, y2), b1 = groundAt(x1, y1) - 2, b2 = groundAt(x2, y2) - 2;
    v.push(x1, a1, -y1, x1, b1, -y1, x2, a2, -y2, x2, a2, -y2, x1, b1, -y1, x2, b2, -y2);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  sg.computeVertexNormals();
  scene.add(new THREE.Mesh(sg, landShader(lam({ color: 0x2a3022, side: THREE.DoubleSide }), "skirt")));

  // outer ring: the Santa Cruz Mountains and Monterey Bay out to the horizon
  const O = S.outer;
  const [outerH, outerTex] = await Promise.all([
    heightsFrom(DV("data/" + O.file), O.cols, O.rows),
    loadBitmapTex(DV("data/" + O.image)),
  ]);
  outerTex.colorSpace = THREE.SRGBColorSpace;
  outerTex.anisotropy = MAX_ANISO;
  renderer.initTexture(outerTex); outerTex.image?.close?.();
  if (EXAG !== 1) for (let k = 0; k < outerH.length; k++) outerH[k] *= EXAG;
  const outerAt = sampler(outerH, O.cols, O.rows, O.xmin, O.xmax, O.ymin, O.ymax);
  const og = new THREE.PlaneGeometry(O.xmax - O.xmin, O.ymax - O.ymin, PHONE ? 160 : 260, PHONE ? 180 : 300);
  og.rotateX(-Math.PI / 2);
  og.translate((O.xmin + O.xmax) / 2, 0, -(O.ymin + O.ymax) / 2);
  const op = og.attributes.position;
  const deepV = new Uint8Array(op.count);
  for (let k = 0; k < op.count; k++) {
    const x = op.getX(k), y = -op.getZ(k);
    const deep = x > C.xmin + 400 && x < C.xmax - 400 && y > C.ymin + 400 && y < C.ymax - 400;
    deepV[k] = deep ? 1 : 0;
    op.setY(k, deep ? outerAt(x, y) - 200 : outerAt(x, y) - 3);
  }
  { // triangles entirely under the 16 km ring are never seen: drop them (PlaneGeometry cells are a,b,d / b,c,d)
    const src = og.index.array, keep = [];
    for (let q = 0; q < src.length; q += 6) {
      const a = src[q], b = src[q + 1], d = src[q + 2], c = src[q + 4];
      if (!(deepV[a] && deepV[b] && deepV[c] && deepV[d])) for (let j = 0; j < 6; j++) keep.push(src[q + j]);
    }
    og.setIndex(keep);
  }
  og.computeVertexNormals();
  scene.add(new THREE.Mesh(og, landShader(lam({ map: outerTex }), "land", 0, 1, { photo: 1 })));

  // the ocean: one surface at sea level everywhere; the land covers it
  const shoreTex = await takeTex(DV("data/" + C.shore)).catch(() => null);
  // the real sea floor (NOAA NCEI topobathy, depth below mean sea level, 8 m): shallows show sand and turn green,
  // waves break where it is actually shallow (beaches, the reef off Lighthouse Point), deep water stays slate blue
  const depthTex = C.depth ? await takeTex(DV("data/" + C.depth.file)).catch(() => null) : null;
  if (depthTex) { depthTex.colorSpace = THREE.NoColorSpace; depthTex.generateMipmaps = false; depthTex.minFilter = depthTex.magFilter = THREE.LinearFilter; }
  // wind chop baked once: 48 wave trains from the NW (toward SE +-60 deg), 3-64 cycles per tile. RG = slope, BA = slope^2,
  // so a texel far off averages to the variance that becomes roughness: a soft glitter path, no blocks, no grain.
  // A DataTexture, not a PNG: image decoding premultiplies alpha and would wreck RG where BA is near 0.
  function bakeChop(count = 48, N = 256) {
    const SL = 0.32, RMS = 0.065, COS = new Float32Array(N);
    for (let i = 0; i < N; i++) COS[i] = Math.cos((2 * Math.PI * i) / N);
    let cseed = 20261128; const crnd = () => (cseed = (cseed * 16807) % 2147483647) / 2147483647;
    const sx = new Float32Array(N * N), sz = new Float32Array(N * N);
    for (let w = 0; w < count; w++) {
      const kc = 3 * Math.pow(64 / 3, (w + crnd()) / count);
      const dir = THREE.MathUtils.degToRad(135 + (crnd() * 2 - 1) * 60);
      const m = Math.round(kc * Math.sin(dir)), n = Math.round(-kc * Math.cos(dir)); // x east, z south
      if (!m && !n) continue;
      const kk = Math.hypot(m, n), amp = Math.pow(kk, -0.3), ax = amp * m / kk, az = amp * n / kk, ph = Math.floor(crnd() * N);
      for (let j = 0; j < N; j++) { const row = j * N, b0 = n * j + ph;
        for (let i = 0; i < N; i++) { const c = COS[(m * i + b0) & (N - 1)]; sx[row + i] += c * ax; sz[row + i] += c * az; } }
    }
    let ss = 0; for (let k = 0; k < N * N; k++) ss += sx[k] * sx[k] + sz[k] * sz[k];
    const gain = RMS / Math.sqrt(ss / (2 * N * N)), data = new Uint8Array(N * N * 4);
    for (let k = 0; k < N * N; k++) {
      const qx = Math.round((THREE.MathUtils.clamp(sx[k] * gain / SL, -1, 1) * 0.5 + 0.5) * 255);
      const qz = Math.round((THREE.MathUtils.clamp(sz[k] * gain / SL, -1, 1) * 0.5 + 0.5) * 255);
      const ex = qx / 255 * 2 - 1, ez = qz / 255 * 2 - 1; // square the STORED slope so mip 0 has zero variance
      data[k * 4] = qx; data[k * 4 + 1] = qz; data[k * 4 + 2] = Math.round(ex * ex * 255); data[k * 4 + 3] = Math.round(ez * ez * 255);
    }
    const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = MAX_ANISO; t.needsUpdate = true; return t;
  }
  const chopTex = bakeChop(PHONE ? 32 : 48);
  const seaMat = landShader(new THREE.MeshStandardMaterial({ color: 0x30566c, roughness: 0.09, metalness: 0, envMapIntensity: 0.7, transparent: true }), "sea", 1);
  // its own env map, so envMapIntensity above applies (three r170 swaps in scene.environmentIntensity when envMap is null)
  seaMat.envMap = scene.environment;
  {
    const base = seaMat.onBeforeCompile;
    seaMat.onBeforeCompile = (sh) => {
      base(sh);
      sh.uniforms.uShore = { value: shoreTex };
      sh.uniforms.uShoreBox = { value: new THREE.Vector4(C.xmin, C.xmax, C.ymin, C.ymax) };
      sh.uniforms.uDepth = { value: depthTex };
      sh.uniforms.uHasDepth = { value: depthTex ? 1 : 0 };
      sh.uniforms.uChop = { value: chopTex };
      sh.uniforms.uKelp = { value: C.kelp && shoreTex ? 0.8 : 0 }; // November canopy is thinner than the summer flight's
      sh.fragmentShader = sh.fragmentShader
        .replace("uniform float uGreen;", `uniform float uGreen;
          uniform sampler2D uShore; uniform vec4 uShoreBox; uniform sampler2D uDepth; uniform float uHasDepth; uniform sampler2D uChop; uniform float uKelp;
          // one long swell train: slope along d, deep-water speed; fades out (into roughness) before crests get under ~3 px apart
          vec2 swellSlope(vec2 p, float t, vec2 d, float k, float ak, float fp, inout float lost) {
            float keep = 1.0 - smoothstep(0.12, 0.35, fp * k * 0.15915);
            lost += 0.5 * ak * ak * (1.0 - keep * keep);
            return d * (ak * keep * cos(k * dot(p, d) - sqrt(9.81 * k) * t));
          }
          // baked chop: slope, and the slope variance its mip level averaged away
          vec3 chopAt(vec2 uv) {
            vec4 c = texture2D(uChop, uv);
            vec2 m = (c.rg * 2.0 - 1.0) * 0.32;
            return vec3(m, max((c.b + c.a) * 0.1024 - dot(m, m) - 0.0004, 0.0));
          }`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
          roughnessFactor = mix(0.42, roughnessFactor, openW); // a river is murky and moving: no mirror
          roughnessFactor *= 1.0 - 0.5 * slick;              // glassy slicks
          roughnessFactor = mix(roughnessFactor, 0.34, kelp); // the kelp canopy is matte
          roughnessFactor = mix(roughnessFactor, 0.85, clamp(foam * openW * 1.5, 0.0, 1.0)); // foam is matte: no sky mirror, no glints`)
        .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replaceAll("directLight.visible && receiveShadow )", "directLight.visible && receiveShadow && seaShade )"))
        .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
          material.specularColor = vec3(0.02); // water (IOR 1.33); MeshStandard's built-in F0 of 0.04 is glass`)
        .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
          // sky light reaches the water once, through the hemisphere light (as on the land), not again as blue IBL irradiance
          iblIrradiance = vec3(0.0);
          // the sky in the water, a little hazier than the clear sky above; grey in the beyond (sepia) stop
          radiance = mix(vec3(dot(radiance, vec3(0.2126, 0.7152, 0.0722))), radiance, 0.75 * (1.0 - uBeyond));
          radiance *= mix(0.3, 1.0, openW); // a narrow river mirrors its wooded banks, not open sky`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          {
            float dist = length(vWPos - cameraPosition);
            vec2 p = vWPos.xz;
            float fp = max(length(dFdx(p)), length(dFdy(p)));
            float lost = 0.0;
            vec2 g = swellSlope(p, uTime, vec2(0.9397, 0.3420), 0.0349, 0.05, fp, lost)   // from 290 deg, 180 m
                   + swellSlope(p, uTime, vec2(0.8988, 0.4384), 0.0449, 0.04, fp, lost)   // from 296 deg, 140 m
                   + swellSlope(p, uTime, vec2(0.8480, 0.5299), 0.0571, 0.03, fp, lost);  // from 302 deg, 110 m
            vec3 c1 = chopAt(p / 41.0 - fract(vec2(0.3536) * uTime / 41.0));
            vec2 p2 = vec2(0.8192 * p.x - 0.5736 * p.y, 0.5736 * p.x + 0.8192 * p.y);
            vec3 c2 = chopAt(p2 / 13.0 - fract(vec2(0.6364) * uTime / 13.0));
            vec2 p3 = vec2(0.6428 * p.x + 0.7660 * p.y, -0.7660 * p.x + 0.6428 * p.y);
            vec3 c3 = chopAt(p3 / 97.0 - fract(vec2(0.25) * uTime / 97.0));
            g += c1.xy + 0.7 * vec2(0.8192 * c2.x + 0.5736 * c2.y, -0.5736 * c2.x + 0.8192 * c2.y)
                       + 0.8 * vec2(0.6428 * c3.x - 0.7660 * c3.y, 0.7660 * c3.x + 0.6428 * c3.y);
            float calm = mix(0.18, 1.0, openW); // rivers and lagoons lie calm
            g *= calm;
            float damp = (1.0 - 0.7 * slick) * (1.0 - 0.6 * kelp); // surface films and the kelp canopy flatten the ripples
            g *= damp;
            vec3 wn = normalize(vec3(-g.x, 1.0, -g.y));
            normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
            // what the pixel can't resolve (swell, chop and normal change across it) becomes roughness: specular AA
            vec3 ndx = dFdx(wn), ndy = dFdy(wn);
            float a2 = roughnessFactor * roughnessFactor;
            a2 = a2 * a2 + (lost + c1.z + 0.49 * c2.z + 0.64 * c3.z) * calm * calm * damp * damp + min(0.5 * (dot(ndx, ndx) + dot(ndy, ndy)), 0.18);
            roughnessFactor = max(sqrt(sqrt(a2)), mix(0.12, 0.35, smoothstep(150.0, 6000.0, dist)) * (1.0 - 0.5 * slick));
          }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          // distance to the shore: shallow water goes turquoise, and surf rolls in toward the beach
          vec2 suv = vec2((vWPos.x - uShoreBox.x) / (uShoreBox.y - uShoreBox.x), (-vWPos.z - uShoreBox.z) / (uShoreBox.w - uShoreBox.z));
          float inBox = step(0.0, suv.x) * step(suv.x, 1.0) * step(0.0, suv.y) * step(suv.y, 1.0);
          vec3 shoreS = texture2D(uShore, clamp(suv, 0.0, 1.0)).rgb; // R distance to land, G swell exposure, B kelp
          float sd = mix(600.0, shoreS.r * 600.0, inBox);
          bool seaShade = inBox < 0.5 || sd > 0.5; // only water takes the sun's shadow map (wharf, bridges)
          float expo = shoreS.g * inBox; // open to the swell: ~1 off the points, ~0 in the coves (tools/shore_expo.py)
          float sdW = fwidth(sd);        // metres per pixel across the shore (main scope: derivatives need every pixel)
          // open sea or a river? Look about 120 m around: a river or lagoon is narrow, so the water never gets far from a bank
          float openW = 1.0;
          {
            vec2 cs = clamp(suv, 0.0, 1.0), o1 = vec2(0.0075, 0.0), o2 = vec2(0.0, 0.0075), o3 = vec2(0.0053, 0.0053), o4 = vec2(0.0053, -0.0053);
            float m = max(max(max(texture2D(uShore, cs + o1).r, texture2D(uShore, cs - o1).r), max(texture2D(uShore, cs + o2).r, texture2D(uShore, cs - o2).r)),
                          max(max(texture2D(uShore, cs + o3).r, texture2D(uShore, cs - o3).r), max(texture2D(uShore, cs + o4).r, texture2D(uShore, cs - o4).r)));
            openW = mix(1.0, smoothstep(0.07, 0.25, m), inBox);
          }
          // wind slicks: long glassy bands lying along the NW wind (surface films damp the ripples); they meander and change slowly
          vec2 xzw = vec2(vWPos.x + vWPos.z, vWPos.z - vWPos.x) * 0.70711; // x: along the wind (NW to SE), y: across it
          ${PHONE ? "" : "xzw.y += 450.0 * vnoise(vec3(xzw * vec2(0.00025, 0.0012), 2.3));"}
          float slick = smoothstep(0.58, 0.72, vnoise(vec3(xzw * vec2(0.0004, 0.003), uTime * 0.004))) * openW;
          // broad patches in the water's own colour: upwelling, plankton, the river plume
          diffuseColor.rgb *= mix(0.9, 1.1, vnoise(vec3(vWPos.xz * 0.00025, 3.7)));
          // depth in metres from the sea-floor model (sqrt-encoded 0..60 m); without it, fall back to distance from shore
          float dv = texture2D(uDepth, clamp(suv, 0.0, 1.0)).r;
          float depth = uHasDepth > 0.5 && inBox > 0.5 ? dv * dv * 60.0 : sd * 0.06;
          // water colour with depth: sand showing through the first metre or two, green-teal shelf, slate-blue deep bay
          vec3 deepC = diffuseColor.rgb, shelfC = vec3(0.065, 0.135, 0.155), sandC = vec3(0.26, 0.31, 0.26);
          vec3 wc = mix(shelfC, deepC, smoothstep(4.0, 26.0, depth));
          wc = mix(sandC, wc, smoothstep(0.4, 2.8, depth));
          diffuseColor.rgb = mix(diffuseColor.rgb, wc, inBox * openW);
          // kelp canopy (tools/kelp_mask.py, from the County photo): dark, matte, broken-edged beds off the rocky points
          float kelp = 0.0;
          if (uKelp > 0.0 && inBox > 0.5 && shoreS.b > 0.004) {
            float kn = vnoise(vec3(vWPos.xz * 0.11, 3.1)) * 0.6 + vnoise(vec3(vWPos.xz * 0.37, 7.7)) * 0.4;
            kelp = smoothstep(0.25, 0.65, shoreS.b + (kn - 0.5) * 0.45) * uKelp * openW;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.024, 0.027, 0.014), kelp);
          }
          // surf: waves break where the real bottom is shallow for the local swell (deeper off exposed points), in sets,
          // as broken bores moving IN toward the shore, with water churned white against exposed rock
          float foam = 0.0;
          if (sd < 400.0 && openW > 0.01) {
            float wn = vnoise(vec3(vWPos.xz * 0.06, uTime * 0.25));
            float setN = smoothstep(0.35, 0.75, vnoise(vec3(vWPos.xz * 0.012, uTime * 0.05)));
            float zoneW = mix(20.0, 65.0, expo), hb = mix(1.2, 3.8, expo);
            float zone = (uHasDepth > 0.5 && inBox > 0.5) ? 1.0 - smoothstep(hb, hb * 1.3 + wn, depth)
                                                          : 1.0 - smoothstep(zoneW * 0.5, zoneW, sd + wn * 12.0);
            // broken waves 60 m apart in ~14 s sets, moving in at ~4.4 m/s: dense at the front, thinning 10-20 m behind it
            float ph = (sd * 0.105 + uTime * 0.46) / 6.2832 + wn * 0.1;
            float u = fract(ph);
            float boreC = smoothstep(0.0, max(sdW * 0.025, 0.02), u) * exp(-u * 5.0) * mix(0.5, 1.0, setN) * zone;
            float churn = (1.0 - smoothstep(0.0, mix(5.0, 30.0, expo) + wn * 6.0, sd)) * mix(0.55, 0.95, setN) * mix(0.45, 1.0, expo);
            float cover = max(boreC * 1.25 * mix(0.3, 1.0, expo), churn);
            // streaks along the shore that churn as they come in, plus fine bubbles that drop out once a pixel is wider than they are
            float fine = mix(0.5, vnoise(vec3(mat2(0.8, -0.6, 0.6, 0.8) * vWPos.xz * 0.9, uTime * 0.6)), 1.0 - smoothstep(0.35, 0.9, sdW));
            float tex = vnoise(vec3(vWPos.xz * 0.12, (sd + uTime * 2.0) * 0.45)) * 0.65 + fine * 0.35;
            foam = max(smoothstep(1.0 - cover, 1.1 - cover, tex), churn * 0.3 * smoothstep(0.3, 0.7, tex));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.2, 0.19), zone * expo * 0.3 * openW); // milky aerated water at exposed breaks
          }
          foam *= 1.0 - 0.7 * kelp;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.93), foam * openW);
          // river and lagoon water: still, dark and green-brown with what it carries, no surf
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.085, 0.05), (1.0 - openW) * 0.85); // olive runoff`);
    };
    const b1 = seaMat.onBeforeCompile;
    seaMat.onBeforeCompile = (sh) => { b1(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", `#include <opaque_fragment>
      // rivers, lagoons and the harbour: the County photo of the real water shows through; the surface only adds the sky
      // it reflects at this angle (Fresnel), moved by the calm ripples
      {
        float nw = 1.0 - smoothstep(0.2, 0.6, openW);
        if (nw > 0.001) {
          float Fw = 0.02 + 0.98 * pow(1.0 - saturate(dot(normal, geometryViewDir)), 5.0);
          #ifdef USE_ENVMAP
            vec3 skyW = getIBLRadiance(geometryViewDir, normal, 0.12);
          #else
            vec3 skyW = vec3(0.35, 0.45, 0.6);
          #endif
          gl_FragColor = mix(gl_FragColor, vec4(skyW, Fw * (1.0 - uBeyond) * (1.0 - k)), nw);
        }
      }`); };
    seaMat.customProgramCacheKey = () => "sea-waves-sh";
  }
  // The sea goes only where it can show. Under dry land it ran its whole wave shader for nothing.
  function seaGeometry() {
    const P = [], I = [], PAD = 4; // PAD: overlaps hide T-junction cracks where cell sizes change
    const quad = (x0, y0, x1, y1) => { // map metres (y north) -> world (x, 0, -y), facing up
      const b = P.length / 3;
      P.push(x0, 0, -y1, x0, 0, -y0, x1, 0, -y1, x1, 0, -y0);
      I.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    };
    // cells of a grid holding any height sample under `wet` (model metres), grown by one cell (bilinear reaches across)
    const wetCells = (gx0, gy1, cs, nx, ny, wet, grids) => {
      const low = new Uint8Array(nx * ny), out = new Uint8Array(nx * ny);
      for (const [h, cols, rows, xmin, xmax, ymin, ymax] of grids) {
        const cw = (xmax - xmin) / cols, ch = (ymax - ymin) / rows;
        for (let r = 0; r < rows; r++) {
          const j = Math.floor((gy1 - (ymax - (r + 0.5) * ch)) / cs);
          if (j < 0 || j >= ny) continue;
          for (let c = 0; c < cols; c++) {
            if (h[r * cols + c] >= wet) continue;
            const i = Math.floor((xmin + (c + 0.5) * cw - gx0) / cs);
            if (i >= 0 && i < nx) low[j * nx + i] = 1;
          }
        }
      }
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (low[j * nx + i])
        for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1); b++)
          for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1); a++) out[b * nx + a] = 1;
      return out;
    };
    const CS = 125, OS = 1000; // 125 m = the ring's level-7 tile
    const nx = (C.xmax - C.xmin) / CS, ny = (C.ymax - C.ymin) / CS, mx = (O.xmax - O.xmin) / OS, my = (O.ymax - O.ymin) / OS;
    const whole = (v) => Math.abs(v - Math.round(v)) < 1e-6;
    if (![nx, ny, mx, my, (C.xmin - O.xmin) / OS, (C.xmax - O.xmin) / OS, (O.ymax - C.ymax) / OS, (O.ymax - C.ymin) / OS].every(whole)) return null;
    // 1) the 16 km ring: drawn RING_DROP under its model, 2 m of slack
    const ring = [[ctxH, C.cols, C.rows, C.xmin, C.xmax, C.ymin, C.ymax]];
    if (fineH) ring.push([fineH, FINE.cols, FINE.rows, FINE.xmin, FINE.xmax, FINE.ymin, FINE.ymax]);
    const inner = wetCells(C.xmin, C.ymax, CS, nx, ny, SEA_Y + RING_DROP + 2, ring);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
      if (inner[j * nx + i]) quad(C.xmin + i * CS, C.ymax - (j + 1) * CS, C.xmin + (i + 1) * CS, C.ymax - j * CS);
    // 2) the outer ring (drawn 3 m under its model) in 1 km cells, leaving out the 16 km ring
    const outer = wetCells(O.xmin, O.ymax, OS, mx, my, SEA_Y + 3 + 2, [[outerH, O.cols, O.rows, O.xmin, O.xmax, O.ymin, O.ymax]]);
    for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
      const x0 = O.xmin + i * OS, y1 = O.ymax - j * OS, cx = x0 + OS / 2, cy = y1 - OS / 2;
      if (cx > C.xmin && cx < C.xmax && cy > C.ymin && cy < C.ymax) continue;
      if (outer[j * mx + i]) quad(x0 - PAD, y1 - OS - PAD, x0 + OS + PAD, y1 + PAD);
    }
    // 3) open water past the outer ring, out to the horizon
    const R = 300000;
    quad(-R, -R, R, O.ymin + PAD); quad(-R, O.ymax - PAD, R, R);
    quad(-R, O.ymin, O.xmin + PAD, O.ymax); quad(O.xmax - PAD, O.ymin, R, O.ymax);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    const nrm = new Float32Array(P.length); for (let k = 1; k < nrm.length; k += 3) nrm[k] = 1;
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    g.setIndex(I);
    return g;
  }
  const seaGeo = seaGeometry();
  const sea = new THREE.Mesh(seaGeo || new THREE.CircleGeometry(300000, 128).rotateX(-Math.PI / 2), seaMat);
  sea.name = "sea"; sea.userData.cells = !!seaGeo;
  sea.position.y = SEA_Y; // no rotation: the geometry is built lying flat
  sea.receiveShadow = !PHONE; // the wharf and bridges shade the water (the shader gates it to water pixels)
  scene.add(sea);
}

// ---------------------------------------------------------------- buildings: photo roofs, shaded walls
setLoading("Placing buildings");
const roofPages = await Promise.all((S.roofAtlas || []).map((f) => takeTex(DV("data/" + f)).then((t) => {
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = MAX_ANISO; return t;
})));
// parapets: a low wall round a flat roof, set 0.3 m in from the edge (neighbours' parapets never share a plane)
function insetRing(P, d) { // P: CCW Vector2 ring, map coords
  const n = P.length, out = [];
  for (let k = 0; k < n; k++) {
    const a = P[(k + n - 1) % n], p = P[k], c = P[(k + 1) % n];
    const l1 = Math.hypot(p.x - a.x, p.y - a.y) || 1, l2 = Math.hypot(c.x - p.x, c.y - p.y) || 1;
    const n1x = -(p.y - a.y) / l1, n1y = (p.x - a.x) / l1, n2x = -(c.y - p.y) / l2, n2y = (c.x - p.x) / l2;
    const sc = d / Math.max(1 + n1x * n2x + n1y * n2y, 0.35); // mitre, capped
    out.push(new THREE.Vector2(p.x + (n1x + n2x) * sc, p.y + (n1y + n2y) * sc));
  }
  return out;
}
// both faces (walls are one-sided); aH.x = -1 so the facade shader paints them plain; out = { p, c, s, b, h }
function parapetQuads(ring, y0, y1, tone, seed, base, out) {
  const q = insetRing(ring, 0.3), n = q.length;
  for (let k = 0; k < n; k++) {
    const a = q[k], c = q[(k + 1) % n];
    if (Math.hypot(c.x - a.x, c.y - a.y) < 0.05) continue;
    const A0 = [a.x, y0, -a.y, 0.8], C0 = [c.x, y0, -c.y, 0.8], C1 = [c.x, y1, -c.y, 1], A1 = [a.x, y1, -a.y, 1];
    for (const v of [A0, C0, C1, A0, C1, A1, A0, C1, C0, A0, A1, C1]) {
      out.p.push(v[0], v[1], v[2]); out.c.push(tone.r * v[3], tone.g * v[3], tone.b * v[3]);
      out.s.push(seed); out.b.push(base); out.h.push(-1, 20);
    }
  }
}
function sliceGroup(geo, gi) {
  const grp = geo.groups[gi], out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geo.attributes)) {
    out.setAttribute(name, new THREE.BufferAttribute(attr.array.slice(grp.start * attr.itemSize, (grp.start + grp.count) * attr.itemSize), attr.itemSize));
  }
  return out;
}
const roofGeos = (S.roofAtlas || []).map(() => []), wallGeos = [], plainRoofs = [], farmWalls = [];
// the Farm's own structures, drawn as what they are (OpenStreetMap types, see tools/building_kinds.py)
const hoopSkins = [], hoopRibs = [], posts = [], ghs = [], glassGeos = [];
function axisOf(r) {
  let cx = 0, cy = 0; for (const [x, y] of r) { cx += x; cy += y; } cx /= r.length; cy /= r.length;
  let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of r) { sxx += (x - cx) ** 2; syy += (y - cy) ** 2; sxy += (x - cx) * (y - cy); }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), ax = Math.cos(th), ay = Math.sin(th);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, y] of r) { const u = (x - cx) * ax + (y - cy) * ay, v = -(x - cx) * ay + (y - cy) * ax; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { cx: cx + ax * uc - ay * vc, cy: cy + ay * uc + ax * vc, ax, ay, L: u1 - u0, W: v1 - v0 };
}
function hoopHouse(b, minG) {
  // a hoop house: white plastic stretched over steel hoops, running the long way of the footprint
  const o = axisOf(b.r);
  const W = Math.min(o.W, 12), L = o.L, H = THREE.MathUtils.clamp(W * 0.48, 2.4, 4.3), seg = 16;
  const P = (u, v, y) => [o.cx + o.ax * u - o.ay * v, minG - 0.2 + y, -(o.cy + o.ay * u + o.ax * v)];
  const arc = (t) => [Math.cos(Math.PI * t) * W / 2, Math.sin(Math.PI * t) * H];
  const pos = [];
  for (let i = 0; i < seg; i++) {
    const [v0, y0] = arc(i / seg), [v1, y1] = arc((i + 1) / seg);
    const a = P(-L / 2, v0, y0), b2 = P(L / 2, v0, y0), c = P(L / 2, v1, y1), d = P(-L / 2, v1, y1);
    pos.push(...a, ...b2, ...c, ...a, ...c, ...d);
    for (const e of [-L / 2, L / 2]) pos.push(...P(e, 0, 0), ...P(e, v0, y0), ...P(e, v1, y1)); // end walls
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  hoopSkins.push(g);
  const n = Math.max(2, Math.round(L / 1.8));
  for (let k = 0; k <= n; k++) {
    const u = -L / 2 + (L * k) / n, pts = [];
    for (let i = 0; i <= 12; i++) { const [v, y] = arc(i / 12); pts.push(new THREE.Vector3(...P(u, v * 1.01, y * 1.01))); }
    hoopRibs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.04, 4, false));
  }
}
// a pitched roof over a footprint, read from the aerial photo (tools/roof_shapes.py): kind 1 = gable, 2 = hip.
// The ridge runs at angle ra (radians from east); the roof rises rr metres from the eaves at eaveY. The photo is laid
// on it from straight above, as it was taken, so the ridge line in the photo lands on the 3D ridge. Gable ends come
// back as wall triangles. Eaves overhang the walls a little, as real ones do.
function pitchedRoof(ring, ra, rr, kind, eaveY, uvOf) {
  const rx = Math.cos(ra), ry = Math.sin(ra);
  let cx = 0, cy = 0;
  for (const [x, y] of ring) { cx += x; cy += y; }
  cx /= ring.length; cy /= ring.length;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, y] of ring) {
    const u = (x - cx) * rx + (y - cy) * ry, v = -(x - cx) * ry + (y - cy) * rx;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2, hl = (u1 - u0) / 2, hw = Math.max(0.5, (v1 - v0) / 2), ov = 0.4;
  // a point in roof coordinates (u along the ridge, v across it) -> [world x, y, z, map x, map y]
  const P = (u, v, yy) => { const x = cx + rx * (uc + u) - ry * (vc + v), y = cy + ry * (uc + u) + rx * (vc + v); return [x, yy, -y, x, y]; };
  const top = eaveY + rr, eo = eaveY - (ov * rr) / hw;
  const pos = [], uv = [], gpos = [];
  const tri = (a, b, c, out, list, withUV) => {
    // wind each triangle to face out (up for roof planes, along the ridge for gable ends)
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) [b, c] = [c, b];
    for (const q of [a, b, c]) { list.push(q[0], q[1], q[2]); if (withUV) { const t = uvOf(q[3], q[4]); uv.push(t[0], t[1]); } }
  };
  const face = (pts) => { for (let i = 1; i < pts.length - 1; i++) tri(pts[0], pts[i], pts[i + 1], [0, 1, 0], pos, true); };
  const L = hl + ov, Wd = hw + ov;
  if (kind === 1) {
    face([P(-L, Wd, eo), P(L, Wd, eo), P(L, 0, top), P(-L, 0, top)]);
    face([P(L, -Wd, eo), P(-L, -Wd, eo), P(-L, 0, top), P(L, 0, top)]);
    for (const sgn of [-1, 1]) tri(P(sgn * hl, -hw, eaveY), P(sgn * hl, hw, eaveY), P(sgn * hl, 0, top), [sgn * rx, 0, -sgn * ry], gpos, false);
  } else {
    const ri = Math.max(0, L - Wd);
    face([P(-L, Wd, eo), P(L, Wd, eo), P(ri, 0, top), P(-ri, 0, top)]);
    face([P(L, -Wd, eo), P(-L, -Wd, eo), P(-ri, 0, top), P(ri, 0, top)]);
    face([P(L, Wd, eo), P(L, -Wd, eo), P(ri, 0, top)]);
    face([P(-L, -Wd, eo), P(-L, Wd, eo), P(-ri, 0, top)]);
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  roof.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  roof.computeVertexNormals();
  let gable = null;
  if (gpos.length) {
    gable = new THREE.BufferGeometry();
    gable.setAttribute("position", new THREE.Float32BufferAttribute(gpos, 3));
    gable.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((gpos.length / 3) * 2), 2));
    gable.computeVertexNormals();
  }
  return { roof, gable };
}
for (const b of S.buildings) {
  if (b.r.length < 3) continue;
  let minG = Infinity, sumG = 0;
  for (const [x, y] of b.r) { const g0 = groundAt(x, y); minG = Math.min(minG, g0); sumG += g0; }
  if (b.k === "gh") { b._minG = minG; ghs.push(b); continue; }
  // the roof stands its real height above the footprint's mean ground, so on a slope the uphill wall isn't buried
  // an open shade roof is a canopy on posts, a few metres up, whatever height the footprint data gave it
  const h = b.k === "roof" ? Math.min(b.h + 1.5, 6.5) + (sumG / b.r.length - minG) : b.h + 1.5 + (sumG / b.r.length - minG);
  const bb = b.bb, a = b.a;
  const uvGen = {
    generateTopUV(geometry, verts, iA, iB, iC) {
      return [iA, iB, iC].map((i) => {
        const x = verts[i * 3], y = verts[i * 3 + 1];
        if (!a || !bb) return new THREE.Vector2(0, 0);
        const u = a[1] + ((x - bb[0]) / (bb[2] - bb[0])) * (a[3] - a[1]);
        const vv = a[2] + ((y - bb[1]) / (bb[3] - bb[1])) * (a[4] - a[2]);
        return new THREE.Vector2(u, vv);
      });
    },
    generateSideWallUV() { return [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()]; },
  };
  const shape = new THREE.Shape(b.r.map(([x, y]) => new THREE.Vector2(x, y)));
  const open = b.k === "roof";
  const pitched = !open && b.rk && a && bb && roofGeos[a[0]];
  const rr = pitched ? Math.min(b.rr, Math.max(0.8, h - 3.4)) : 0;
  b._top = open || pitched ? null : minG - 1 + h; // the drawn flat roof, for rooftop greenhouses
  let g = new THREE.ExtrudeGeometry(shape, { depth: open ? 0.3 : h - rr, bevelEnabled: false, UVGenerator: uvGen });
  g.rotateX(-Math.PI / 2);
  g.translate(0, open ? minG - 1 + h - 0.3 : minG - 1, 0);
  if (open) {
    // an open shade structure: the roof stands on posts, and you can see under it
    const ring = b.r;
    for (let i = 0; i < ring.length; i++) {
      const [x0, y0] = ring[i], [x1, y1] = ring[(i + 1) % ring.length], len = Math.hypot(x1 - x0, y1 - y0), m = Math.max(1, Math.round(len / 4.5));
      for (let k = 0; k < m; k++) { const t = k / m, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; posts.push([x, y, groundAt(x, y), minG - 1 + h - 0.3]); }
    }
  }
  g = g.index ? g.toNonIndexed() : g;
  g.computeVertexNormals();
  let roof = sliceGroup(g, 0), wall = sliceGroup(g, 1);
  const nSide = wall.attributes.position.count; // the extruded sides; gables come after
  if (pitched) {
    const pr = pitchedRoof(b.r, b.ra, rr, b.rk, minG - 1 + h - rr,
      (x, y) => [a[1] + ((x - bb[0]) / (bb[2] - bb[0])) * (a[3] - a[1]), a[2] + ((y - bb[1]) / (bb[3] - bb[1])) * (a[4] - a[2])]);
    roof.dispose(); roof = pr.roof;
    if (pr.gable) { const w2 = mergeGeometries([wall, pr.gable]); wall.dispose(); pr.gable.dispose(); wall = w2; }
  }
  // walls: a light concrete tone, darker toward the ground (soft contact shadow)
  const tone = b.k === "farm" ? new THREE.Color(0x8a7660).lerp(new THREE.Color(b.c ? `rgb(${b.c[0]},${b.c[1]},${b.c[2]})` : 0x8a7660), 0.25)
    : b.c ? new THREE.Color().setRGB(b.c[0] / 255, b.c[1] / 255, b.c[2] / 255, THREE.SRGBColorSpace).lerp(new THREE.Color(0xc9c2b5), 0.72) : new THREE.Color(0xc9c2b5);
  const wp = wall.attributes.position, col = new Float32Array(wp.count * 3), ah = new Float32Array(wp.count * 2);
  const wallTop = minG - 1 + h - rr;
  for (let k = 0; k < wp.count; k++) {
    // farm siding keeps its darker foot; other walls get theirs in the facade shader, from the ground at each corner
    const f = THREE.MathUtils.clamp((wp.getY(k) - (minG - 1)) / Math.max(4, h), 0, 1);
    const s = b.k === "farm" ? 0.5 + 0.5 * Math.sqrt(f) : 1;
    col[k * 3] = tone.r * s; col[k * 3 + 1] = tone.g * s; col[k * 3 + 2] = tone.b * s;
    const y = wp.getY(k);
    ah[k * 2] = k < nSide ? wallTop - y : -1; ah[k * 2 + 1] = y - groundAt(wp.getX(k), -wp.getZ(k));
  }
  wall.setAttribute("color", new THREE.BufferAttribute(col, 3));
  wall.setAttribute("aH", new THREE.BufferAttribute(ah, 2));
  wall.setAttribute("aSeed", new THREE.BufferAttribute(new Float32Array(wp.count).fill(0.05 + 0.9 * hash01(b.r[0][0] * 0.37, b.r[0][1] * 0.53)), 1));
  wall.setAttribute("aBase", new THREE.BufferAttribute(new Float32Array(wp.count).fill(sumG / b.r.length), 1));
  if (b.k === "farm") farmWalls.push(wall); else wallGeos.push(wall);
  if (!open && !pitched && b.k !== "farm" && b.h >= 4) {
    let ring = b.r.map(([x, y]) => new THREE.Vector2(x, y));
    if (THREE.ShapeUtils.isClockWise(ring)) ring = ring.reverse();
    if (THREE.ShapeUtils.area(ring) >= 80) {
      const o = { p: [], c: [], s: [], b: [], h: [] }, roofY = minG - 1 + h;
      parapetQuads(ring, roofY - 0.1, roofY + THREE.MathUtils.clamp(0.08 * b.h + 0.3, 0.6, 1.1), tone, wall.attributes.aSeed.getX(0), sumG / b.r.length, o);
      const pg = new THREE.BufferGeometry(); // exactly the walls' attributes, or the merge fails
      pg.setAttribute("position", new THREE.Float32BufferAttribute(o.p, 3));
      pg.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((o.p.length / 3) * 2), 2));
      pg.setAttribute("color", new THREE.Float32BufferAttribute(o.c, 3));
      pg.setAttribute("aSeed", new THREE.Float32BufferAttribute(o.s, 1));
      pg.setAttribute("aBase", new THREE.Float32BufferAttribute(o.b, 1));
      pg.setAttribute("aH", new THREE.Float32BufferAttribute(o.h, 2));
      pg.computeVertexNormals();
      wallGeos.push(pg);
    }
  }
  if (a && roofGeos[a[0]]) roofGeos[a[0]].push(roof); else plainRoofs.push(roof);
  g.dispose();
}
// OSM puts glasshouses on the roofs of Thimann, Sinsheimer and ISB. One that stands inside a flat-roofed building sits on
// that roof as drawn; the rest are the Farm's hoop houses on the ground.
for (const b of ghs) {
  let cx = 0, cy = 0;
  for (const [x, y] of b.r) { cx += x; cy += y; }
  cx /= b.r.length; cy /= b.r.length;
  const host = S.buildings.find((o) => o !== b && o._top != null && inRing(cx, cy, o.r));
  if (!host) { hoopHouse(b, b._minG); continue; }
  const wallH = 2.4, rise = 1.0;
  const ext = new THREE.ExtrudeGeometry(new THREE.Shape(b.r.map(([x, y]) => new THREE.Vector2(x, y))), { depth: wallH + 0.05, bevelEnabled: false });
  ext.rotateX(-Math.PI / 2);
  ext.translate(0, host._top - 0.05, 0);
  const sides = sliceGroup(ext.index ? ext.toNonIndexed() : ext, 1); // side walls only: no floor fighting the roof photo
  sides.computeVertexNormals();
  glassGeos.push(sides);
  ext.dispose();
  const o = axisOf(b.r);
  const pr = pitchedRoof(b.r, Math.atan2(o.ay, o.ax), rise, 1, host._top + wallH, () => [0, 0]);
  glassGeos.push(pr.roof);
  if (pr.gable) glassGeos.push(pr.gable); // closes both gable ends
}
function addWindows(mat, key) {
  // every building its own facade: window rhythm (grid, ribbon or tall slits), sky-reflecting glass with frames,
  // some blinds drawn, concrete panel joints, rain streaks and a darker base
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    base(sh);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aSeed;\nvarying float vSeed;\nattribute float aBase;\nvarying float vBase;\nattribute vec2 aH;\nvarying vec2 vH;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSeed = aSeed;\nvBase = aBase;\nvH = aH;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying float vSeed;
varying float vBase;
varying vec2 vH;
// share of a pixel footprint [x - w/2, x + w/2] (period 1) that falls inside [a, b]: an antialiased stripe
float pulse(float x, float w, float a, float b) {
  w = max(w, 1e-3);
  float f = fract(x), x0 = f - 0.5 * w, x1 = f + 0.5 * w;
  return clamp(((floor(x1) - floor(x0)) * (b - a) + clamp(fract(x1), a, b) - clamp(fract(x0), a, b)) / w, 0.0, 1.0);
}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      {
        // vH.x: metres below this wall's top (-1 on gables: no openings); vH.y: metres above the ground at that corner.
        // Floors count from the building's own ground (vBase), the ground floor is taller, nothing opens below the ground
        // or into the eave band; fine stripes fade to their average once they're under a pixel (no moire when orbiting)
        vec3 wn = normalize(vWNrm);
        float yb = vWPos.y - vBase;
        float house = step(vSeed, -0.001), sv = abs(vSeed), sd = fract(sv);
        float shop = (1.0 - house) * step(0.5, floor(sv));
        float along = abs(wn.x) > abs(wn.z) ? vWPos.z : vWPos.x;
        float floorH = house > 0.5 ? mix(2.8, 3.1, fract(sd * 7.3)) : mix(3.4, 4.1, fract(sd * 7.3));
        float bay = house > 0.5 ? mix(3.4, 5.6, fract(sd * 13.7)) : mix(2.1, 3.6, fract(sd * 13.7));
        float kind = house > 0.5 ? 0.2 : fract(sd * 3.1);   // < .45 grid, < .75 ribbon, else tall slits
        float wx = house > 0.5 ? mix(0.24, 0.4, fract(sd * 5.9)) : kind < 0.45 ? mix(0.5, 0.72, fract(sd * 5.9)) : kind < 0.75 ? 0.92 : 0.26;
        float wy0 = house > 0.5 ? 0.3 : kind < 0.75 ? 0.32 : 0.16, wy1 = house > 0.5 ? 0.74 : kind < 0.75 ? 0.8 : 0.88;
        float GF = house > 0.5 ? floorH : mix(4.2, 4.9, fract(sd * 5.1));
        float fyr = yb < GF ? yb / GF : 1.0 + (yb - GF) / floorH;
        float gfRow = step(0.0, fyr) * (1.0 - step(1.0, fyr)), sf = shop * gfRow;
        wx = mix(wx, 0.92, sf); wy0 = mix(wy0, 0.05, sf); wy1 = mix(wy1, 0.72, sf);
        float rowH = mix(floorH, GF, gfRow), u = along / bay, fy = fract(fyr);
        vec2 cell = vec2(floor(u), floor(fyr));
        float fu = fwidth(u), fv = fwidth(fyr);
        float fadeU = smoothstep(0.5, 1.0, fu), fadeV = smoothstep(0.5, 1.0, fv), fadeC = max(fadeU, fadeV);
        float m = step(mix(0.9, 0.3, house), vH.x - (wy1 - fy) * rowH) * step(0.0, vH.x) * smoothstep(0.2, 0.7, vH.y);
        m *= mix(1.0, mix(step(0.3, hash3(vec3(cell, sd * 31.0))), 0.7, fadeC), house);
        float fr = 0.06 / bay;
        float xo = mix(pulse(u, fu, 0.5 - 0.5 * wx, 0.5 + 0.5 * wx), wx, fadeU);
        float xi = mix(pulse(u, fu, 0.5 - 0.5 * wx + fr, 0.5 + 0.5 * wx - fr), wx - 2.0 * fr, fadeU);
        float yo = mix(pulse(fyr, fv, wy0, wy1), wy1 - wy0, fadeV);
        float yi = mix(pulse(fyr, fv, wy0 + 0.035, wy1 - 0.035), wy1 - wy0 - 0.07, fadeV);
        float outer = xo * yo * m, glassA = xi * yi * m, frameA = max(outer - glassA, 0.0);
        float joint = mix(pulse(fyr, fv, 0.008, 0.032), 0.024, fadeV) + mix(pulse(u, fu, 0.492, 0.508), 0.016, fadeU) * step(0.75, kind);
        float streak = mix(vnoise(vec3(along * 1.7, vWPos.y * 0.12, sd * 9.0)), 0.5, smoothstep(0.3, 0.8, fwidth(along * 1.7)));
        float sill = step(fy, wy0) * smoothstep(wy0 - 0.25, wy0, fy) * (1.0 - smoothstep(0.05, 0.2, fv));
        float lap = mix(smoothstep(0.78, 1.0, fract(vWPos.y / 0.21)), 0.11, smoothstep(0.2, 0.5, fwidth(vWPos.y / 0.21)));
        diffuseColor.rgb *= (1.0 - 0.1 * joint) * mix(0.9, 1.04, streak) * (1.0 - 0.08 * sill) * (1.0 - 0.07 * lap * step(0.5, fract(sd * 17.0)) * house);
        diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 1.6, vH.y)) * mix(0.9, 1.0, smoothstep(0.0, 6.0, vH.y)); // splash and contact shade at the foot
        float cw = max(fwidth(vH.x), 1e-3);
        diffuseColor.rgb *= 1.0 + 0.1 * (1.0 - house) * clamp((0.25 - vH.x) / cw + 0.5, 0.0, 1.0) * clamp(vH.x / cw + 0.5, 0.0, 1.0); // a lit coping line
        vec3 v = normalize(cameraPosition - vWPos);
        float fres = pow(1.0 - max(dot(wn, v), 0.0), 3.0);
        vec3 sky = mix(vec3(0.42, 0.52, 0.62), vec3(0.75, 0.8, 0.86), mix(smoothstep(0.3, 0.9, clamp(fy, wy0, wy1)), 0.6, fadeV));
        vec3 glass = mix(vec3(0.05, 0.065, 0.08) * mix(1.0, 0.6, sf), sky, (0.18 + 0.7 * fres) * mix(1.0, 0.7, sf));
        float blinds = mix(step(0.78, hash3(vec3(cell, sd * 91.0))), 0.22, fadeC) * (1.0 - sf);
        glass = mix(glass, vec3(0.62, 0.6, 0.55), blinds * 0.75 * mix(smoothstep(0.45, 0.95, fy), 0.5, fadeV));
        vec3 wall = diffuseColor.rgb, frameC = mix(wall, vec3(0.86, 0.86, 0.84) * wall * 1.6, 0.6);
        diffuseColor.rgb = wall * (1.0 - outer) + frameC * frameA + mix(wall, glass, 0.92) * glassA;
        float h4 = fract(sd * 23.0);
        vec3 aw = h4 < 0.25 ? vec3(0.32, 0.05, 0.04) : h4 < 0.5 ? vec3(0.05, 0.14, 0.09) : h4 < 0.75 ? vec3(0.04, 0.07, 0.17) : vec3(0.42, 0.36, 0.27);
        diffuseColor.rgb = mix(diffuseColor.rgb, aw, 0.85 * mix(pulse(fyr, fv, 0.76, 0.9), 0.14, fadeV) * sf * step(0.0, vH.x)); // shop awnings
      }`);
  };
  mat.customProgramCacheKey = () => key + "-facades";
  return mat;
}
const wallMat = addWindows(landShader(lam({ vertexColors: true }), "walls", 1), "walls-windows");
const roofMats = roofPages.map((t) => landShader(lam({ map: t }), "roofs", 1, 0, { leak: 0.4, photo: 1 }));
const plainRoofMat = landShader(lam({ color: 0x9a948a }), "roofsPlain", 1);
const buildingMats = [wallMat, ...roofMats, plainRoofMat];
const buildingGroup = new THREE.Group();
const addMerged = (list, mat) => {
  if (!list.length) return;
  const m = new THREE.Mesh(mergeGeometries(list), mat);
  m.castShadow = m.receiveShadow = !PHONE;
  buildingGroup.add(m);
  list.forEach((g) => g.dispose());
};
addMerged(wallGeos, wallMat);
{
  // farm buildings and sheds: weathered board-and-batten siding, a door, no office windows
  const farmMat = landShader(lam({ vertexColors: true }), "farmWalls", 1);
  const b0 = farmMat.onBeforeCompile;
  farmMat.onBeforeCompile = (sh) => { b0(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      vec3 wn = normalize(vWNrm);
      float along = abs(wn.x) > abs(wn.z) ? vWPos.z : vWPos.x;
      float batten = 1.0 - smoothstep(0.0, 0.035, abs(fract(along / 0.32) - 0.5) - 0.44);
      batten = mix(batten, 0.91, smoothstep(0.15, 0.4, fwidth(along / 0.32))); // under a pixel: its average, no moire
      float grain = vnoise(vec3(along * 3.0, vWPos.y * 0.4, 0.0)) * 0.5 + vnoise(vec3(along * 0.7, vWPos.y * 2.0, 1.0)) * 0.5;
      diffuseColor.rgb *= mix(0.86, 1.08, grain) * mix(1.0, 0.72, batten);`); };
  farmMat.customProgramCacheKey = () => "farmWalls-boards";
  addMerged(farmWalls, farmMat);
  if (hoopSkins.length) {
    const skin = landShader(lam({ color: 0xf4f4ee, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }), "hoopSkin", 1);
    const m = new THREE.Mesh(mergeGeometries(hoopSkins), skin);
    m.renderOrder = 3; m.castShadow = !PHONE; m.receiveShadow = !PHONE;
    buildingGroup.add(m);
    addMerged(hoopRibs, landShader(lam({ color: 0x8d9094 }), "hoopRibs", 1));
  }
  if (glassGeos.length) {
    const glass = landShader(lam({ color: 0xe3ecee, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }), "glassHouse", 1);
    const g0 = glass.onBeforeCompile;
    glass.onBeforeCompile = (sh) => { g0(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      {
        // sky sheen at grazing angles; glazing bars every 0.6 m, faded out before they shimmer
        vec3 gn = normalize(vWNrm);
        float ga = abs(gn.x) > abs(gn.z) ? vWPos.z : vWPos.x;
        float gfr = pow(1.0 - abs(dot(gn, normalize(cameraPosition - vWPos))), 3.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.8, 0.86), gfr * 0.45);
        float bar = smoothstep(0.0, 0.03, abs(fract(ga / 0.6) - 0.5) - 0.44) * (1.0 - smoothstep(40.0, 150.0, distance(cameraPosition, vWPos)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.64, 0.66), bar);
        diffuseColor.a = mix(diffuseColor.a, 0.92, bar);
      }`); };
    glass.customProgramCacheKey = () => "glassHouse-bars";
    const parts = glassGeos.map((g) => { const n = g.index ? g.toNonIndexed() : g; if (n.attributes.uv) n.deleteAttribute("uv"); if (!n.attributes.normal) n.computeVertexNormals(); return n; });
    const gm = new THREE.Mesh(mergeGeometries(parts), glass);
    gm.renderOrder = 3; // after roads (1) and fences (2), like the hoop skins
    gm.castShadow = false; // the roof photo already holds the real greenhouse shadows
    gm.receiveShadow = !PHONE;
    buildingGroup.add(gm);
    glassGeos.forEach((g) => g.dispose());
    buildingMats.push(glass); // warms with its host when the Campus layer is on
  }
  if (posts.length) {
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), landShader(lam({ color: 0x5f554a }), "posts", 1), posts.length);
    posts.forEach(([x, y, g0, top], k) => { TM.compose(TP.set(x, g0 - 0.2, -y), TQ.identity(), TS.set(0.16, top - g0 + 0.2, 0.16)); pm.setMatrixAt(k, TM); });
    pm.castShadow = !PHONE; pm.receiveShadow = !PHONE; pm.computeBoundingSphere();
    buildingGroup.add(pm);
  }
}
roofGeos.forEach((list, k) => addMerged(list, roofMats[k]));
addMerged(plainRoofs, plainRoofMat);
scene.add(buildingGroup);

// ---------------------------------------------------------------- roads and paths (OpenStreetMap), crisp up close
// Below its pixels the aerial photo smears roads into grey; up close these ribbons take over: asphalt with aggregate and a
// dashed centre line, pale concrete walkways, compacted-dirt farm tracks. They fade out with distance, so the stop views
// keep the photo, and they take the 3D trees' shadows.
// A bridge's own OSM way is drawn as its deck (buildStructures): don't also drape it down the ravine under it.
const ON_BRIDGE = new Set();
{
  const SJ = await STRUCT_JSON;
  const len = (l) => { let s = 0; for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); return s; };
  const segD = (q, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = THREE.MathUtils.clamp(((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(q[0] - a[0] - dx * t, q[1] - a[1] - dy * t); };
  const on = (q, l) => { for (let i = 0; i < l.length - 1; i++) if (segD(q, l[i], l[i + 1]) < 2) return true; return false; };
  // only bridges buildStructures actually draws (2+ points, 6 m or longer) on the campus model
  const br = ((SJ && SJ.bridges) || []).filter((b) => b.l.length >= 2 && len(b.l) >= 6 && b.l.some(([x, y]) => inMain(x, y)));
  for (const p of S.paths) if (br.some((b) => p.p.every((q) => on(q, b.l)))) ON_BRIDGE.add(p);
}
{
  const KINDS = {
    road: { w: 6.4, step: 3, lift: 0.18, col: 0x97948a },
    foot: { w: 1.9, step: 2, lift: 0.14, col: 0xb3aa9a },
    track: { w: 3.2, step: 3, lift: 0.14, col: 0xb8a076 }, // pale, dry, packed farm dirt
  };
  for (const [kind, K] of Object.entries(KINDS)) {
    const pos = [], rib = [], idx = [], nrm = [], fol = [];
    for (const path of S.paths) {
      if (path.c !== kind || path.p.length < 2 || ON_BRIDGE.has(path)) continue;
      // resample the line every few metres so the ribbon follows the ground
      const pts = [];
      for (let i = 0; i < path.p.length - 1; i++) {
        const [x0, y0] = path.p[i], [x1, y1] = path.p[i + 1], len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / K.step));
        for (let k = 0; k < n; k++) pts.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
      }
      pts.push(path.p[path.p.length - 1]);
      let along = 0, base = pos.length / 3;
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i], [xa, ya] = pts[Math.max(0, i - 1)], [xb, yb] = pts[Math.min(pts.length - 1, i + 1)];
        let tx = xb - xa, ty = yb - ya; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        if (i) along += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
        for (const s of [-1, 1]) {
          const px = x - ty * s * K.w / 2, py = y + tx * s * K.w / 2;
          pos.push(px, groundY(px, py) + K.lift, -py);
          rib.push(s < 0 ? 0 : 1, along);
          const nn = heightNormal(groundY, px, py); nrm.push(nn.x, nn.y, nn.z); // the ground's own light and relief
          fol.push(inMain(px, py) ? Math.max(0, surfAt(px, py) - groundAt(px, py)) : 0, 0); // canopy over it, for the shade under trees
        }
        if (i) { const a = base + (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } // facing up
      }
    }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("aRib", new THREE.Float32BufferAttribute(rib, 2));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute("aFol", new THREE.Float32BufferAttribute(fol, 2));
    g.setIndex(idx);
    const m = landShader(lam({ color: K.col, transparent: true, depthWrite: false, side: THREE.DoubleSide }), "rib-" + kind, 0, 0);
    const b0 = m.onBeforeCompile;
    m.onBeforeCompile = (sh) => {
      b0(sh);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec2 aRib;\nvarying vec2 vRib;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRib = aRib;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vRib;")
        .replace("#include <color_fragment>\n", `#include <color_fragment>
        {
          float a = vRib.x, d = vRib.y;
          float fpr = length(fwidth(vWPos));
          float agg = mix(0.5, vnoise(vWPos * 9.0), 1.0 - smoothstep(0.028, 0.056, fpr)) * 0.5
                    + mix(0.5, vnoise(vWPos * 31.0), 1.0 - smoothstep(0.008, 0.016, fpr)) * 0.3
                    + vnoise(vWPos * 1.3) * 0.2;
          diffuseColor.rgb *= mix(0.84, 1.1, agg);
          ${kind === "road" ? `
          // patches, wheel-worn lanes and a dashed centre line
          diffuseColor.rgb *= mix(1.0, 0.86, smoothstep(0.55, 0.75, vnoise(vec3(vWPos.xz * 0.12, 3.0))));
          diffuseColor.rgb *= 1.0 - 0.05 * (1.0 - smoothstep(0.0, 0.1, abs(abs(a - 0.5) - 0.24)));
          float cl = (1.0 - smoothstep(0.006, 0.014, abs(a - 0.5))) * step(fract(d / 9.0), 0.45);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.47, 0.09), cl * 0.9);` : kind === "foot" ? `
          // expansion joints across the walk
          diffuseColor.rgb *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.03, abs(fract(d / 1.6) - 0.5) - 0.47));` : `
          // two wheel ruts with grass between
          float rut = 1.0 - smoothstep(0.06, 0.16, abs(abs(a - 0.5) - 0.24));
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.92, vec3(0.42, 0.46, 0.28), (1.0 - rut) * (1.0 - smoothstep(0.0, 0.08, abs(a - 0.5))) * 0.25);`}
          float edge = smoothstep(0.0, 0.07, a) * (1.0 - smoothstep(0.93, 1.0, a));
          vec2 fxr = dFdx(vWPos.xz), fyr = dFdy(vWPos.xz);
          float near = 1.0 - smoothstep(0.09, 0.15, min(length(fxr), length(fyr))); // once the 12.8 cm photo is sharper than a screen pixel, show the photo's own roads
          diffuseColor.a = edge * near;
        }
`);
    };
    const key = m.customProgramCacheKey();
    m.customProgramCacheKey = () => key + "|rib";
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = !PHONE;
    mesh.renderOrder = 1;
    scene.add(mesh);
  }
}

// ---------------------------------------------------------------- grass: 3D tufts near the camera, where the photo shows grass
// Built in 40 m cells only around where you're looking up close, and released behind you. Not under trees or roofs
// (canopy surface), not in the crop beds, not on roads and paths. Colour from the photo under each tuft.
const GRASS = { cells: new Map(), size: 40, pix: null, pw: 0, ph: 0, road: null, mat: null, geo: null, building: false };
(async () => {
  try {
    const bmp = await createImageBitmap(baseFile, { resizeWidth: 1050, resizeHeight: 1300 });
    const [c, g] = makeCanvas(1050, 1300); g.drawImage(bmp, 0, 0); bmp.close?.();
    GRASS.pix = g.getImageData(0, 0, 1050, 1300).data; GRASS.pw = 1050; GRASS.ph = 1300;
  } catch { GRASS.pix = null; } // grass is a close-up extra; without the photo sample it simply doesn't grow
  // where roads and paths run (1 m grid), so tufts stay off them
  const W = Math.ceil(E.xmax - E.xmin), H = Math.ceil(E.ymax - E.ymin), road = new Uint8Array(W * H);
  const half = { road: 3.6, foot: 1.2, track: 2 };
  for (const path of S.paths) {
    const r = half[path.c] || 1.2;
    for (let i = 0; i < path.p.length - 1; i++) {
      const [x0, y0] = path.p[i], [x1, y1] = path.p[i + 1], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
      for (let k = 0; k <= n; k++) {
        const x = x0 + ((x1 - x0) * k) / Math.max(1, n), y = y0 + ((y1 - y0) * k) / Math.max(1, n);
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
          const cx = Math.floor(x + dx - E.xmin), cy = Math.floor(y + dy - E.ymin);
          if (cx >= 0 && cy >= 0 && cx < W && cy < H) road[cy * W + cx] = 1;
        }
      }
    }
  }
  // and none where a crop plant stands (1 m around each)
  if (cropBytes) for (let i = 0; i < S.crops.count; i++) {
    const o = i * 12, x = ((cropBytes[o] << 8) | cropBytes[o + 1]) * 0.05, y = ((cropBytes[o + 2] << 8) | cropBytes[o + 3]) * 0.05;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const cx = Math.floor(x + dx), cy = Math.floor(y + dy);
      if (cx >= 0 && cy >= 0 && cx < W && cy < H) road[cy * W + cx] = 1;
    }
  }
  GRASS.road = road; GRASS.rw = W;
  const B = cardBuilder();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5;
    B.quad([-cx, 0, -cz], [cx, 0, cz], [cx, 1, cz], [-cx, 1, -cz], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1]);
  }
  GRASS.geo = B.build();
  GRASS.mat = twoSided(treeShader(lam({ map: cropLeafTex("grain"), side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true }), "grassTufts"));
})();
// grass thins with distance instead of stopping at 40 m squares: full density within GRASS_NEAR, then (near/d)^2 of the
// tufts (shuffled, so it thins evenly), the rest widened to keep the turf's tone; each cell grows in and shrinks out
const GRASS_NEAR = PHONE ? 35 : 45;
function grassLodMat(u) { // u.value = (tufts in the cell, grow 0..1, unused); GRASS.mat stays an unrendered template
  const base = GRASS.mat, mat = base.clone();
  mat.onBeforeCompile = (sh) => {
    base.onBeforeCompile(sh);
    sh.uniforms.uGL = u;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uGL;")
      .replace("#include <project_vertex>", `#ifdef USE_INSTANCING
      {
        vec3 gp = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
        float gKeep = min(1.0, pow(${GRASS_NEAR.toFixed(1)} / max(distance(gp, cameraPosition), 1.0), 2.0));
        float gRank = (float(gl_InstanceID) + 0.5) / uGL.x;
        transformed *= smoothstep(gRank, gRank + 0.08, gKeep * uGL.y);
        transformed.xz *= min(1.5, inversesqrt(max(gKeep, 0.01)));
      }
      #endif
      #include <project_vertex>`);
  };
  mat.customProgramCacheKey = () => base.customProgramCacheKey() + "|glod";
  return mat;
}
function buildGrassCell(ci, cj) {
  const S0 = GRASS.size, step = PHONE ? 0.9 : 0.42, recs = [];
  for (let y = cj * S0; y < (cj + 1) * S0; y += step) for (let x = ci * S0; x < (ci + 1) * S0; x += step) {
    const jx = x + (hash01(x, y) - 0.5) * step, jy = y + (hash01(y + 3, x) - 0.5) * step;
    if (!inMain(jx, jy)) continue;
    const g0 = groundAt(jx, jy);
    if (surfAt(jx, jy) - g0 > 1.2) continue; // under a crown or a roof
    const rx = Math.floor(jx - E.xmin), ry = Math.floor(jy - E.ymin);
    if (GRASS.road[ry * GRASS.rw + rx]) continue;
    const px = Math.floor(((jx - E.xmin) / (E.xmax - E.xmin)) * GRASS.pw), py = Math.floor(((E.ymax - jy) / (E.ymax - E.ymin)) * GRASS.ph);
    const o = (py * GRASS.pw + px) * 4, r = GRASS.pix[o], gg = GRASS.pix[o + 1], b = GRASS.pix[o + 2];
    // grassy ground in the photo: not grey pavement, not bare dark soil, not white roofs
    const lum = (r + gg + b) / 3, sat = Math.max(r, gg, b) - Math.min(r, gg, b);
    // dry summer grass is brighter than tilled soil, green grass is greener than it
    const gr = gg / Math.max(1, r);
    if (sat < 18 || lum > 215 || b > gg || !(gr > 0.95 || (lum > 90 && gr > 0.82))) continue;
    // dry summer grass in the photo is shown in its green season on the land (FRAME_GLSL): tufts take the same grade
    const L0 = (0.2126 * r + 0.7152 * gg + 0.0722 * b) / 255, dry = THREE.MathUtils.smoothstep(1.02 - gr, 0, 0.14);
    const f = THREE.MathUtils.lerp(0.62, 0.9, THREE.MathUtils.smoothstep(gr, 0.85, 1.1)) * 255;
    const lr = L0 * 0.62 * f * 0.6 + r * 0.8 * 0.4, lg = L0 * 1.06 * f * 0.6 + gg * 0.97 * 0.4, lb = L0 * 0.46 * f * 0.6 + b * 0.72 * 0.4;
    recs.push([jx, jy, g0, r + (lr - r) * Math.max(dry, 0.5), gg + (lg - gg) * Math.max(dry, 0.5), b + (lb - b) * Math.max(dry, 0.5)]);
  }
  // shuffle (a local LCG, not rnd()), so a drawn prefix thins the cell evenly; note the cell's highest ground
  let sd = (Math.imul(ci, 73856093) ^ Math.imul(cj, 19349663)) >>> 0, gmax = -Infinity;
  for (let i = recs.length - 1; i > 0; i--) { sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0; const j = Math.floor((sd / 4294967296) * (i + 1)); const t = recs[i]; recs[i] = recs[j]; recs[j] = t; }
  for (const r of recs) gmax = Math.max(gmax, r[2]);
  if (!recs.length) return new THREE.Group();
  const u = { value: new THREE.Vector3(recs.length, REDUCED ? 1 : 0, 0) };
  const im = new THREE.InstancedMesh(GRASS.geo, grassLodMat(u), recs.length);
  im.userData = { u, n: recs.length, gmax, ci, cj }; im.count = 0;
  const C = new THREE.Color();
  recs.forEach(([x, y, g0, r, gg, b], k) => {
    const h = hash01(x * 1.7, y * 2.3), s = 0.5 + 0.45 * h;
    TQ.setFromAxisAngle(UPY, h * 6.283);
    TM.compose(TP.set(x, g0 - 0.03, -y), TQ, TS.set(s, 0.2 + 0.32 * hash01(y, x) * hash01(x + 1, y), s));
    im.setMatrixAt(k, TM);
    // upright blades catch less sun than the ground and darken toward their base: lift them so the turf reads as one surface
    C.setRGB(r / 255, gg / 255, b / 255, THREE.SRGBColorSpace).multiplyScalar(1.3 + 0.35 * hash01(y * 3.1, x));
    im.setColorAt(k, C);
  });
  im.castShadow = false; im.receiveShadow = !PHONE;
  im.computeBoundingSphere();
  const grp = new THREE.Group(); grp.add(im);
  return grp;
}
function updateGrass() {
  if (!GRASS.pix || !GRASS.geo) return;
  const t = controls.target, h = camera.position.y - groundAt(camera.position.x, -camera.position.z), dist = camera.position.distanceTo(t);
  const build = h < 110 && dist < 160, hold = h < 140 && dist < 200; // hysteresis: built below 110/160, kept until 140/200
  const R = PHONE ? 1 : 2, ci0 = Math.floor(t.x / GRASS.size), cj0 = Math.floor(-t.z / GRASS.size), want = new Set();
  if (build) for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) want.add((ci0 + di) + "," + (cj0 + dj));
  for (const [k, g] of GRASS.cells) g.userData.goal = want.has(k) || (hold && !build && g.userData.goal) ? 1 : 0;
  if (!build) return;
  const missing = [...want].filter((k) => !GRASS.cells.has(k)).map((k) => k.split(",").map(Number))
    .sort((a, b) => (a[0] - ci0) ** 2 + (a[1] - cj0) ** 2 - (b[0] - ci0) ** 2 - (b[1] - cj0) ** 2);
  if (missing.length) { // nearest cell first; one new cell per update keeps the frame rate steady
    const [ci, cj] = missing[0], g = buildGrassCell(ci, cj);
    g.userData.goal = 1; scene.add(g); GRASS.cells.set(ci + "," + cj, g);
  }
}
function stepGrass(dt) {
  const cp = camera.position, S0 = GRASS.size;
  for (const [k, g] of GRASS.cells) {
    const im = g.children[0], goal = g.userData.goal;
    if (!im) { if (!goal) { scene.remove(g); GRASS.cells.delete(k); } continue; }
    const d = im.userData, u = d.u.value;
    u.y = REDUCED ? goal : goal ? Math.min(1, u.y + dt / 0.6) : Math.max(0, u.y - dt / 0.4); // grow in 0.6 s, shrink out 0.4 s
    if (!goal && u.y === 0) { scene.remove(g); im.dispose(); GRASS.cells.delete(k); continue; } // the shared program stays
    // the cell's nearest point (no tuft is closer), so the drawn prefix covers every tuft the shader keeps
    const dx = Math.max(d.ci * S0 - cp.x, 0, cp.x - (d.ci + 1) * S0);
    const dz = Math.max(-(d.cj + 1) * S0 - cp.z, 0, cp.z + d.cj * S0), dy = Math.max(0, cp.y - d.gmax);
    const keep = Math.min(1, (GRASS_NEAR / Math.max(1, Math.hypot(dx, dy, dz))) ** 2) * u.y;
    im.count = Math.min(d.n, Math.ceil(d.n * (keep + 0.1)));
  }
}

// ---------------------------------------------------------------- the Produce Pop-Up on Quarry Plaza (Wednesdays), as in my November 4 clips:
// white canopy tents in a row on the plaza, tables with red cloths, crates of produce, and the sign
const POPUP = (() => {
  const [sx, sy] = S.sites.selib;
  const x0 = sx + 16, y0 = sy - 36; // the brick plaza just south of the Science & Engineering Library (the site marker sits on its roof)
  const g = new THREE.Group();
  const M = (c) => landShader(lam({ color: c }), "popup" + c.toString(16), 1);
  const white = M(0xf3f3f0), frame = M(0x9a9da2), cloth = M(0xa8282a), wood = M(0x8a6b4a), board = M(0x2f3a2c);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const add = (geo, mat, x, y, z, sx_, sy_, sz, ry = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx_, sy_, sz); m.rotation.y = ry;
    m.castShadow = m.receiveShadow = !PHONE; g.add(m); return m;
  };
  const roof = new THREE.ConeGeometry(Math.SQRT2 * 1.55, 0.75, 4, 1, true); roof.rotateY(Math.PI / 4);
  const produce = [[0.2, 0.33, 0.24], [0.86, 0.45, 0.08], [0.62, 0.09, 0.07], [0.55, 0.75, 0.3], [0.48, 0.2, 0.42], [0.9, 0.78, 0.25]];
  const fruitG = new THREE.IcosahedronGeometry(1, 1);
  const pieces = [];
  for (let k = 0; k < 3; k++) {
    const cx = x0, cy = y0 - k * 3.1, gy = groundAt(cx, cy);
    const X = cx, Z = -cy;
    // canopy: peaked white top, a skirt around the edge, four legs
    add(roof, white, X, gy + 2.45 + 0.375, Z, 1, 1, 1);
    for (const [dx, dz, w, d] of [[0, -1.5, 3.05, 0.03], [0, 1.5, 3.05, 0.03], [-1.5, 0, 0.03, 3.05], [1.5, 0, 0.03, 3.05]]) add(box, white, X + dx, gy + 2.32, Z + dz, w, 0.26, d);
    for (const [dx, dz] of [[-1.48, -1.48], [1.48, -1.48], [-1.48, 1.48], [1.48, 1.48]]) add(box, frame, X + dx, gy + 1.2, Z + dz, 0.035, 2.4, 0.035);
    // table with a red cloth, crates on top
    add(box, cloth, X - 0.55, gy + 0.38, Z, 0.78, 0.76, 2.4); // tables along the west edge, facing the walkway
    for (let c = 0; c < 4; c++) {
      const cz = Z - 0.9 + c * 0.6, col = produce[(k * 4 + c) % produce.length];
      add(box, wood, X - 0.55, gy + 0.84, cz, 0.5, 0.14, 0.42);
      for (let p = 0; p < 9; p++) pieces.push([X - 0.7 + (p % 3) * 0.15, gy + 0.93 + (p > 5 ? 0.05 : 0), cz - 0.14 + Math.floor(p / 3) * 0.14, col]);
    }
  }
  // the produce itself, heaped in the crates
  const im = new THREE.InstancedMesh(fruitG, landShader(lam({}), "popupProduce", 1), pieces.length);
  const c3 = new THREE.Color();
  pieces.forEach(([x, y, z, col], k) => {
    TM.compose(TP.set(x + (hash01(x, k) - 0.5) * 0.04, y, z), TQ.identity(), TS.setScalar(0.065 + hash01(k, z) * 0.02));
    im.setMatrixAt(k, TM); im.setColorAt(k, c3.setRGB(col[0], col[1], col[2], THREE.SRGBColorSpace));
  });
  im.castShadow = !PHONE; g.add(im);
  // the sign out front: "Affordable organic produce from the UCSC Student Farm"
  {
    const [c, ctx] = makeCanvas(256, 384);
    ctx.fillStyle = "#f4f1e8"; ctx.fillRect(0, 0, 256, 384);
    ctx.fillStyle = "#3d6b35"; ctx.fillRect(0, 0, 256, 92);
    ctx.fillStyle = "#fff"; ctx.font = "bold 34px Georgia, serif"; ctx.textAlign = "center"; ctx.fillText("Produce", 128, 44); ctx.fillText("Pop-Up", 128, 82);
    ctx.fillStyle = "#2b2b2b"; ctx.font = "26px Georgia, serif";
    ["Affordable", "organic produce", "from the UCSC", "Student Farm"].forEach((t, i) => ctx.fillText(t, 128, 150 + i * 44));
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = MAX_ANISO;
    const face = landShader(lam({ map: tex }), "popupSign", 1);
    const sx2 = x0 - 2.2, sy2 = y0 + 1.4, gy = groundAt(sx2, sy2);
    for (const s of [-1, 1]) {
      const m = add(new THREE.PlaneGeometry(1, 1), face, sx2 + s * 0.14, gy + 0.5, -sy2, 0.6, 0.9, 1, s > 0 ? Math.PI / 2 : -Math.PI / 2);
      m.rotation.z = s * 0.16;
    }
    add(box, board, sx2, gy + 0.03, -sy2, 0.36, 0.06, 0.62);
  }
  scene.add(g);
  return { group: g, spot: [x0 - 0.5, y0 - 3.1] };
})();

// ---------------------------------------------------------------- structures: the wharf, jetties, bridges and fences (OpenStreetMap)
// Piers stand on pilings at the height of the street they leave from (floating harbour docks sit just above the water);
// buildings on a pier stand on its deck. Bridges span from bank to bank instead of dipping into the creek, with a
// parapet and columns down to the ground. The Farm's deer fence and the campus walls stand along their lines.
const STRUCT = { piers: [] };
async function buildStructures() {
  const SJ = await STRUCT_JSON;
  if (!SJ) return;
  const gAt = (x, y) => groundY(x, y);
  const wood = landShader(lam({ color: 0xb0aea0 }), "pierDeck", 1); // the photo's sunlit deck, before the planks darken it
  {
    const b0 = wood.onBeforeCompile;
    wood.onBeforeCompile = (sh) => { b0(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      {
        // weathered planks, laid across the deck
        float pl = fract((vWPos.x * 0.6 + vWPos.z * 0.8) / 0.28);
        float grain = vnoise(vec3(vWPos.x * 0.9, vWPos.z * 0.9, 3.0)) * 0.6 + vnoise(vWPos * 3.1) * 0.4;
        diffuseColor.rgb *= mix(0.78, 1.08, grain) * (1.0 - 0.22 * mix(smoothstep(0.86, 1.0, pl), 0.07, smoothstep(0.2, 0.5, fwidth((vWPos.x * 0.6 + vWPos.z * 0.8) / 0.28))));
      }`); };
    wood.customProgramCacheKey = () => "pierDeck-planks";
  }
  const dark = landShader(lam({ color: 0x3e3832 }), "pierPiles", 1);
  const rock = landShader(lam({ color: 0x77736b }), "jettyRock", 1);
  {
    const b0 = rock.onBeforeCompile;
    rock.onBeforeCompile = (sh) => { b0(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      {
        float bl = vnoise(vWPos * 0.55) * 0.55 + vnoise(vWPos * 1.7) * 0.3 + vnoise(vWPos * 5.0) * 0.15;
        diffuseColor.rgb *= mix(0.45, 1.25, smoothstep(0.25, 0.75, bl));
        // wet, weedy band just above the waterline
        float wet = 1.0 - smoothstep(${(SEA_Y + 0.15).toFixed(2)}, ${(SEA_Y + 1.3).toFixed(2)}, vWPos.y);
        diffuseColor.rgb *= mix(1.0, 0.55, wet);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.86, 0.62), (1.0 - smoothstep(${SEA_Y.toFixed(2)}, ${(SEA_Y + 0.55).toFixed(2)}, vWPos.y)) * 0.7);
      }`); };
    rock.customProgramCacheKey = () => "jettyRock-boulders-wet";
  }
  const concrete = landShader(lam({ color: 0xb4afa6 }), "bridgeConcrete", 1);
  const asphalt = landShader(lam({ color: 0xa9a48f }), "bridgeAsphalt", 1); // the photo's median road deck
  const steel = landShader(lam({ color: 0x5a5148 }), "bridgeRail", 1);
  // footbridge railings: see-through steel (7 cm posts every 1.8 m, top/bottom rails, 2 cm pickets 11 cm apart) painted
  // into an alpha texture on one vertical quad per side, alpha-tested like the tree cards. One bay = 256 x 128 texels.
  const railTex = (() => {
    const TW = 256, TH = 128, d = new Uint8Array(TW * TH * 4);
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
      const post = x < 5 || x >= 251;                      // row 0 = deck level (DataTexture is not flipped)
      const top = y >= 122, bottom = y >= 11 && y < 16;
      const picket = y >= 16 && y < 122 && Math.abs(((x + 8) % 16) - 8) <= 1;
      const k = (y * TW + x) * 4;
      d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = post || top || bottom || picket ? 255 : 0;
    }
    const t = new THREE.DataTexture(d, TW, TH);
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
    t.anisotropy = MAX_ANISO; t.needsUpdate = true;
    return t;
  })();
  const footRail = landShader(lam({ color: 0x5a5148, map: railTex, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true }), "footRail", 1);
  const pickP = [], pickUV = [];
  // one-sided decks face up; the default shadow pass draws back faces only, which would leave them out of the shadow map
  for (const m of [wood, asphalt, concrete]) m.shadowSide = THREE.DoubleSide;
  const deckP = [], sideP = [], pileM = [], rockP = [], conP = [], asphP = [], railP = [], colM = [];
  const quad = (arr, a, b, c, d) => arr.push(...a, ...b, ...c, ...a, ...c, ...d);
  // a box between two points on the ground plane, width w, from y0 to y1 (both may vary along it)
  const slab = (arr, sideArr, p0, p1, w, top0, top1, th) => {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * w / 2, ny = dx / L * w / 2;
    const A = [p0[0] + nx, top0, -(p0[1] + ny)], B = [p1[0] + nx, top1, -(p1[1] + ny)], Cc = [p1[0] - nx, top1, -(p1[1] - ny)], D = [p0[0] - nx, top0, -(p0[1] - ny)];
    quad(arr, D, Cc, B, A);
    const lo = (q, t) => [q[0], q[1] - t, q[2]];
    quad(sideArr, A, B, lo(B, th), lo(A, th));
    quad(sideArr, Cc, D, lo(D, th), lo(Cc, th));
  };
  const inPoly = (x, y, ring) => inRing(x, y, ring);
  // piers: the wharf (all its pieces) shares one deck, level with the street it leaves from
  let wharfDeck = -Infinity;
  for (const p of SJ.piers || []) if (p.wharf) for (const [x, y] of (p.l || p.a)) { const g0 = gAt(x, y); if (g0 > 0.9) wharfDeck = Math.max(wharfDeck, g0); }
  if (!(wharfDeck > 2)) wharfDeck = 7;
  for (const p of SJ.piers || []) {
    const ring = p.a || null, line = p.l || null;
    const pts = ring || line;
    let land = -Infinity;
    for (const [x, y] of pts) { const g0 = gAt(x, y); if (g0 > 0.9) land = Math.max(land, g0); }
    let water = Infinity;
    for (const [x, y] of pts) water = Math.min(water, gAt(x, y));
    const deck = p.wharf ? wharfDeck : land > 2 ? land : Math.max(water, SEA_Y) + 0.45; // the street it leaves from, or a dock floating on the water
    if (line) STRUCT.piers.push({ line, w: p.w || 4, deck });
    if (ring) {
      // clockwise in map x/y, so the fascia quads face outward
      if (!THREE.ShapeUtils.isClockWise(ring.map(([x, y]) => new THREE.Vector2(x, y)))) ring.reverse();
      STRUCT.piers.push({ ring, deck });
      // earcut returns counter-clockwise triangles: in that order they face up once mapped to (x, deck, -y)
      for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(ring.map(([x, y]) => new THREE.Vector2(x, y)), [])) {
        for (const k of [i0, i1, i2]) deckP.push(ring[k][0], deck, -ring[k][1]);
        for (const k of [i0, i2, i1]) sideP.push(ring[k][0], deck - 0.8, -ring[k][1]); // underside, seen from the beach
      }
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        quad(sideP, [a[0], deck, -a[1]], [b[0], deck, -b[1]], [b[0], deck - 0.8, -b[1]], [a[0], deck - 0.8, -a[1]]);
      }
      // pilings in bents square to the deck's longest side, wherever it stands over water or sand
      let best = 0, cs = 1, sn = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (L > best) { best = L; cs = (b[0] - a[0]) / L; sn = (b[1] - a[1]) / L; }
      }
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const [x, y] of ring) { const u = x * cs + y * sn, v = y * cs - x * sn; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      if (deck > 2) for (let u = u0 + 2; u < u1; u += 4.5) for (let v = v0 + 1.5; v < v1; v += 4) {
        const x = u * cs - v * sn, y = u * sn + v * cs;
        if (!inPoly(x, y, ring) || gAt(x, y) > deck - 1.5) continue;
        pileM.push([x, y, Math.min(gAt(x, y), 0) - 3, deck - 0.6]);
      }
    } else {
      for (let i = 0; i < line.length - 1; i++) {
        slab(deckP, sideP, line[i], line[i + 1], p.w || 4, deck, deck, 0.6);
        const L = Math.hypot(line[i + 1][0] - line[i][0], line[i + 1][1] - line[i][1]);
        if (deck > 2) for (let t = 0; t < L; t += 4.5) {
          const x = line[i][0] + (line[i + 1][0] - line[i][0]) * t / L, y = line[i][1] + (line[i + 1][1] - line[i][1]) * t / L;
          if (gAt(x, y) < deck - 1.5) pileM.push([x, y, Math.min(gAt(x, y), 0) - 3, deck - 0.6]);
        }
      }
    }
  }
  // breakwaters and jetties: a ridge of rock along the line, crest a few metres above the sea
  for (const b of SJ.breaks || []) {
    for (let i = 0; i < b.l.length - 1; i++) {
      const p0 = b.l[i], p1 = b.l[i + 1], w = b.w || 8;
      const c0 = Math.max(3.6, gAt(...p0) + 0.5), c1 = Math.max(3.6, gAt(...p1) + 0.5);
      const dx = p1[0] - p0[0], dy = p1[1] - p0[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      const P = (q, off, y) => [q[0] + nx * off, y, -(q[1] + ny * off)];
      // a rounded mound: crest, two shoulders, the toe under water
      const prof = [[-w * 0.95, -2.5], [-w * 0.55, 0.55], [-w * 0.22, 0.95], [w * 0.22, 0.95], [w * 0.55, 0.55], [w * 0.95, -2.5]];
      for (let k = 0; k < prof.length - 1; k++) {
        const [o0, h0] = prof[k], [o1, h1] = prof[k + 1];
        quad(rockP, P(p0, o0, c0 * h0 + (h0 < 0 ? 0 : 0)), P(p1, o0, c1 * h0), P(p1, o1, c1 * h1), P(p0, o1, c0 * h1));
      }
    }
  }
  // bridges: whole decks (tools/bridge_decks.py chains each bridge's OSM pieces and folds its carriageways and sidewalks
  // into one deck with real edge widths), level from bank to bank and run on to meet the street, on columns or bents.
  // Road decks carry their own 0.24 m photo (lanes, cars) where it isn't hidden by trees; a soft shade lies under them.
  const decks = SJ.decks || (SJ.bridges || []).map((b) => ({ l: b.l, eL: b.w / 2, eR: b.w / 2, k: b.k, n: b.n, w: b.w }));
  const deckTex = await Promise.all((SJ.deckPages || []).map((f) => loadBitmapTex(DV("data/" + f)).catch(() => null)));
  for (const t of deckTex) if (t) { renderer.initTexture(t); t.image?.close?.(); }
  const photoTop = deckTex.map(() => ({ p: [], uv: [] })), shadeP = [];
  for (const d of decks) {
    // resample the centreline into pieces of at most 4 m
    let l = [];
    for (let i = 0; i < d.l.length - 1; i++) {
      const a = d.l[i], c = d.l[i + 1], n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 4));
      for (let k = 0; k < n; k++) l.push([a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n]);
    }
    l.push(d.l[d.l.length - 1]);
    if (l.length < 2) continue;
    // each end: the street level just beyond it; run the deck on while the ground is still below that (closes the notch)
    const hEnd = (p, u) => Math.max(gAt(p[0], p[1]), gAt(p[0] + u[0] * 3, p[1] + u[1] * 3), gAt(p[0] + u[0] * 6, p[1] + u[1] * 6)) + 0.35;
    const out = (p, q) => { const dx = p[0] - q[0], dy = p[1] - q[1], L = Math.hypot(dx, dy) || 1; return [dx / L, dy / L]; };
    const u0 = out(l[0], l[1]), u1 = out(l[l.length - 1], l[l.length - 2]);
    const h0 = hEnd(l[0], u0), h1 = hEnd(l[l.length - 1], u1);
    for (let s = 1; s <= 8 && gAt(l[0][0] + u0[0] * s, l[0][1] + u0[1] * s) < h0 - 0.55; s++) l.unshift([l[0][0] + u0[0], l[0][1] + u0[1]]);
    for (let s = 1; s <= 8; s++) { const e = l[l.length - 1], q = [e[0] + u1[0], e[1] + u1[1]]; if (gAt(q[0], q[1]) >= h1 - 0.55) break; l.push(q); }
    let total = 0; const cum = [0];
    for (let i = 1; i < l.length; i++) { total += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]); cum.push(total); }
    if (total < 6) continue;
    // per point: left normal, and the deck top (level-ish, never under the ground at either edge)
    const nrm = l.map((p, i) => { const a = l[Math.max(0, i - 1)], c = l[Math.min(l.length - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy) || 1; return [-dy / L, dx / L]; });
    const th = d.k === "foot" ? 0.5 : 1.3;
    const top = l.map((p, i) => {
      const n = nrm[i], gc = Math.max(gAt(p[0], p[1]), gAt(p[0] + n[0] * d.eL, p[1] + n[1] * d.eL), gAt(p[0] - n[0] * d.eR, p[1] - n[1] * d.eR));
      return Math.max(h0 + (h1 - h0) * (cum[i] / total), gc + 0.35);
    });
    let clear = 0; l.forEach((p, i) => { clear = Math.max(clear, top[i] - gAt(p[0], p[1])); });
    if (clear < th + 1) continue; // approach slabs and junction stubs: the road on the ground already shows them
    const E = (i, off) => [l[i][0] + nrm[i][0] * off, l[i][1] + nrm[i][1] * off];
    const topArr = d.k === "foot" ? conP : d.k === "rail" ? railP : asphP;
    for (let i = 0; i < l.length - 1; i++) {
      const A = E(i, d.eL), B = E(i + 1, d.eL), Cc = E(i + 1, -d.eR), D = E(i, -d.eR);
      const tA = top[i], tB = top[i + 1];
      const v = (q, y) => [q[0], y, -q[1]];
      quad(topArr, v(D, tA), v(Cc, tB), v(B, tB), v(A, tA));                  // deck top (same order as slab())
      quad(conP, v(A, tA), v(B, tB), v(B, tB - th), v(A, tA - th));           // sides
      quad(conP, v(Cc, tB), v(D, tA), v(D, tA - th), v(Cc, tB - th));
      quad(conP, v(D, tA - th), v(A, tA - th), v(B, tB - th), v(Cc, tB - th)); // underside
      // the deck's own photo, a hair above the solid top
      if (d.ph && deckTex[d.ph[0]]) {
        const P = photoTop[d.ph[0]], box = d.ph.slice(5, 9), uv = d.ph.slice(1, 5);
        const at = (q) => { const x = THREE.MathUtils.clamp(q[0], box[0], box[2]), y = THREE.MathUtils.clamp(q[1], box[1], box[3]); return [uv[0] + ((x - box[0]) / (box[2] - box[0])) * (uv[2] - uv[0]), uv[1] + ((y - box[1]) / (box[3] - box[1])) * (uv[3] - uv[1])]; };
        for (const [q, y] of [[D, tA], [Cc, tB], [B, tB], [D, tA], [B, tB], [A, tA]]) { P.p.push(q[0], y + 0.05, -q[1]); P.uv.push(...at(q)); }
      }
      // parapets or railings at both edges
      for (const off of [d.eL - 0.12, -(d.eR - 0.12)]) {
        const a = E(i, off), c = E(i + 1, off);
        if (d.k === "foot") {
          const u0_ = cum[i] / 1.8, u1_ = cum[i + 1] / 1.8;
          pickP.push(a[0], tA, -a[1], c[0], tB, -c[1], c[0], tB + 1.03, -c[1], a[0], tA, -a[1], c[0], tB + 1.03, -c[1], a[0], tA + 1.03, -a[1]);
          pickUV.push(u0_, 0, u1_, 0, u1_, 1, u0_, 0, u1_, 1, u0_, 1);
          slab(railP, railP, a, c, 0.07, tA + 1.1, tB + 1.1, 0.07);
        } else {
          const rh = d.k === "rail" ? 0.6 : 0.85;
          slab(conP, conP, a, c, 0.25, tA + rh, tB + rh, rh);
        }
      }
      // a soft shade on the river or ground under the deck
      const gA = gAt(l[i][0], l[i][1]), gB = gAt(l[i + 1][0], l[i + 1][1]);
      if (tA - th - gA > 1 && tB - th - gB > 1) {
        const SA = E(i, d.eL + 0.5), SB = E(i + 1, d.eL + 0.5), SC = E(i + 1, -(d.eR + 0.5)), SD = E(i, -(d.eR + 0.5));
        const yy = (q) => Math.max(gAt(q[0], q[1]), SEA_Y) + 0.3;
        quad(shadeP, [SD[0], yy(SD), -SD[1]], [SC[0], yy(SC), -SC[1]], [SB[0], yy(SB), -SB[1]], [SA[0], yy(SA), -SA[1]]);
      }
    }
    // end caps, down to the ground
    for (const [i, s0] of [[0, 1], [l.length - 1, -1]]) {
      const A = E(i, d.eL), D = E(i, -d.eR), g = gAt(l[i][0], l[i][1]) - 0.5, t = top[i];
      const cap = [[A[0], t, -A[1]], [D[0], t, -D[1]], [D[0], g, -D[1]], [A[0], g, -A[1]]];
      quad(conP, ...cap); quad(conP, cap[3], cap[2], cap[1], cap[0]); void s0;
    }
    // columns (one, or a bent across a wide road deck) where the deck stands well above the ground
    const wide = d.k === "road" && d.eL + d.eR > 12, nb = wide ? Math.max(2, Math.round((d.eL + d.eR) / 9)) : 1;
    for (let t = 14; t < total - 8; t += d.k === "rail" ? 9 : 26) {
      let i = 0; while (i < l.length - 2 && cum[i + 1] < t) i++;
      const f = (t - cum[i]) / Math.max(1e-6, cum[i + 1] - cum[i]);
      const cx = l[i][0] + (l[i + 1][0] - l[i][0]) * f, cy = l[i][1] + (l[i + 1][1] - l[i][1]) * f, n = nrm[i];
      const tt = top[i] + (top[i + 1] - top[i]) * f - th, steelLeg = d.k !== "road", mid = (d.eL - d.eR) / 2, span = (d.eL + d.eR) * 0.7;
      for (let k = 0; k < nb; k++) {
        const off = nb === 1 ? mid : mid - span / 2 + (span * k) / (nb - 1), x = cx + n[0] * off, y = cy + n[1] * off, gy = gAt(x, y);
        if (tt - gy > 2.5) colM.push([x, y, (gy > SEA_Y ? gy : SEA_Y - 1.1) - 1.5, tt, d.k === "rail" ? 0.5 : steelLeg ? 0.45 : wide ? 0.7 : Math.min(1.4, (d.eL + d.eR) * 0.12), steelLeg ? 1 : 0]);
      }
    }
  }
  photoTop.forEach((P, k) => {
    if (!P.p.length || !deckTex[k]) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P.p, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(P.uv, 2));
    g.computeVertexNormals();
    // the city's photo-roof program (no new shader)
    const m = new THREE.Mesh(g, landShader(lam({ map: deckTex[k], side: THREE.DoubleSide }), "cityRoofsPhoto", 1, 0, { leak: 0.4, photo: 1 }));
    m.receiveShadow = !PHONE;
    scene.add(m);
  });
  if (shadeP.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(shadeP, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, landShader(lam({ color: 0x1b1e17, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }), "bridgeShade", 1));
    m.renderOrder = 1;
    scene.add(m);
  }
  const add = (arr, mat, cast = true) => {
    if (!arr.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast && !PHONE; m.receiveShadow = !PHONE;
    scene.add(m);
  };
  add(deckP, wood); add(sideP, dark); add(rockP, rock); add(conP, concrete); add(asphP, asphalt); add(railP, steel);
  if (pickP.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pickP, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(pickUV, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, footRail);
    m.castShadow = false; m.receiveShadow = !PHONE; // pickets can't resolve in the shadow map; the cap rail casts
    scene.add(m);
  }
  const cols = [...pileM.map(([x, y, b0, t]) => [x, y, b0, t, 0.22, 2]), ...colM];
  if (cols.length) {
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0); // caps are never seen
    // columns get their own concrete: the decks' double-sided shadow setting would need an extra depth shader here
    const colConcrete = landShader(lam({ color: 0xb4afa6 }), "bridgeConcrete", 1);
    for (const [kind, mat] of [[2, dark], [0, colConcrete], [1, steel]]) {
      const list = cols.filter((c) => c[5] === kind);
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(cyl, mat, list.length);
      list.forEach(([x, y, b0, t, r], k) => { TM.compose(TP.set(x, b0, -y), TQ.identity(), TS.set(r, Math.max(0.5, t - b0), r)); im.setMatrixAt(k, TM); });
      im.castShadow = !PHONE; im.computeBoundingSphere();
      scene.add(im);
    }
  }
  // fences (the Farm's deer fence: wire mesh on posts) and walls
  const fenceP = [], wallP = [], posts = [];
  for (const f of SJ.fences || []) {
    const wall = f.k === "wall", H = wall ? 1.2 : 2.4;
    for (let i = 0; i < f.l.length - 1; i++) {
      const a = f.l[i], b = f.l[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 3));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        const g0 = gAt(...p0), g1 = gAt(...p1);
        quad(wall ? wallP : fenceP, [p0[0], g0 - 0.1, -p0[1]], [p1[0], g1 - 0.1, -p1[1]], [p1[0], g1 + H, -p1[1]], [p0[0], g0 + H, -p0[1]]);
        if (!wall) posts.push([p0[0], p0[1], g0 - 0.2, g0 + H + 0.1]);
      }
    }
  }
  if (fenceP.length) {
    const mesh = landShader(lam({ color: 0x3b3b38, side: THREE.DoubleSide, transparent: true, depthWrite: false }), "fenceMesh", 1);
    const b0 = mesh.onBeforeCompile;
    mesh.onBeforeCompile = (sh) => { b0(sh); sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      {
        // woven wire: thin strands, mostly see-through, fading to a light grey haze far off
        vec3 wn = normalize(vWNrm);
        float along = abs(wn.x) > abs(wn.z) ? vWPos.z : vWPos.x;
        float d = length(vWPos - cameraPosition);
        float wire = max(1.0 - smoothstep(0.0, 0.05, abs(fract(along / 0.15) - 0.5) * 0.15), 1.0 - smoothstep(0.0, 0.05, abs(fract(vWPos.y / 0.15) - 0.5) * 0.15));
        diffuseColor.a = mix(wire * 0.8, 0.22, smoothstep(6.0, 40.0, d));
      }`); };
    mesh.customProgramCacheKey = () => "fenceMesh-wire";
    const m = new THREE.Mesh(new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(fenceP, 3)), mesh);
    m.geometry.computeVertexNormals(); m.renderOrder = 2;
    scene.add(m);
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), landShader(lam({ color: 0x6e6152 }), "fencePosts", 1), posts.length);
    posts.forEach(([x, y, b0, t], k) => { TM.compose(TP.set(x, b0, -y), TQ.identity(), TS.set(0.09, t - b0, 0.09)); pm.setMatrixAt(k, TM); });
    pm.castShadow = !PHONE; pm.computeBoundingSphere();
    scene.add(pm);
  }
  add(wallP, landShader(lam({ color: 0x9c958a, side: THREE.DoubleSide }), "campusWalls", 1));
}

// ---------------------------------------------------------------- Santa Cruz around campus: OpenStreetMap buildings in 3D
const cityMats = [];
// Every building's real roof: a 1 m photo atlas for all of them (always on), and 0.24 m atlas pages per 1 km block
// that load when the camera comes within about a kilometre (tools/city_roofs.py). Roof shapes (flat, gable, hip) are
// read from the photo. Houses get house walls (lap siding, a few windows); bigger buildings get facades.
const CITY = { hi: [], loaded: 0, budget: 8, busy: 0, up: [] };
// Landmarks drawn as what they are, each found by a point inside its OpenStreetMap footprint (a city.json rebuild can't break
// the match): the brick lighthouse at Lighthouse Point (OSM way 34302688, building:material=brick) and the Boardwalk's Casino
// and Plunge (ways 34300810, 34300823) with their round-arched beach arcade. The tower stands where the 2025 photo shows its lantern.
const LANDMARKS = [
  { at: [2506.1, -4470.2], tone: 0x8e4b3a, tower: { at: [2504.1, -4468.5], ang: 0.629, w: 3.4, h: 10.0 } },
  { at: [3087.9, -3084.5], tone: 0xe8dfcb, arcade: true },
  { at: [3165.1, -3065.7], tone: 0xe8dfcb, arcade: true },
];
const HOUSE_TONES = [0xe9e4d8, 0xd9cdb6, 0xc8b89a, 0xe6dcc2, 0xb9b3a6, 0xcfd3cc, 0xa9b0a3, 0xd8c7a8, 0xbfc4c8, 0xeae6df];
async function loadCity() {
  if (PHONE) return;
  const CJ = await takeJSON(DV("data/city.json")).catch(() => null);
  if (!CJ || !CJ.b || !CJ.b.length) return;
  const X = CJ.x || [];
  const loTex = await Promise.all((CJ.lo || []).map((f) => loadBitmapTex(DV("data/" + f)).catch(() => null)));
  for (const t of loTex) if (t) { renderer.initTexture(t); t.image?.close?.(); }
  // The city is drawn in 2 km cells (one mesh per kind per cell), so three.js frustum-culls what isn't in view: a
  // campus stop no longer draws a million wall vertices across 16 km. Each building writes into its cell's buffers.
  const CELL = 2000, cellOf = (x, y) => Math.floor((x - C.xmin) / CELL) + "," + Math.floor((C.ymax - y) / CELL);
  const getB = (m, k, mk0) => { let v = m.get(k); if (!v) m.set(k, v = mk0()); return v; };
  const wallB = new Map(), plainB = new Map(), loB = (CJ.lo || []).map(() => new Map());
  let wp, wc, ws, wb, wh;                                // walls (this building's cell)
  // facade palette: about 75% neutrals, a few brick, sage, slate and ochre buildings
  const WALL_TONES = [0xf0eee8, 0xf0eee8, 0xf0eee8, 0xe7dcc6, 0xe7dcc6, 0xe7dcc6, 0xe9e4d8, 0xd2c6b0, 0xd2c6b0, 0xc9c2b5, 0xb7b1a6, 0xb7b1a6, 0x9b5a45, 0xa3ad97, 0x8996a2, 0xd6b27f];
  let plain;                                             // roofs with no photo: their mean colour (+ windowless strips)
  const hi = (CJ.hi || []).map(() => ({ p: [], uv: [] })); // the same roofs again on the 0.24 m pages, a hair higher
  const col = new THREE.Color(), wallTone = new THREE.Color(0xd9d1c4), wcol = new THREE.Color();
  // a wall panel; aH = (metres below the wall top, metres above the ground at that corner), in wp's vertex order
  const wallQuad = (a, c, lo_, hi_, tone, seed, ga, gc, base) => {
    wp.push(a.x, lo_, -a.y, c.x, lo_, -c.y, c.x, hi_, -c.y, a.x, lo_, -a.y, c.x, hi_, -c.y, a.x, hi_, -a.y);
    wh.push(hi_ - lo_, lo_ - ga, hi_ - lo_, lo_ - gc, 0, hi_ - gc, hi_ - lo_, lo_ - ga, 0, hi_ - gc, 0, hi_ - ga);
    for (let k = 0; k < 6; k++) { wb.push(base); wc.push(tone.r, tone.g, tone.b); ws.push(seed); }
  };
  const U = CJ.u || [];
  const SHOP = new Set(CJ.s || []);                      // shops and cafes (tools/city_use.py): storefronts on the ground floor                                  // use codes (tools/city_use.py): 2 canopy, 3 tank, 4 lifeguard tower, 5 not there, 6 carport
  const cityPosts = [];                                  // [x, y, ground, top]: canopy posts
  const FASCIA = new THREE.Color(0xe2ded6), CARPORT = new THREE.Color(0x8d877d), tankCol = new THREE.Color();
  const plainQuad = (a, c, y0, y1, tone) => {            // a wall strip with no windows (drawn with the plain roofs)
    plain.p.push(a.x, y0, -a.y, c.x, y0, -c.y, c.x, y1, -c.y, a.x, y0, -a.y, c.x, y1, -c.y, a.x, y1, -a.y);
    for (let k = 0; k < 6; k++) plain.c.push(tone.r, tone.g, tone.b);
  };
  // lifeguard towers: a pale hut on a deck on four legs, not a box down to the sand (plain-roof mesh: no extra draw)
  const LG_WALL = new THREE.Color(0xb7cfdc), LG_GLASS = new THREE.Color(0x2b3338), LG_TRIM = new THREE.Color(0xeeece6), LG_LEG = new THREE.Color(0x8b8378);
  const lifeguardTower = (pts, g0, top) => {
    const m = pts.length;
    let cx = 0, cy = 0; for (const q of pts) { cx += q.x; cy += q.y; } cx /= m; cy /= m;
    const ring = (sc) => pts.map((q) => new THREE.Vector2(cx + (q.x - cx) * sc, cy + (q.y - cy) * sc));
    const floor = top - 2.6, cab = ring(0.78), deck = ring(1.0), roof = ring(0.88);
    for (let k = 0; k < m; k++) { // cabin: pale panel, dark window band, white fascia; the deck's edge
      const a = cab[k], b = cab[(k + 1) % m];
      plainQuad(a, b, floor, floor + 1.0, LG_WALL); plainQuad(a, b, floor + 1.0, top - 0.45, LG_GLASS); plainQuad(a, b, top - 0.45, top, LG_TRIM);
      plainQuad(deck[k], deck[(k + 1) % m], floor - 0.15, floor, LG_LEG);
    }
    // roof and deck: each k pushes one vertex to the roof triangle, then one to the deck triangle (keep that order)
    for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(deck, [])) for (const k of [i0, i2, i1]) {
      plain.p.push(roof[k].x, top, -roof[k].y); plain.c.push(LG_TRIM.r, LG_TRIM.g, LG_TRIM.b);
      plain.p.push(deck[k].x, floor, -deck[k].y); plain.c.push(LG_LEG.r, LG_LEG.g, LG_LEG.b);
    }
    for (const q of ring(0.85)) { // four 0.2 m legs, sunk into the sand
      const c4 = [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]].map(([dx, dy]) => new THREE.Vector2(q.x + dx, q.y + dy));
      for (let k = 0; k < 4; k++) plainQuad(c4[k], c4[(k + 1) % 4], g0 - 1.0, floor - 0.15, LG_LEG);
    }
  };
  const plainTri = (A, B, Cc, cA, cB = cA, cC = cB) => { plain.p.push(...A, ...B, ...Cc); plain.c.push(cA.r, cA.g, cA.b, cB.r, cB.g, cB.b, cC.r, cC.g, cC.b); };
  const footCol = new THREE.Color();
  const plainWall = (a, c, y0, y1, tone, dark) => { // a wall with no facade pattern, darker toward its foot
    footCol.copy(tone).multiplyScalar(dark);
    const A0 = [a.x, y0, -a.y], C0 = [c.x, y0, -c.y], C1 = [c.x, y1, -c.y], A1 = [a.x, y1, -a.y];
    plainTri(A0, C0, C1, footCol, footCol, tone); plainTri(A0, C1, A1, footCol, tone, tone);
  };
  const ARCH_LO = new THREE.Color(0x5b544c), ARCH_HI = new THREE.Color(0x2b2724), GLASS = new THREE.Color(0x252b30),
    LANTERN = new THREE.Color(0x2c373d), CAP = new THREE.Color(0x2b2826);
  // a round-headed opening 4 cm proud of the wall: centre (x, y) on the wall line, along (ux, uy), outward (nx, ny)
  const opening = (x, y, ux, uy, nx, ny, g0, half, z0, spring, cLo, cHi) => {
    const P = (sv, z) => [x + ux * sv + nx * 0.04, g0 + z, -(y + uy * sv + ny * 0.04)];
    plainTri(P(-half, z0), P(half, z0), P(half, spring), cLo, cLo, cHi);
    plainTri(P(-half, z0), P(half, spring), P(-half, spring), cLo, cHi, cHi);
    for (let k = 0; k < 8; k++) { const a0 = (Math.PI * k) / 8, a1 = (Math.PI * (k + 1)) / 8;
      plainTri(P(0, spring), P(half * Math.cos(a0), spring + half * Math.sin(a0)), P(half * Math.cos(a1), spring + half * Math.sin(a1)), cHi); }
  };
  const toAtlas = (x, y, box, uv) => [uv[0] + ((x - box[0]) / (box[2] - box[0])) * (uv[2] - uv[0]), uv[1] + ((y - box[1]) / (box[3] - box[1])) * (uv[3] - uv[1])];
  for (let i = 0; i < CJ.b.length; i++) {
    const b = CJ.b[i], e = X[i], use = U[i] | 0;
    if (use === 5) continue;                             // not there in the 2025 photo (summer beach stage, demolished)
    const open = use === 2 || use === 6;                 // canopy or carport: a roof on posts
    const h = use === 2 ? Math.min(b[0] / 10, 5) : use === 6 ? Math.min(b[0] / 10, 2.7) : use === 4 ? 4 : b[0] / 10;
    const rgb = b[1], n = (b.length - 2) / 2;
    let pts = [];
    for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(b[2 + 2 * k] / 2, b[3 + 2 * k] / 2));
    if (THREE.ShapeUtils.isClockWise(pts)) pts = pts.reverse();
    let key; { let mx = 0, my = 0; for (const q of pts) { mx += q.x; my += q.y; } key = cellOf(mx / pts.length, my / pts.length); }
    ({ p: wp, c: wc, s: ws, b: wb, h: wh } = getB(wallB, key, () => ({ p: [], c: [], s: [], b: [], h: [] })));
    plain = getB(plainB, key, () => ({ p: [], c: [] }));
    let minG = Infinity, sumG = 0;
    const gs = pts.map((q) => ctxAt(q.x, q.y) - RING_DROP); // the ground at each corner
    for (const g0 of gs) { minG = Math.min(minG, g0); sumG += g0; }
    let deck = null;
    let meanG = sumG / pts.length, lo_ = minG - 2;
    {
      let cx = 0, cy = 0; for (const q of pts) { cx += q.x; cy += q.y; } cx /= pts.length; cy /= pts.length;
      const segD = (x, y, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = THREE.MathUtils.clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t); };
      const onPier = (p) => (p.ring ? inRing(cx, cy, p.ring) : meanG < 1.5 && p.line.some((a, k) => k < p.line.length - 1 && segD(cx, cy, a, p.line[k + 1]) < p.w / 2 + 22));
      const pier = STRUCT.piers.find(onPier);
      if (pier) { meanG = pier.deck; lo_ = pier.deck - 0.4; deck = pier.deck; gs.fill(deck); } // on the wharf: stand on its deck, not in the water
    }
    const top = meanG + h;
    if (use === 4) { lifeguardTower(pts, minG, top); continue; }
    const rk = e && !open && use !== 3 ? e[15] : 0;
    const rr = rk ? Math.min(e[17], Math.max(0.8, h - 2.6)) : 0;
    const eave = top - rr;
    col.setRGB(((rgb >> 16) & 255) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255, THREE.SRGBColorSpace);
    let area = 0;
    for (let k = 0; k < n; k++) { const a = pts[k], c = pts[(k + 1) % n]; area += a.x * c.y - c.x * a.y; }
    area = Math.abs(area) / 2;
    const shop = SHOP.has(i), house = !shop && (rk > 0 || (area < 260 && h < 9));
    const hs = hash01(pts[0].x * 0.31, pts[0].y * 0.47);
    if (house) wcol.setHex(HOUSE_TONES[Math.floor(hs * HOUSE_TONES.length)], THREE.SRGBColorSpace);
    else wcol.setHex(WALL_TONES[Math.floor(hash01(pts[0].x * 0.71 + 3.1, pts[0].y * 0.29 - 1.7) * WALL_TONES.length)], THREE.SRGBColorSpace);
    const seed = house ? -(0.05 + 0.9 * hs) : (shop ? 1.05 : 0.05) + 0.9 * hs; // negative = house walls; +1 = a shop (see addWindows)
    const lm = LANDMARKS.find((L) => Math.abs(L.at[0] - pts[0].x) < 150 && Math.abs(L.at[1] - pts[0].y) < 150 && inRing(L.at[0], L.at[1], pts.map((q) => [q.x, q.y])));
    if (lm) wcol.setHex(lm.tone, THREE.SRGBColorSpace);
    if (lm) {
      for (let k = 0; k < n; k++) plainWall(pts[k], pts[(k + 1) % n], lo_, eave, wcol, 0.55);
      if (lm.arcade) for (let k = 0; k < n; k++) {
        const a = pts[k], c = pts[(k + 1) % n], L = a.distanceTo(c);
        const ux = (c.x - a.x) / L, uy = (c.y - a.y) / L, nx = uy, ny = -ux; // pts run counter-clockwise, so (uy, -ux) points out
        if (ny > -0.64 || L < 4.6) continue;                                 // only walls facing the bay (south +-50 deg)
        const m = Math.floor(L / 4.6), s0 = (L - m * 4.6) / 2;               // whole 4.6 m bays, centred on each wall
        for (let j = 0; j < m; j++) {
          const sv = s0 + (j + 0.5) * 4.6, x = a.x + ux * sv, y = a.y + uy * sv, g0 = ctxAt(x, y) - RING_DROP;
          opening(x, y, ux, uy, nx, ny, g0, 1.7, -0.3, 3.0, ARCH_LO, ARCH_HI);               // arcade: 3.4 m wide, crown 4.7 m
          if (eave - g0 > 8.5) opening(x, y, ux, uy, nx, ny, g0, 0.65, 5.2, 6.6, GLASS, GLASS); // arched window above
        }
      }
    } else if (open) {
      const under = top - 0.35, gap = use === 6 ? 3.5 : 6;
      for (let k = 0; k < n; k++) {
        const a = pts[k], c = pts[(k + 1) % n], m = Math.max(1, Math.round(a.distanceTo(c) / gap));
        plainQuad(a, c, under, top, use === 6 ? CARPORT : FASCIA);
        for (let s = 0; s < m; s++) { const x = a.x + ((c.x - a.x) * s) / m, y = a.y + ((c.y - a.y) * s) / m; cityPosts.push([x, y, ctxAt(x, y) - RING_DROP, under]); }
      }
    } else if (use === 3) {
      tankCol.copy(col).lerp(wallTone, 0.35);
      for (let k = 0; k < n; k++) plainQuad(pts[k], pts[(k + 1) % n], lo_, eave, tankCol);
    } else {
      for (let k = 0; k < n; k++) wallQuad(pts[k], pts[(k + 1) % n], lo_, eave, wcol, seed, gs[k], gs[(k + 1) % n], meanG);
      if (!rk && !house) parapetQuads(pts, top - 0.1, top + THREE.MathUtils.clamp(0.08 * h + 0.3, 0.6, 1.1), wcol, seed, meanG, { p: wp, c: wc, s: ws, b: wb, h: wh });
    }
    // the roof surface, as triangles in map coordinates
    let tris; // flat list of [x, y(height), z, mapX, mapY]
    if (rk) {
      const pr = pitchedRoof(pts.map((q) => [q.x, q.y]), e[16], rr, rk, eave, (x, y) => [x, y]);
      const P = pr.roof.attributes.position.array, M = pr.roof.attributes.uv.array;
      tris = [];
      for (let k = 0; k < P.length / 3; k++) tris.push([P[k * 3], P[k * 3 + 1], P[k * 3 + 2], M[k * 2], M[k * 2 + 1]]);
      if (pr.gable) {
        const G = pr.gable.attributes.position.array;
        for (let k = 0; k < G.length; k += 3) {
          wp.push(G[k], G[k + 1], G[k + 2]); wc.push(wcol.r, wcol.g, wcol.b); ws.push(seed); wb.push(meanG);
          wh.push(-1, G[k + 1] - (deck !== null ? deck : ctxAt(G[k], -G[k + 2]) - RING_DROP)); // gables: no openings
        }
        pr.gable.dispose();
      }
      pr.roof.dispose();
    } else {
      tris = [];
      for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(pts, [])) for (const k of [i0, i2, i1]) tris.push([pts[k].x, top, -pts[k].y, pts[k].x, pts[k].y]);
    }
    if (lm && lm.tower) { // the lighthouse: brick shaft, glazed lantern, dark cap
      const T = lm.tower, cs = Math.cos(T.ang), sn = Math.sin(T.ang);
      const sq = (r) => [[-r, -r], [r, -r], [r, r], [-r, r]].map(([u, v]) => new THREE.Vector2(T.at[0] + cs * u - sn * v, T.at[1] + sn * u + cs * v));
      const shaft = sq(T.w / 2), lant = sq(1.0), capB = sq(1.2), tTop = meanG + T.h, lTop = tTop + 1.5, apex = [T.at[0], lTop + 0.7, -T.at[1]];
      for (let k = 0; k < 4; k++) {
        plainWall(shaft[k], shaft[(k + 1) % 4], lo_, tTop, wcol, 0.55);
        plainWall(lant[k], lant[(k + 1) % 4], tTop, lTop, LANTERN, 1.0);
        const p0 = capB[k], p1 = capB[(k + 1) % 4];
        plainTri([p0.x, lTop, -p0.y], [p1.x, lTop, -p1.y], apex, CAP);
      }
      for (const k of [0, 2, 1, 0, 3, 2]) tris.push([shaft[k].x, tTop, -shaft[k].y, shaft[k].x, shaft[k].y]); // its top takes the roof photo
    }
    if (!e || e[1] < 0 || !loTex[e[1]]) {
      for (const t of tris) { plain.p.push(t[0], t[1], t[2]); plain.c.push(col.r, col.g, col.b); }
      continue;
    }
    const box = [e[11], e[12], e[13], e[14]], L = getB(loB[e[1]], key, () => ({ p: [], uv: [] }));
    for (const t of tris) { L.p.push(t[0], t[1], t[2]); const u = toAtlas(t[3], t[4], box, [e[2], e[3], e[4], e[5]]); L.uv.push(u[0], u[1]); }
    if (e[6] >= 0 && hi[e[6]]) {
      const H = hi[e[6]];
      for (const t of tris) { H.p.push(t[0], t[1] + 0.06, t[2]); const u = toAtlas(t[3], t[4], box, [e[7], e[8], e[9], e[10]]); H.uv.push(u[0], u[1]); }
    }
  }
  const mk = (attrs, mat, cast = false) => {
    const g = new THREE.BufferGeometry();
    for (const [k, v, n] of attrs) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true; m.castShadow = cast;
    scene.add(m);
    cityMats.push(mat);
    return m;
  };
  // walls face outward (CCW footprints): one-sided halves their raster work. Roofs stay two-sided (pitched-roof winding varies)
  const wm = addWindows(landShader(lam({ vertexColors: true }), "cityWalls", 1), "cityWalls-windows");
  for (const W of wallB.values()) if (W.p.length) mk([["position", W.p, 3], ["color", W.c, 3], ["aSeed", W.s, 1], ["aBase", W.b, 1], ["aH", W.h, 2]], wm);
  const pm = landShader(lam({ vertexColors: true, side: THREE.DoubleSide }), "cityRoofs", 1, 0, { photo: 1 });
  for (const P of plainB.values()) if (P.p.length) mk([["position", P.p, 3], ["color", P.c, 3]], pm);
  loB.forEach((M, k) => {
    if (!M.size || !loTex[k]) return;
    const m = landShader(lam({ map: loTex[k], side: THREE.DoubleSide }), "cityRoofsPhoto", 1, 0, { leak: 0.4, photo: 1 });
    for (const L of M.values()) if (L.p.length) mk([["position", L.p, 3], ["uv", L.uv, 2]], m);
  });
  if (cityPosts.length) { // canopy and carport posts, one instanced draw
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), landShader(lam({ color: 0x6b6258 }), "posts", 1), cityPosts.length);
    cityPosts.forEach(([x, y, g0, t], k) => { TM.compose(TP.set(x, g0 - 0.2, -y), TQ.identity(), TS.set(0.18, Math.max(0.3, t - g0 + 0.2), 0.18)); pm.setMatrixAt(k, TM); });
    pm.receiveShadow = true; pm.computeBoundingSphere();
    scene.add(pm); cityMats.push(pm.material);
  }
  // the 0.24 m pages: built now, shown once their page has loaded and the camera is near that block
  hi.forEach((H, k) => {
    if (!H.p.length) return;
    const blk = CJ.hiBlock[k], bc = Math.floor(blk / 100), br = blk % 100;
    const cx = C.xmin + (bc + 0.5) * 1000, cy = C.ymax - (br + 0.5) * 1000;
    // starts on its block's 1 m page (same shader program, so nothing compiles mid-flight when the sharp page arrives)
    const mat = landShader(lam({ map: loTex.find(Boolean), side: THREE.DoubleSide }), "cityRoofsPhoto", 1, 0, { leak: 0.4, photo: 1 });
    if (!LOGZ) Object.assign(mat, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
    const m = mk([["position", H.p, 3], ["uv", H.uv, 2]], mat);
    m.visible = false;
    m.userData.placeholder = mat.map;
    CITY.hi.push({ k, file: CJ.hi[k], mesh: m, mat, tex: null, state: 0, used: 0, center: new THREE.Vector3(cx, ctxAt(cx, cy), -cy) });
  });
}
// near blocks swap their roofs to the 0.24 m photos (checked with the other levels of detail)
function updateCityRoofs(k) {
  if (!CITY.hi.length) return;
  const stamp = performance.now(), cp = camera.position;
  const want = [];
  for (const p of CITY.hi) {
    // distance to the nearest point of the 1 km block, not its centre
    const dx = Math.max(Math.abs(cp.x - p.center.x) - 500, 0), dz = Math.max(Math.abs(cp.z - p.center.z) - 500, 0);
    const dn = Math.max(1, Math.hypot(dx, dz, cp.y - p.center.y));
    // sharp page once a 1 m texel would cover > ~1.1 device px; keep it until 0.9 (hysteresis)
    const sharp = k / dn > (p.state === 2 ? 0.9 : 1.1);
    sph.set(p.center, 760);
    if (sharp && frustum.intersectsSphere(sph)) { p.used = stamp; want.push([dn, p]); } // frustum only orders loads / keeps residency
    const vis = sharp && p.state === 2; // three.js frustum-culls the mesh itself: no stale-frustum pop at screen edges
    if (vis && !p.mesh.visible) dbg("cityHi" + p.k);
    p.mesh.visible = vis;
  }
  // decoded pages no longer wanted (passed mid-flight) are dropped, not uploaded
  CITY.up = CITY.up.filter(([p, t]) => {
    if (stamp - p.used < 1500) return true;
    t.image?.close?.(); t.dispose(); p.state = 0; return false;
  });
  want.sort((a, b) => a[0] - b[0]);
  for (const [, p] of want.slice(0, CITY.budget)) {
    if (p.state !== 0 || CITY.busy + CITY.up.length >= 3) continue; // at most 3 decoded-or-decoding pages
    p.state = 1; CITY.busy++;
    loadBitmapTex(DV("data/" + p.file)).then((t) => { CITY.busy--; CITY.up.push([p, t]); })
      .catch(() => { CITY.busy--; p.state = 3; });
  }
  // let go of pages that haven't been near for a while
  if (CITY.loaded > CITY.budget) {
    const old = CITY.hi.filter((p) => p.state === 2 && stamp - p.used > 8000).sort((a, b) => a.used - b.used);
    for (const p of old) {
      if (CITY.loaded <= CITY.budget) break;
      p.mesh.visible = false; p.mat.map = p.mesh.userData.placeholder;
      p.tex.image?.close?.(); p.tex.dispose(); p.tex = null; p.state = 0; CITY.loaded--;
    }
  }
}
// city roof pages go to the GPU like ground tiles: one per frame, never mid-flight
function stepCityUploads(flying, frameMs) {
  if (!CITY.up.length || flying || frameMs > 24) return;
  let bi = 0;
  for (let i = 1; i < CITY.up.length; i++)
    if (CITY.up[i][0].center.distanceToSquared(camera.position) < CITY.up[bi][0].center.distanceToSquared(camera.position)) bi = i;
  const [p, t] = CITY.up.splice(bi, 1)[0];
  renderer.initTexture(t); t.image?.close?.();
  p.tex = t; p.mat.map = t; p.state = 2; CITY.loaded++;
}

// ---------------------------------------------------------------- a few fair-weather clouds
const cloudMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  uniforms: { uTime: U.uTime, uBeyond: U.uBeyond, uSun: { value: sunDir } },
  vertexShader: `#include <common>
    #include <logdepthbuf_pars_vertex>
    varying vec3 vW;
    void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp;
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: `#include <common>
    #include <logdepthbuf_pars_fragment>
    uniform float uTime; uniform float uBeyond; uniform vec3 uSun; varying vec3 vW;
    ${NOISE_GLSL}
    float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }
    void main() {
      #include <logdepthbuf_fragment>
      vec2 p = vW.xz * 0.00022 + vec2(uTime * 0.0015, uTime * 0.0006);
      float n = fbm(vec3(p, 0.0));
      float cover = smoothstep(0.55, 0.66, n);
      float d = length(vW.xz - cameraPosition.xz);
      float fade = (1.0 - smoothstep(25000.0, 70000.0, d)) * smoothstep(0.0, 1500.0, d);
      float shade = mix(0.86, 1.08, smoothstep(0.5, 0.85, fbm(vec3(p * 2.1 + 3.0, 1.0))));
      vec3 col = mix(vec3(0.80, 0.84, 0.90), vec3(1.0, 0.995, 0.98), smoothstep(0.55, 0.8, n)) * shade;
      col = mix(col, vec3(0.93, 0.82, 0.62), uBeyond * 0.6);
      // seen from above, a flat cloud deck reads as a smear across the land, so it clears as you climb toward it
      fade *= 1.0 - smoothstep(900.0, 1550.0, cameraPosition.y);
      gl_FragColor = vec4(col, cover * fade);
    }`,
});
const clouds = new THREE.Mesh(new THREE.PlaneGeometry(160000, 160000, 1, 1), cloudMat);
clouds.rotation.x = -Math.PI / 2;
clouds.position.y = CLOUD_Y;
clouds.renderOrder = 1;
scene.add(clouds);

// ---------------------------------------------------------------- the CfA frame as a gold border floating just above the treetops
const FR = { lines: [], key: "" };
function frameLineObj(width, color, opacity, depthTest) {
  const g = new LineGeometry();
  g.setPositions([0, 0, 0, 1, 0, 0]);
  const m = new LineMaterial({ color, linewidth: width, transparent: true, opacity: 0, depthWrite: false, depthTest, toneMapped: false });
  m.userData.base = opacity;
  const l = new Line2(g, m);
  l.renderOrder = depthTest ? 6 : 5;
  l.frustumCulled = false;
  scene.add(l);
  FR.lines.push({ l, m });
  return l;
}
const frameCase = frameLineObj(13, 0x1b1209, 0.55, true);
const frameGold = frameLineObj(6, 0xffc164, 1.0, true);
const frameXray = frameLineObj(3.5, 0xffc164, 0.45, false);
const cornerGold = [0, 1, 2, 3].map(() => frameLineObj(11, 0xfff0d2, 1.0, true));
// draw order: dark casing under the gold, brackets over everything
frameCase.renderOrder = 5; frameGold.renderOrder = 6; frameXray.renderOrder = 4;
cornerGold.forEach((l) => (l.renderOrder = 8));
function squarePath(fx, fz, half, th, a0, a1) {
  // walk the square's perimeter from fraction a0 to a1 (0..1), draped over the treetops
  const cr = Math.cos(th), sr = Math.sin(th), per = 8 * half, step = Math.max(3, half / 120), out = [];
  const qAt = (u) => {
    const d = ((u % 1) + 1) % 1 * per, side = Math.floor(d / (2 * half)), t = d - side * 2 * half - half;
    return side === 0 ? [t, -half] : side === 1 ? [half, t] : side === 2 ? [-t, half] : [-half, -t];
  };
  const n = Math.max(2, Math.ceil(((a1 - a0) * per) / step));
  for (let i = 0; i <= n; i++) {
    const [qx, qy] = qAt(a0 + ((a1 - a0) * i) / n);
    const x = fx + cr * qx + sr * qy, z = fz - sr * qx + cr * qy;
    out.push(x, topAt(x, -z) + 3, z);
  }
  return out;
}
function updateFrameLines(alpha) {
  const f = U.uFocus.value, th = U.uFrameRot.value;
  const key = [f.x, f.y, f.z, th].map((v) => v.toFixed(1)).join(",");
  if (alpha > 0.01 && key !== FR.key && f.z < 5000) {
    FR.key = key;
    const ring = squarePath(f.x, f.y, f.z, th, 0, 1);
    for (const l of [frameCase, frameGold, frameXray]) {
      const g = new LineGeometry();
      g.setPositions(ring);
      l.geometry.dispose();
      l.geometry = g;
      l.computeLineDistances();
    }
    // corner brackets: a bright L at each corner, 18% of the side each way
    cornerGold.forEach((l, c) => {
      const g = new LineGeometry();
      g.setPositions(squarePath(f.x, f.y, f.z, th, c / 4 - 0.06, c / 4 + 0.06));
      l.geometry.dispose();
      l.geometry = g;
      l.computeLineDistances();
    });
  }
  for (const { m } of FR.lines) m.opacity = alpha * m.userData.base;
}

// checkpoint beacons: a thin pillar of light with energy rising through it, standing on a ground reticle
// (tick ring, rotating arc segments, a pulse that ripples outward). The reticle tightens as you arrive.
const BEACON = [];
{
  const LOGV = `#include <common>
    #include <logdepthbuf_pars_vertex>`;
  const shaftGeo = new THREE.CylinderGeometry(6, 6, 1, 24, 1, true);
  shaftGeo.translate(0, 0.5, 0);
  const irisGeo = new THREE.PlaneGeometry(2, 2);
  irisGeo.rotateX(-Math.PI / 2);
  for (const [key, xy] of Object.entries(S.sites)) {
    const col = new THREE.Color(CSSC[key]);
    const shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      uniforms: { uColor: { value: col }, uAlpha: { value: 0 }, uTime: U.uTime },
      vertexShader: `${LOGV}
        varying vec2 vUv; varying vec3 vW; varying vec3 vN;
        void main() { vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <logdepthbuf_pars_fragment>
        uniform vec3 uColor; uniform float uAlpha; uniform float uTime; varying vec2 vUv; varying vec3 vW; varying vec3 vN;
        void main() {
          #include <logdepthbuf_fragment>
          float view = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
          float core = pow(view, 10.0), halo = pow(view, 2.5) * 0.22;
          float fall = pow(1.0 - vUv.y, 1.4);
          float pulse = smoothstep(0.9, 1.0, fract(vUv.y * 3.0 - uTime * 0.35)) * 0.8;
          vec3 light = mix(vec3(0.86, 0.95, 1.0), uColor, 0.4);
          float a = fall * (core * (0.75 + pulse) + halo) * uAlpha;
          gl_FragColor = vec4(light * 1.2, a);
        }`,
    });
    const irisMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      uniforms: { uColor: { value: col }, uAlpha: { value: 0 }, uOpen: { value: 0.4 }, uTime: U.uTime },
      vertexShader: `${LOGV}
        varying vec2 vUv;
        void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          #include <logdepthbuf_vertex>
        }`,
      fragmentShader: `#include <common>
        #include <logdepthbuf_pars_fragment>
        uniform vec3 uColor; uniform float uAlpha; uniform float uOpen; uniform float uTime; varying vec2 vUv;
        float ring(float r, float at, float w) { return 1.0 - smoothstep(0.0, w, abs(r - at)); }
        void main() {
          #include <logdepthbuf_fragment>
          float r = length(vUv), a = atan(vUv.y, vUv.x);
          float A = (a + 3.14159265) / 6.2831853;                       // 0..1 around
          // outer ring with tick marks every 10 degrees, longer every 30
          float outer = ring(r, 0.96, 0.008);
          float tk = fract(A * 36.0), major = step(fract(A * 12.0 + 0.0001), 0.03) ;
          float ticks = (1.0 - smoothstep(0.0, 0.06, min(tk, 1.0 - tk))) * step(0.86 - major * 0.06, r) * step(r, 0.95);
          // three arc segments turning slowly, at a radius that tightens as you arrive
          float ar = mix(0.82, 0.5, uOpen);
          float seg = step(0.62, fract(A * 3.0 + uTime * 0.04));
          float arcs = ring(r, ar, 0.014) * seg;
          // a pulse rippling outward
          float pr = fract(uTime * 0.35);
          float pulse = ring(r, pr, 0.02) * (1.0 - pr) * 0.8;
          float dot0 = 1.0 - smoothstep(0.02, 0.05, r);
          vec3 light = mix(vec3(0.86, 0.95, 1.0), uColor, 0.4);
          float alpha = (outer * 0.7 + ticks * 0.55 + arcs * 0.9 + pulse + dot0) * uAlpha * (1.0 - smoothstep(0.98, 1.0, r));
          gl_FragColor = vec4(light * 1.15, alpha);
        }`,
    });
    const [x, y] = xy;
    const gy = groundY(x, y);
    const beam = new THREE.Mesh(shaftGeo, shaftMat);
    beam.position.set(x, gy, -y);
    beam.scale.set(1, 260, 1);
    beam.renderOrder = 7;
    const iris = new THREE.Mesh(irisGeo, irisMat);
    iris.position.set(x, topAt(x, y) + 1.5, -y);
    iris.scale.setScalar(55);
    iris.renderOrder = 7;
    scene.add(beam, iris);
    BEACON.push({ key, beam, iris, shaftMat, irisMat, on: 0 });
  }
}

// ---------------------------------------------------------------- outlines + route (fat lines on the ground; a faint copy shows through trees)
function drape(points, lift, step = 6) {
  const out = [];
  const push = (x, y) => out.push(x, groundY(x, y) + lift, -y);
  for (let k = 0; k < points.length - 1; k++) {
    const [x1, y1] = points[k], [x2, y2] = points[k + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / step));
    for (let j = 0; j < n; j++) push(x1 + ((x2 - x1) * j) / n, y1 + ((y2 - y1) * j) / n);
  }
  push(...points[points.length - 1]);
  return out;
}
const fatMats = [];
const xrayLines = [];
function fatLine(points, color, width, lift, extra = {}, xray = 0.3) {
  const pos = drape(points, lift, 3);
  const mk = (depthTest, opacityScale) => {
    const g = new LineGeometry();
    g.setPositions(pos);
    const m = new LineMaterial({ color, linewidth: width, transparent: true, opacity: 0, depthWrite: false, depthTest, toneMapped: false, ...extra });
    m.userData.scale = opacityScale;
    fatMats.push(m);
    const l = new Line2(g, m);
    l.computeLineDistances();
    l.renderOrder = depthTest ? 3 : 2;
    scene.add(l);
    return l;
  };
  const main = mk(true, 1);
  if (xray) { const x = mk(false, xray); main.userData.xray = x; xrayLines.push(x); }
  return main;
}
function setLineOpacity(l, o) {
  l.material.opacity = o;
  if (l.userData.xray) l.userData.xray.material.opacity = o * l.userData.xray.material.userData.scale;
}
const outlines = {};
const caseLines = [];
for (const [key, p] of Object.entries(S.places)) {
  if (key === "quarry") continue; // the Pop-Up sets up at the Science & Engineering Library, not Quarry Plaza
  const ring = p.ring[0][0] === p.ring.at(-1)[0] && p.ring[0][1] === p.ring.at(-1)[1] ? p.ring : [...p.ring, p.ring[0]];
  caseLines.push(fatLine(ring, 0x1a120b, 6, 1.2, {}, 0));
  outlines[key] = fatLine(ring, COLORS[key], 3, 1.4);
}
// the produce's route as a line of light: a soft dark bed, a thin gold core, and pulses of light carrying the food uphill
const routeCase = fatLine(S.routes.farm_selib.p, 0x0d0f10, 10, 1.5, {}, 0);
const routeBase = fatLine(S.routes.farm_selib.p, 0xf3b46a, 3, 1.7, {}, 0.45);
const routeDash = fatLine(S.routes.farm_selib.p, 0xfff4dc, 7, 1.9, { dashed: true, dashSize: 5, gapSize: 46 }, 0);
// the other flows. The Farm and the Chadwick Garden both feed the Pop-Up (gold, like the main route) and the
// Cowell Coffee Shop (in the shop's pink). The Pop-Up does not send food to Cowell.
const sideRoutes = [
  ...["chadwick_selib"].filter((k) => S.routes[k]).map((k) => [
    fatLine(S.routes[k].p, 0x0d0f10, 9, 1.47, {}, 0),
    fatLine(S.routes[k].p, 0xf3b46a, 3, 1.67, {}, 0.45),
    fatLine(S.routes[k].p, 0xfff4dc, 6, 1.87, { dashed: true, dashSize: 5, gapSize: 46 }, 0),
  ]),
  ...["farm_cowell", "chadwick_cowell"].filter((k) => S.routes[k]).map((k) => [
    fatLine(S.routes[k].p, 0x0d0f10, 8, 1.45, {}, 0),
    fatLine(S.routes[k].p, 0xf2b8de, 3, 1.65, {}, 0.45),
    fatLine(S.routes[k].p, 0xfff0fa, 6, 1.85, { dashed: true, dashSize: 5, gapSize: 46 }, 0),
  ]),
];

// route stats for the story text
const rq = S.routes.farm_selib.p;
const climb = Math.round((groundAt(...rq.at(-1)) - groundAt(...rq[0])) / EXAG / 10) * 10; // real metres, not the stretched ground
const km = (k) => (S.routes[k] ? (S.routes[k].m / 1000).toFixed(1) : "?");
const TOKENS = { route_km: km("farm_selib"), route_climb: String(climb), cowell_km: km("farm_cowell") };

// a small light that walks the route during stop 5
const crate = new THREE.Mesh(new THREE.SphereGeometry(5, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffd9b0, transparent: true, opacity: 0, depthTest: false }));
crate.renderOrder = 5;
scene.add(crate);
const routeCurve = new THREE.CatmullRomCurve3(
  (() => {
    const d = drape(rq, 8, 20), pts = [];
    for (let k = 0; k < d.length; k += 3) pts.push(new THREE.Vector3(d[k], d[k + 1], d[k + 2]));
    return pts;
  })(),
  false,
  "centripetal"
);

// ---------------------------------------------------------------- pins
const pinEls = {};
for (const [key, meta] of Object.entries(SITES)) {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "pin";
  el.style.setProperty("--c", CSSC[key]);
  el.innerHTML = `<i></i><span>${esc(meta.label)}</span>`;
  el.addEventListener("click", () => {
    const idx = STOPS.findIndex((s) => s.view && s.view.at === key);
    pause();
    scrollToStop(idx >= 0 ? idx : STOPS.findIndex((s) => s.id === "popup"));
  });
  $("#pins").append(el);
  const [x, y] = S.sites[key];
  pinEls[key] = { el, pos: new THREE.Vector3(x, topAt(x, y) + 24, -y) };
}

// ---------------------------------------------------------------- layers UI
const layersEl = $("#layers");
layersEl.innerHTML = `<p class="lt"><span class="lt-label">Layers</span><button class="lt-toggle" type="button" aria-expanded="false">Layers <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></button></p>` + LAYERS.map((l) =>
  `<button class="layer" type="button" role="switch" aria-checked="false" data-l="${l.id}" style="--c:${LAYER_SW[l.id]}">
     <span class="sw"></span><span><b>${l.name}</b><small>${l.hint}</small></span><span class="tg"></span></button>`).join("");
const phone = matchMedia("(max-width: 899px)");
const setCollapsed = (c) => { layersEl.classList.toggle("collapsed", c); layersEl.querySelector(".lt-toggle").setAttribute("aria-expanded", String(!c)); };
setCollapsed(true);
layersEl.addEventListener("click", (e) => {
  if (e.target.closest(".lt-toggle")) { setCollapsed(!layersEl.classList.contains("collapsed")); return; }
  const b = e.target.closest(".layer");
  if (!b) return;
  state.layers[b.dataset.l] = !state.layers[b.dataset.l];
  syncLayers();
});
function syncLayers() {
  for (const b of layersEl.querySelectorAll(".layer")) b.setAttribute("aria-checked", String(!!state.layers[b.dataset.l]));
}

// ---------------------------------------------------------------- camera views
const tmpV = new THREE.Vector3();
function viewOf(v) {
  const [x, y] = siteXY(v.at);
  return { target: toWorld(x, y, 0), dist: v.dist, pitch: v.pitch, heading: v.heading };
}
function currentView() {
  tmpV.subVectors(camera.position, controls.target);
  const dist = tmpV.length();
  return {
    target: controls.target.clone(),
    dist,
    pitch: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(tmpV.y / dist, -1, 1))),
    heading: THREE.MathUtils.radToDeg(Math.atan2(-tmpV.x, tmpV.z)),
  };
}
function place(v) {
  const p = THREE.MathUtils.degToRad(v.pitch), h = THREE.MathUtils.degToRad(v.heading);
  controls.target.copy(v.target);
  camera.position.set(
    v.target.x - Math.sin(h) * Math.cos(p) * v.dist,
    v.target.y + Math.sin(p) * v.dist,
    v.target.z + Math.cos(h) * Math.cos(p) * v.dist
  );
  camera.lookAt(v.target);
}
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function flyTo(v, dur = 2600) {
  state.routeAnim = null;
  if (REDUCED) { place(v); state.anim = null; return; }
  const a = currentView();
  const travel = a.target.distanceTo(v.target);
  const hop = Math.min(0.9, travel / (2.2 * Math.max(a.dist, v.dist)));
  state.anim = { a, b: v, t0: performance.now(), dur: dur * (0.75 + Math.min(0.6, travel / 3000)), hop };
}
function stepAnim(now) {
  const A = state.anim;
  if (!A) return;
  const t = Math.min(1, (now - A.t0) / A.dur), e = ease(t);
  const dh = ((A.b.heading - A.a.heading + 540) % 360) - 180;
  const d = Math.exp(THREE.MathUtils.lerp(Math.log(A.a.dist), Math.log(A.b.dist), e)) * (1 + A.hop * Math.sin(Math.PI * e));
  place({
    target: A.a.target.clone().lerp(A.b.target, e),
    dist: d,
    pitch: THREE.MathUtils.lerp(A.a.pitch, A.b.pitch, e),
    heading: A.a.heading + dh * e,
  });
  if (t >= 1) {
    state.anim = null;
    if (A.then) A.then();
  }
}
function runRoute(after) {
  if (REDUCED) { after(); return; }
  const start = routeCurve.getPointAt(0);
  const tan = routeCurve.getTangentAt(0.02);
  const v0 = { target: start, dist: 420, pitch: 34, heading: THREE.MathUtils.radToDeg(Math.atan2(tan.x, -tan.z)) };
  flyTo(v0, 2200);
  state.anim.then = () => {
    state.routeAnim = { t0: performance.now(), dur: 11000, heading: v0.heading, after };
  };
}
function stepRoute(now) {
  const R = state.routeAnim;
  if (!R) return;
  const t = Math.min(1, (now - R.t0) / R.dur);
  const u = 0.5 - 0.5 * Math.cos(Math.PI * t);
  const p = routeCurve.getPointAt(u);
  const tan = routeCurve.getTangentAt(Math.min(0.999, u + 0.03));
  const want = THREE.MathUtils.radToDeg(Math.atan2(tan.x, -tan.z));
  const dh = ((want - R.heading + 540) % 360) - 180;
  R.heading += dh * 0.035;
  place({ target: p.clone().setY(p.y - 12), dist: 420 + 260 * Math.sin(Math.PI * u), pitch: 34 + 8 * Math.sin(Math.PI * u), heading: R.heading });
  crate.position.copy(p);
  if (t >= 1) {
    state.routeAnim = null;
    R.after && R.after();
  }
}

// ---------------------------------------------------------------- story panel: one continuous scroll; the stop in the middle drives the map
const PRINTS = {};
const stopsEl = $("#stops");
const scroller = $("#storyScroll");
const dotsEl = $("#dots");
dotsEl.innerHTML = STOPS.map((s, k) => `<li><button type="button" data-k="${k}" aria-label="${esc(s.title)}"></button></li>`).join("");
dotsEl.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { pause(); scrollToStop(+b.dataset.k); } });
$("#prev").addEventListener("click", () => { pause(); scrollToStop(state.i - 1); });
$("#next").addEventListener("click", () => { pause(); scrollToStop(state.i >= STOPS.length - 1 ? 0 : state.i + 1); });
$("#brand").addEventListener("click", () => { pause(); scrollToStop(0); });
$("#resetView").addEventListener("click", () => flyTo(viewOf(STOPS[state.i].view), 1800));
// down into the rows: the most planted spot on the Farm, low enough to see each plant and its fruit
const closerBtn = $("#closer");
closerBtn.addEventListener("click", () => {
  pause();
  if (!CROP.ready && cropBytes) buildCrops();
  if (STOPS[state.i].view.at === "selib") {
    const [x, y] = POPUP.spot;
    flyTo({ target: toWorld(x, y, 1.0), dist: 22, pitch: 22, heading: -90 }, 3600); // from the open east side of the plaza, looking west at the tents (trees block the south)
    return;
  }
  const [x, y] = CROP.spot || S.sites.farm;
  flyTo({ target: toWorld(x, y, 0.4), dist: 22, pitch: 21, heading: STOPS[state.i].view.heading }, 3600);
});

const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => TOKENS[k] ?? _);

function mediaHTML(media) {
  const items = media.map((m, k) => {
    if (m.type === "video")
      return `<figure class="m-item" data-k="${k}"><video src="${m.src}" poster="${m.poster}" muted loop playsinline preload="metadata" width="${m.w}" height="${m.h}" aria-label="${esc(m.caption)}"></video></figure>`;
    // the story column shows photos about 400 px wide: load the 640 px copy there, the full one only where it's needed
    const set = m.thumb ? ` srcset="${m.thumb} ${m.tw || 960}w, ${m.src} ${m.w}w" sizes="(max-width: 899px) 92vw, ${PRESENT ? "720px" : "400px"}"` : "";
    return `<figure class="m-item" data-k="${k}"><img src="${m.thumb || m.src}" data-full="${m.src}"${set} width="${m.w}" height="${m.h}" alt="${esc(m.caption)}" loading="lazy" decoding="async"></figure>`;
  }).join("");
  const hasVideo = media.some((m) => m.type === "video");
  const many = media.length > 1;
  return `<div class="media"><div class="track">${items}</div>
    <div class="m-bar"><p class="m-cap">${esc(media[0].caption)}</p>
      <div class="m-ctrl">
        ${many ? `<button type="button" data-a="prev" aria-label="Previous"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><span class="count">1 / ${media.length}</span><button type="button" data-a="next" aria-label="Next"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>` : ""}
        ${hasVideo ? `<button type="button" data-a="sound" aria-pressed="false">Sound</button>` : ""}
        <button type="button" data-a="expand" aria-label="Open full size"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg><span>Expand</span></button>
      </div></div></div>`;
}

// each carousel: plays only while its stop is active, and moves on by itself unless you take over
function wireMedia(root, media, stopIndex) {
  const track = root.querySelector(".track");
  if (!track) return null;
  const cap = root.querySelector(".m-cap"), count = root.querySelector(".count"), soundBtn = root.querySelector('[data-a="sound"]');
  const items = [...track.children];
  let active = 0, sound = false, on = false, touched = false, since = performance.now();
  const sizeItems = () => {
    const tw = track.clientWidth;
    const maxH = CARD_MODE() ? Math.min(innerHeight * 0.36, 360) : Math.min(innerHeight * (innerWidth < 900 ? 0.45 : 0.62), 680);
    items.forEach((it, j) => (it.style.height = Math.round(Math.min(maxH, (tw * media[j].h) / media[j].w)) + "px"));
    track.style.height = items[active].style.height;
  };
  new ResizeObserver(sizeItems).observe(track);
  sizeItems();
  const syncVideos = () => items.forEach((it, j) => {
    const v = it.querySelector("video");
    if (!v) return;
    if (on && j === active) { v.muted = !sound; v.play().catch(() => {}); } else v.pause();
  });
  const setActive = (k) => {
    active = k; since = performance.now();
    track.style.height = items[k].style.height;
    cap.textContent = curl(media[k].caption);
    if (count) count.textContent = `${k + 1} / ${media.length}`;
    if (soundBtn) soundBtn.hidden = media[k].type !== "video"; // photos have no sound to turn on
    syncVideos();
    highlightPrint(stopIndex, k);
  };
  const io = new IntersectionObserver((ents) => {
    for (const en of ents) if (en.isIntersecting && en.intersectionRatio > 0.6) setActive(+en.target.dataset.k);
  }, { root: track, threshold: [0.6] });
  items.forEach((it) => io.observe(it));
  const scrollTo = (k) => track.scrollTo({ left: items[k].offsetLeft - track.offsetLeft, behavior: REDUCED ? "auto" : "smooth" });
  root.querySelector(".m-ctrl")?.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    touched = true;
    if (b.dataset.a === "prev") scrollTo((active - 1 + items.length) % items.length);
    if (b.dataset.a === "next") scrollTo((active + 1) % items.length);
    if (b.dataset.a === "expand") { openMedia(media[active]); return; }
    if (b.dataset.a === "sound") {
      sound = !sound;
      b.setAttribute("aria-pressed", String(sound));
      b.textContent = sound ? "Sound on" : "Sound";
      syncVideos();
    }
  });
  track.addEventListener("pointerdown", () => (touched = true));
  track.addEventListener("click", (e) => {
    const it = e.target.closest(".m-item");
    if (it) openMedia(media[+it.dataset.k]);
  });
  setActive(0);
  return {
    setOn(v) { on = v; touched = false; since = performance.now(); syncVideos(); if (v) highlightPrint(stopIndex, active); },
    tick(now) {
      if (!on || touched || items.length < 2) return;
      const hold = media[active].type === "video" ? 9000 : 5500;
      if (now - since > hold) scrollTo((active + 1) % items.length);
    },
    show(k) { touched = true; scrollTo(k); },
    get count() { return items.length; },
  };
}
// overlays hand focus back to whatever opened them when they close
let overlayOpener = null;
function closeOverlay(id) {
  if ($(id).hidden) return;
  $(id).hidden = true;
  if (id === "#lightbox") {
    const v = $("#lbVid");
    v.pause(); v.removeAttribute("src"); v.load();
    carousels[state.i]?.setOn(true);
  }
  if (overlayOpener && document.contains(overlayOpener)) overlayOpener.focus();
  overlayOpener = null;
}
function openPhoto(src, alt) { openMedia({ type: "photo", src, caption: alt }); }
// full-size view of one photo or reel: the whole frame, as big as the screen allows; reels play with sound and controls
function openMedia(m) {
  overlayOpener = document.activeElement;
  const img = $("#lbImg"), vid = $("#lbVid");
  document.querySelectorAll(".track video").forEach((v) => v.pause());
  if (m.type === "video") {
    img.hidden = true; img.removeAttribute("src");
    vid.hidden = false; vid.poster = m.poster || ""; vid.src = m.src; vid.muted = false;
    vid.setAttribute("aria-label", curl(m.caption));
    vid.play().catch(() => {});
  } else {
    vid.hidden = true; vid.pause();
    img.hidden = false; img.src = m.src; img.alt = curl(m.caption);
  }
  $("#lbCaption").textContent = curl(m.caption);
  $("#lightbox").hidden = false;
  $("#lbClose").focus();
}

// two captions for the same picture: how I'd have captioned it for CfA in September, and how I'd caption it now.
// September pulls the map's gold frame in to what the photo shows; Now lets it back out.
function lensHTML(c) {
  return `<div class="lens" data-mode="then">
    <div class="lens-tabs" role="group" aria-label="Two captions for this stop">
      <button type="button" data-m="then" aria-pressed="true">September</button>
      <button type="button" data-m="now" aria-pressed="false">Now</button>
    </div>
    <div class="lens-cap" data-m="then"><span class="lens-k">${esc(c.thenLabel || "How I'd have captioned it for CfA in September")}</span><p>${esc(fill(c.then))}</p></div>
    <div class="lens-cap" data-m="now" hidden><span class="lens-k">${esc(c.nowLabel || "How I'd caption it now")}</span><p>${esc(fill(c.now))}</p></div>
  </div>`;
}
const LENS = { touched: false };
function setLens(k, mode, byUser) {
  const sec = sections[k], s = STOPS[k];
  if (!sec || !s.captions) return;
  const box = sec.querySelector(".lens");
  box.dataset.mode = mode;
  box.querySelectorAll(".lens-tabs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === mode)));
  box.querySelectorAll(".lens-cap").forEach((c) => (c.hidden = c.dataset.m !== mode));
  if (byUser) LENS.touched = true;
  if (k === state.i && s.frame) goals.focus.z = mode === "then" ? s.frame * 0.45 : s.frame;
}
const PRESENT = new URLSearchParams(location.search).has("present");
// wide screens: full-screen map with the story as a floating card (styles: .cardui)
const CARD_MODE = () => innerWidth >= 900;
const syncCardUI = () => document.body.classList.toggle("cardui", CARD_MODE());
syncCardUI();
addEventListener("resize", syncCardUI);
const sections = [], carousels = [];
// index.html carries the same words for the loading screen (tools/words.mjs); the live panel takes over here. Someone may have
// scrolled on while the map loaded, so the line they were at goes back to where it was
const LINES = "h1, h2, p, li", lineY = (el) => el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
const atLine = (() => {
  const el = scroller.scrollTop > 0 && [...stopsEl.querySelectorAll(LINES)].find((e) => lineY(e) >= 0);
  return el ? { k: +el.closest(".stop").dataset.k, text: el.textContent, y: lineY(el) } : null;
})();
stopsEl.replaceChildren();
STOPS.forEach((s, k) => {
  const sec = document.createElement("section");
  sec.className = "stop" + (s.intro ? " is-intro" : "");
  sec.dataset.k = k;
  sec.innerHTML = stopHTML(s, k, { present: PRESENT, fill, media: s.media ? mediaHTML(s.media) : "", lens: s.captions ? lensHTML(s.captions) : "" });
  stopsEl.append(sec);
  sections.push(sec);
  carousels.push(s.media ? wireMedia(sec, s.media, k) : null);
});
stopsEl.querySelector('[data-a="play"]')?.addEventListener("click", () => play(true));
stopsEl.addEventListener("click", (e) => {
  const b = e.target.closest(".lens-tabs button");
  if (!b) return;
  const k = +b.closest(".stop").dataset.k;
  if (k !== state.i) return;
  setLens(k, b.dataset.m, true);
});

// measured from the story column itself: offsetTop counts from a header higher up, which cut the headings off on phones
const stopTop = (k) => (CARD_MODE() ? 0 : sections[k].getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop);
function scrollToStop(k) {
  k = THREE.MathUtils.clamp(k, 0, STOPS.length - 1);
  const top = stopTop(k);
  scroller.scrollTo({ top, behavior: REDUCED ? "auto" : "smooth" });
  // the observer will call go(); call it now too so the map never waits on the scroll
  go(k);
}
// whichever section crosses the middle of the story column is the current stop
const stopObserver = new IntersectionObserver((ents) => {
  for (const en of ents) if (en.isIntersecting) go(+en.target.dataset.k);
}, { root: scroller, rootMargin: "-46% 0px -46% 0px", threshold: 0 });
sections.forEach((s) => stopObserver.observe(s));

// ---------------------------------------------------------------- play the walk: hands-free, like a film
const PLAY = { on: false, t0: 0 };
const LENS_FLIP_MS = 5200;
// ?present: for the EcoGroup presentation (3½ min each, hard stop at 4). Bigger type, arrow keys or a clicker step
// through stops like slides, Play is paced to finish in PRESENT_MS, and a small clock keeps time.
const PRESENT_MS = 200000;
if (PRESENT) document.body.classList.add("present");
function baseDwell(k) {
  const s = STOPS[k];
  if (s.intro) return 5000;
  if (s.route) return 22000;
  const words = s.body.flat().join(" ").length + (s.captions ? s.captions.then.length + s.captions.now.length : 0);
  return Math.min(30000, 9000 + (s.media ? s.media.length * 4200 : 0) + words * 16);
}
let presentScale = 0;
function dwell(k) {
  if (!PRESENT) return baseDwell(k);
  if (!presentScale) {
    let sum = 0;
    for (let j = 1; j < STOPS.length; j++) sum += STOPS[j].talk ? STOPS[j].talk * 1000 : baseDwell(j);
    presentScale = PRESENT_MS / sum;
  }
  if (k === 0) return 4000;
  return (STOPS[k].talk ? STOPS[k].talk * 1000 : baseDwell(k)) * presentScale;
}
function play(on) {
  PLAY.on = on;
  $("#play").setAttribute("aria-pressed", String(on));
  $("#play").setAttribute("aria-label", on ? "Pause the walk" : "Play the walk");
  PLAY.t0 = performance.now();
  if (on && state.i === STOPS.length - 1) scrollToStop(0);
  if (on && state.i === 0) { PLAY.t0 = performance.now() - dwell(0) + 600; }
}
function pause() { if (PLAY.on) play(false); }
$("#play").addEventListener("click", () => play(!PLAY.on));
for (const ev of ["wheel", "touchstart", "keydown"]) scroller.addEventListener(ev, pause, { passive: true });
const progEl = $("#prog");
function stepProgress(now) {
  // whole-walk progress: finished stops plus how far through this one's hold time we are
  const part = PLAY.on ? Math.min(1, (now - PLAY.t0) / dwell(state.i)) : 0;
  if (!document.body.classList.contains("is-loading")) progEl.style.transform = `scaleX(${((state.i + part) / (STOPS.length - 1)).toFixed(4)})`; // while loading it shows how much has arrived
}
function stepPlay(now) {
  stepProgress(now);
  if (!PLAY.on || state.anim || state.routeAnim) { if (state.anim || state.routeAnim) PLAY.t0 = Math.max(PLAY.t0, now - 4000); return; }
  if (now - PLAY.t0 > dwell(state.i)) {
    if (state.i < STOPS.length - 1) scrollToStop(state.i + 1);
    else play(false);
  }
}

// ---------------------------------------------------------------- where you are: a chip and a small overview map
const MS = 0.068, mw = (E.xmax - E.xmin) * MS, mh = (E.ymax - E.ymin) * MS;
const mx = (x) => ((x - E.xmin) * MS).toFixed(1), my = (y) => ((E.ymax - y) * MS).toFixed(1);
const miniEl = $("#mini");
{
  const ringPath = (pts) => "M" + pts.map(([x, y]) => `${mx(x)},${my(y)}`).join("L") + "Z";
  const linePath = (pts) => "M" + pts.map(([x, y]) => `${mx(x)},${my(y)}`).join("L");
  // each place's first stop, looked up by name (adding a stop never breaks the mini-map)
  const siteStop = {};
  for (const k of ["farm", "chadwick", "selib", "cowell"]) { const i = STOPS.findIndex((s) => s.view && s.view.at === k); if (i >= 0) siteStop[k] = i; }
  const label = { farm: "Farm", chadwick: "Chadwick", selib: "Pop-Up", cowell: "Cowell" };
  let svg = `<svg viewBox="0 0 ${mw.toFixed(0)} ${mh.toFixed(0)}" role="img" aria-label="Overview of the walk">
    <rect width="100%" height="100%" rx="6" fill="#1f2a1c"/>`;
  for (const [key, p] of Object.entries(S.places)) if (key !== "quarry") svg += `<path d="${ringPath(p.ring)}" fill="${CSSC[key]}" fill-opacity="0.22" stroke="${CSSC[key]}" stroke-width="1"/>`;
  for (const k of ["farm_cowell", "chadwick_cowell"]) if (S.routes[k]) svg += `<path d="${linePath(S.routes[k].p)}" fill="none" stroke="#d9a3c7" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  for (const k of ["farm_selib", "chadwick_selib"]) if (S.routes[k]) svg += `<path d="${linePath(S.routes[k].p)}" fill="none" stroke="#f08a3c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  for (const [key, [x, y]] of Object.entries(S.sites)) {
    if (!(key in siteStop)) continue;
    svg += `<g class="m-site" data-k="${siteStop[key]}"><circle cx="${mx(x)}" cy="${my(y)}" r="5.5" fill="#14110d" stroke="${CSSC[key]}" stroke-width="2"/>`;
    if (label[key]) svg += `<text x="${(+mx(x) + 8).toFixed(1)}" y="${(+my(y) + 3).toFixed(1)}">${label[key]}</text>`;
    svg += `</g>`;
  }
  svg += `<g id="miniYou"><path d="M0,0 L-11,-26 A28,28 0 0 1 11,-26 Z" fill="#fff" fill-opacity="0.22"/><circle r="4" fill="#fff" stroke="#14110d" stroke-width="1.5"/></g></svg>`;
  miniEl.innerHTML = svg;
  miniEl.addEventListener("click", (e) => { const g = e.target.closest(".m-site"); if (g) { pause(); scrollToStop(+g.dataset.k); } });
}
const miniYou = $("#miniYou");
function updateMini() {
  const t = controls.target;
  const h = Math.atan2(t.x - camera.position.x, -(t.z - camera.position.z)) * 180 / Math.PI; // 0 = looking north
  miniYou.setAttribute("transform", `translate(${mx(t.x)},${my(-t.z)}) rotate(${h.toFixed(0)})`);
}
function updateNow(s, k) {
  $("#nowK").textContent = s.intro ? "Overview · UC Santa Cruz" : `Stop ${k} of ${STOPS.length - 1} · ${s.place}`;
  $("#nowNote").textContent = s.mapNote || "";
}

// ---------------------------------------------------------------- my photos as framed prints, standing where they were taken
const printTex = (src, isVideo, border = 16) => new Promise((res) => {
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(img.src);
    const s = 768 / Math.max(img.width, img.height), w = Math.round(img.width * s), h = Math.round(img.height * s), b = border;
    const c = document.createElement("canvas");
    c.width = w + b * 2; c.height = h + b * 2;
    const g = c.getContext("2d");
    g.fillStyle = "#fbfaf6"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, b, b, w, h);
    if (isVideo) {
      g.fillStyle = "rgba(0,0,0,0.45)"; g.beginPath(); g.arc(c.width / 2, c.height / 2, 46, 0, Math.PI * 2); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.moveTo(c.width / 2 - 14, c.height / 2 - 22); g.lineTo(c.width / 2 + 24, c.height / 2); g.lineTo(c.width / 2 - 14, c.height / 2 + 22); g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.NoColorSpace; // HOLO_FRAG puts its colours on screen as they are; marked sRGB, the photos came out far too dark
    t.anisotropy = MAX_ANISO;
    res({ t, aspect: c.width / c.height });
  };
  img.onerror = () => res(null);
  take(src).then((b) => { img.src = URL.createObjectURL(b); }, () => res(null));
});
// my photos float above each stop as glass panels: full-bleed photo, rounded corners, a thin rim of light,
// a scan line that draws them in, and a light tether down to the spot on the ground
const LOGV_H = `#include <common>
  #include <logdepthbuf_pars_vertex>`;
const HOLO_FRAG = `#include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler2D map; uniform float uAlpha, uHi, uReveal, uTime; uniform vec2 uSize; uniform float uPad; uniform vec3 uTint;
  varying vec2 vUv;
  float rbox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
  void main() {
    #include <logdepthbuf_fragment>
    vec2 full = uSize + 2.0 * uPad;
    vec2 p = (vUv - 0.5) * full;                       // metres from the panel centre
    float rad = uSize.y * 0.045;
    float d = rbox(p, uSize * 0.5, rad);
    vec2 puv = p / uSize + 0.5;
    vec3 photo = texture2D(map, clamp(puv, 0.0, 1.0)).rgb;
    float inside = 1.0 - smoothstep(-0.02 * rad, 0.02 * rad + 0.05, d);
    // the scan line draws the panel in from the bottom
    float y01 = puv.y, rv = uReveal * 1.08 - 0.04;
    float shown = 1.0 - smoothstep(rv - 0.01, rv, y01);
    float scan = (1.0 - smoothstep(0.0, 0.025, abs(y01 - rv))) * step(uReveal, 0.999);
    // glass: a soft sheen that slides across now and then, and the faintest lines
    float sheen = smoothstep(0.08, 0.0, abs(fract(uTime * 0.05 + 0.3) * 3.0 - 1.0 - (puv.x * 0.7 + puv.y * 0.3))) * 0.10;
    float lines = 0.985 + 0.015 * sin(puv.y * uSize.y * 9.0);
    float dim = mix(0.82, 1.0, uHi);
    vec3 col = photo * lines * dim + sheen;
    float rimW = uSize.y * mix(0.006, 0.011, uHi);
    float rim = 1.0 - smoothstep(0.0, rimW, abs(d));
    float halo = (1.0 - smoothstep(0.0, uPad, max(d, 0.0))) * step(0.0, d);
    vec3 light = mix(vec3(0.86, 0.95, 1.0), uTint, 0.25);
    col = mix(col, light * 1.15, rim * 0.9);
    float a = inside * shown * mix(0.88, 0.97, uHi) + rim * shown * 0.95 + halo * halo * 0.22 * mix(0.5, 1.0, uHi) * shown + scan * (inside + halo);
    col = mix(col, light * 1.3, scan);
    col = mix(col, light, (1.0 - inside) * (1.0 - rim));
    gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uAlpha);
  }`;
const TETHER_FRAG = `#include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float uAlpha, uTime; uniform vec3 uTint; varying vec2 vUv;
  void main() {
    #include <logdepthbuf_fragment>
    float core = 1.0 - smoothstep(0.0, 0.5, abs(vUv.x - 0.5));
    float pulse = smoothstep(0.85, 1.0, fract(vUv.y * 1.5 - uTime * 0.45));
    vec3 light = mix(vec3(0.86, 0.95, 1.0), uTint, 0.25);
    gl_FragColor = vec4(light * 1.2, core * (0.35 + 0.65 * pulse) * (0.4 + 0.6 * vUv.y) * uAlpha);
  }`;
const HOLO_VERT = `${LOGV_H}
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }`;
async function buildPrints(k) {
  const s = STOPS[k];
  if (!s.media || PRINTS[k]) return;
  const P = (PRINTS[k] = { group: new THREE.Group(), cards: [], alpha: 0, t0: 0 });
  scene.add(P.group);
  const v = viewOf(s.view), h = THREE.MathUtils.degToRad(s.view.heading);
  const right = new THREE.Vector3(Math.cos(h), 0, Math.sin(h)), fwd = new THREE.Vector3(Math.sin(h), 0, -Math.cos(h));
  const cardH = s.view.dist * 0.11, gap = cardH * 0.2, pad = cardH * 0.12;
  const texes = await Promise.all(s.media.map((m) => printTex(m.type === "video" ? m.poster : m.thumb || m.src, m.type === "video", 0)));
  const widths = texes.map((t) => (t ? cardH * t.aspect : 0));
  const live = widths.filter((w) => w > 0).length;
  const total = widths.reduce((a, b) => a + b, 0) + (live - 1) * gap;
  const mid = v.target.clone().addScaledVector(fwd, s.view.dist * 0.15);
  const tint = new THREE.Color(CSSC[s.view.at] || "#e8c690");
  let off = -total / 2, n = 0;
  s.media.forEach((m, j) => {
    const tx = texes[j];
    if (!tx) return;
    const w = widths[j];
    const along = off + w / 2;
    off += w + gap;
    // the panels stand on a gentle arc that curves toward you at the ends
    const c = mid.clone().addScaledVector(right, along).addScaledVector(fwd, -Math.pow(along / Math.max(total, 1), 2) * total * 0.35);
    const ground = topAt(c.x, -c.z);
    const lift = cardH * 0.62;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: { map: { value: tx.t }, uAlpha: { value: 0 }, uHi: { value: 0 }, uReveal: { value: 0 }, uTime: U.uTime,
        uSize: { value: new THREE.Vector2(w, cardH) }, uPad: { value: pad }, uTint: { value: tint } },
      vertexShader: HOLO_VERT, fragmentShader: HOLO_FRAG,
    });
    const pivot = new THREE.Group();
    pivot.position.set(c.x, ground + lift + cardH / 2, c.z);
    const card = new THREE.Mesh(new THREE.PlaneGeometry(w + pad * 2, cardH + pad * 2), mat);
    card.userData = { k, j, media: m };
    card.renderOrder = 9;
    pivot.add(card);
    const tMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      uniforms: { uAlpha: { value: 0 }, uTime: U.uTime, uTint: { value: tint } }, vertexShader: HOLO_VERT, fragmentShader: TETHER_FRAG });
    const tether = new THREE.Mesh(new THREE.PlaneGeometry(cardH * 0.03, lift).translate(0, lift / 2, 0), tMat);
    tether.position.set(c.x, ground, c.z);
    tether.renderOrder = 8;
    P.group.add(pivot, tether);
    P.cards.push({ pivot, card, mat, tether, tMat, j, n: n++, phase: j * 1.9 + k, hi: 0, baseY: pivot.position.y, cardH });
  });
}
function highlightPrint(k, j) {
  const P = PRINTS[k];
  if (!P) return;
  for (const c of P.cards) c.target = c.j === j ? 1 : 0;
}
function stepPrints(dt) {
  const t = performance.now() / 1000;
  for (const [k, P] of Object.entries(PRINTS)) {
    // down among the plants the panels step away (they're sized for the stop's view, and would tower over the rows)
    const want = +k === state.i && !state.layers.beyond && camera.position.distanceTo(controls.target) > 140 ? 1 : 0;
    if (want && P.alpha < 0.02) P.t0 = t;
    P.alpha += (want - P.alpha) * (1 - Math.exp(-dt * 3));
    P.group.visible = P.alpha > 0.01;
    if (!P.group.visible) continue;
    for (const c of P.cards) {
      c.hi += ((c.target || 0) - c.hi) * (1 - Math.exp(-dt * 4));
      const rv = REDUCED ? 1 : THREE.MathUtils.clamp((t - P.t0 - 0.35 - c.n * 0.22) / 0.9, 0, 1);
      c.mat.uniforms.uReveal.value = 1 - Math.pow(1 - rv, 3);
      c.mat.uniforms.uAlpha.value = P.alpha;
      c.mat.uniforms.uHi.value = c.hi;
      c.tMat.uniforms.uAlpha.value = P.alpha * Math.min(1, rv * 2);
      // each panel turns to face you as you move, hovers a little, and the one you're reading steps forward
      const dx = camera.position.x - c.pivot.position.x, dz = camera.position.z - c.pivot.position.z;
      c.pivot.rotation.y = Math.atan2(dx, dz);
      c.pivot.position.y = c.baseY + (REDUCED ? 0 : Math.sin(t * 0.8 + c.phase) * c.cardH * 0.025) + c.hi * c.cardH * 0.08;
      c.pivot.scale.setScalar(1 + 0.1 * c.hi);
    }
  }
}
// click a print to open it
{
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  canvas.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
  canvas.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const P = PRINTS[state.i];
    if (!P || !P.group.visible) return;
    const hit = ray.intersectObjects(P.cards.map((c) => c.card), false)[0];
    if (!hit) return;
    const { media, j } = hit.object.userData;
    if (media.type === "video") carousels[state.i]?.show(j);
    else openPhoto(media.src, media.caption);
  });
}

function go(k) {
  k = THREE.MathUtils.clamp(k, 0, STOPS.length - 1);
  if (k === state.i) return;
  state.i = k;
  state.seen.add(k);
  state.user = false;
  state.drift = null;
  PLAY.t0 = performance.now();
  const s = STOPS[k];
  state.layers = { frame: false, campus: false, route: false, beyond: false, ...s.layers };
  syncLayers();
  sections.forEach((sec, j) => sec.classList.toggle("is-active", j === k));
  if (CARD_MODE()) scroller.scrollTop = 0;
  carousels.forEach((c, j) => c && c.setOn(j === k));
  buildPrints(k).then(() => carousels[k] && carousels[k].setOn(true));
  updateNow(s, k);
  $("#prev").disabled = k === 0;
  closerBtn.hidden = !(s.view && ((cropBytes && s.view.at === "farm") || s.view.at === "selib"));
  closerBtn.querySelector("span").textContent = s.view && s.view.at === "selib" ? "Down to the tents" : "Into the rows";
  $("#nextLabel").textContent = k === 0 ? "Begin" : k === STOPS.length - 1 ? "Start over" : "Next";
  dotsEl.querySelectorAll("button").forEach((b, j) => {
    b.toggleAttribute("aria-current", false);
    if (j === k) b.setAttribute("aria-current", "step");
    b.classList.toggle("seen", state.seen.has(j) && j !== k);
  });
  history.replaceState(null, "", "#" + s.id);
  if (s.frame) {
    const [x, y] = siteXY(s.view.at);
    goals.focus.set(x, -y, s.frame);
    goals.rot = -THREE.MathUtils.degToRad(s.view.heading);
    goals.focusAmt = 1;
  } else goals.focusAmt = 0;
  LENS.touched = false;
  setLens(k, "then", false);
  for (const [key, p] of Object.entries(pinEls)) {
    p.el.classList.toggle("on", s.view.at === key || (s.id === "popup" && key === "selib"));
  }
  // the route stop is a still, wide view of all the paths (no fly-along: it was too busy to present over)
  flyTo(viewOf(s.view), k === 0 ? 3200 : 2600);
}

// ---------------------------------------------------------------- about
$("#aboutBtn").addEventListener("click", () => {
  $("#aboutBody").innerHTML = `
    <p>A 3D walk through four places at UC Santa Cruz, the UCSC Farm, the Alan Chadwick Garden, the Produce Pop-Up and the Cowell Coffee Shop, and the city around them: a record of how my readings changed the way I frame the Farm in my own photos and video.</p>
    <h3>How to use it</h3>
    <ul><li>Scroll the story, or press Play the walk, and the map flies from place to place. Next and the dots work too.</li>
    <li>Glass panels in the map are photos and video, floating over the places they show. Most are mine, and the rest are credited in their captions. Click one to open it.</li>
    <li>On the Farm stops, Into the rows flies down to the beds. Each plant stands where its green shows in the 2025 aerial photo. Which crop grows in which row is my assumption, read from color and form and from what the Farm is known to grow (kale, carrots, dry-farmed tomatoes, lettuce, squash, strawberries, cut flowers, cabbage, cover crop), not the Farm’s planting plan.</li>
    <li>Drag to look around, scroll or pinch to zoom, right-drag or two-finger drag to move.</li>
    <li>Turn layers on and off at the top right of the map. The Return button brings back the stop’s view.</li></ul>
    <h3>Map data</h3>
    <ul>${S.credits.map((c) => `<li>${esc(c)}</li>`).join("")}<li>Each 3D tree stands where a crown shows in the 2025 photo, at the height the canopy map gives it. Its shape is a model, not a scan of that tree.</li><li>Grass and leaves are shown in their green season. The 2025 aerial photo was flown in dry summer, when the meadows are gold.</li><li>The ground is drawn 1.5 times taller than life so the hills read from the air. Buildings and trees keep their real heights. Tree heights come from a satellite and lidar model, so single trees can be off by a few meters.</li><li>Santa Cruz around campus: County of Santa Cruz 2025 aerial photos (down to about 12 cm per pixel in central Santa Cruz), streamed in as you fly closer. Every building’s roof is its own photo from that flight. Building heights and many roof shapes are measured from USGS 3DEP lidar (Santa Cruz County, 2020); where the lidar can’t see a roof, the shape is read from the light on it in the photo, an estimate. Wall colors and windows are illustrative.</li><li>The wharf, harbor jetties, bridges and the Farm’s fences: OpenStreetMap (© OpenStreetMap contributors). The lighthouse at Lighthouse Point and the Boardwalk’s beach arcade are simple hand models, not scans.</li><li>The Giant Dipper and the Double Shot tower: track lines from OpenStreetMap (© OpenStreetMap contributors), heights from the USGS 2020 lidar surface. The timber lattice is a pattern, not a scan.</li></ul>
    <h3>References</h3>
    <ul class="refs">${REFERENCES.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>`;
  overlayOpener = $("#aboutBtn");
  $("#about").hidden = false;
  $("#aboutClose").focus();
});
$("#aboutClose").addEventListener("click", () => closeOverlay("#about"));
$("#about").addEventListener("click", (e) => { if (e.target.id === "about") closeOverlay("#about"); });
$("#lbClose").addEventListener("click", () => closeOverlay("#lightbox"));
$("#lightbox").addEventListener("click", (e) => { if (e.target.closest(".lb-img") && e.target.tagName !== "IMG" && e.target.tagName !== "VIDEO") closeOverlay("#lightbox"); });
addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeOverlay("#lightbox"); closeOverlay("#about"); return; }
  if (!$("#lightbox").hidden || !$("#about").hidden) return;
  if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); pause(); scrollToStop(state.i + 1); startClock(); }
  if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); pause(); scrollToStop(state.i - 1); }
  if ((e.key === "s" || e.key === "S") && STOPS[state.i].captions) {
    const m = sections[state.i].querySelector(".lens").dataset.mode;
    setLens(state.i, m === "then" ? "now" : "then", true);
  }
  if (e.key === "p" || e.key === "P") { play(!PLAY.on); startClock(); }
  if ((e.key === "t" || e.key === "T") && PRESENT) $("#clock").hidden = !$("#clock").hidden;
  if (e.key === " " && e.target === document.body) { e.preventDefault(); play(!PLAY.on); }
});

// user takes the camera: stop any flight
controls.addEventListener("start", () => {
  pause();
  state.anim = null;
  state.routeAnim = null;
  state.user = true;
  $("#hint").classList.add("gone");
});

// ---------------------------------------------------------------- frame loop
const goals = { focus: new THREE.Vector3(0, 0, 4000), focusAmt: 0, rot: 0 };
const cur = { buildingTint: 0, frame: 0, route: 0, beyond: 0, crate: 0 };
const bHot = new THREE.Color(0xf0a060);
let frameNo = 0, shadowHalf = 0;
const fogBase = FOG.clone(), fogWarm = new THREE.Color(0xc9b49a);
function approach(key, goal, dt, rate = 3) { cur[key] += (goal - cur[key]) * (1 - Math.exp(-dt * rate)); return cur[key]; }

// wide screens: the map fills the screen and the story floats as a card on the left, so the view is shifted right by
// half the card: each stop and its photo panels sit in the open part of the map, not under the card
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  VIEW_H = h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  if (CARD_MODE()) {
    const card = document.getElementById("story").getBoundingClientRect();
    camera.setViewOffset(w, h, -Math.round((card.right) / 2), 0, w, h);
  } else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  for (const m of fatMats) m.resolution.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
  for (const { m } of FR.lines) m.resolution.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
}
new ResizeObserver(resize).observe(stage);
new ResizeObserver(resize).observe(document.getElementById("story"));
resize();

let last = performance.now();
let WARM = false; // true only while warmUp has every hidden object switched on for the async compile
const proj = new THREE.Vector3();
let lastInput = 0;
for (const ev of ["pointerdown", "pointermove", "wheel", "keydown", "touchstart"]) addEventListener(ev, (e) => { if (ev !== "pointermove" || e.buttons) lastInput = performance.now(); }, { passive: true });
// Frame pacing. The scene can't hold 120 fps, and frames landing at uneven times (8, 16, 25 ms...) read as
// judder. On a high-refresh screen, draw on every other refresh: a steady 60. ?fps=max turns this off.
const PACE = { prev: 0, min: 99, interval: 0, last: -1e9, off: new URLSearchParams(location.search).get("fps") === "max" };
if (!PACE.off && REFRESH.min < 11) { PACE.min = REFRESH.min; PACE.interval = 1000 / 60; }
function paceSkip(now) {
  const d = now - PACE.prev; PACE.prev = now;
  if (d > 4 && d < PACE.min) { PACE.min = d; PACE.interval = !PACE.off && d < 11 ? 1000 / 60 : 0; }
  if (!PACE.interval || now - PACE.last >= PACE.interval - 3) { PACE.last = now; return false; }
  return true;
}
const SH_R = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
const SH_U = new THREE.Vector3().crossVectors(sunDir, SH_R).normalize(), SH_P = new THREE.Vector3();
function snapShadow(target) {
  const texel = (2 * shadowHalf) / sun.shadow.mapSize.x;
  const r = Math.round(target.dot(SH_R) / texel) * texel, u = Math.round(target.dot(SH_U) / texel) * texel;
  SH_P.copy(SH_R).multiplyScalar(r).addScaledVector(SH_U, u).addScaledVector(sunDir, target.dot(sunDir));
  sun.target.position.copy(SH_P);
  sun.position.copy(SH_P).addScaledVector(sunDir, 5000);
}
// One look at the frame rate in the first seconds of the walk: if this machine can't keep up at full
// resolution, step down once, then leave it alone.
function calibrate(now, dt) {
  const C = QUALITY.cal;
  if (!C.t0) { C.t0 = now; C.sum = 0; C.n = 0; return; }
  C.sum += dt; C.n++;
  if (now - C.t0 < 2500) return;
  const ms = (C.sum / C.n) * 1000;
  if (ms > 21 && QUALITY.pr > 0.8 && C.steps < 2 && !(PR_ASK > 0)) {
    QUALITY.pr = Math.max(0.75, +(QUALITY.pr * 0.78).toFixed(2));
    renderer.setPixelRatio(QUALITY.pr);
    resize(); // fat-line resolutions follow the new pixel ratio
    C.steps++; C.t0 = 0;
  } else QUALITY.cal = null;
}
const PERF = new URLSearchParams(location.search).has("perf") ? { slow: [], mark: 0, parts: {} } : null;
const pmark = (k) => { if (!PERF) return; const t = performance.now(); PERF.parts[k] = (PERF.parts[k] || 0) + t - PERF.mark; PERF.mark = t; };
function frame(now) {
  if (paceSkip(now)) { requestAnimationFrame(frame); return; }
  // while warmUp compiles, freeze the map (no LOD changes, no draws that would force half-linked programs); the story stays live
  if (WARM) { for (const c of carousels) c && c.tick && c.tick(now); last = now; requestAnimationFrame(frame); return; }
  if (PERF) { PERF.parts = {}; PERF.mark = PERF.t0 = performance.now(); PERF.prog = renderer.info.programs.length; PERF.tex = renderer.info.memory.textures; PERF.geo = renderer.info.memory.geometries; }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  U.uTime.value = now / 1000;
  stepAnim(now);
  stepRoute(now);
  stepPlay(now);
  pmark("steps");
  stepPrints(dt); pmark("prints");
  stepFades(); stepCityFades(); stepGrass(dt);
  updateCrops(dt); pmark("crops");
  for (const c of carousels) c && c.tick(now);
  { const ls = STOPS[state.i]; if (ls && ls.captions && !LENS.touched && now - PLAY.t0 > LENS_FLIP_MS && sections[state.i].querySelector(".lens").dataset.mode === "then") setLens(state.i, "now", false); }
  if (!state.anim && !state.routeAnim) {
    // a slow, filmed drift while you read: a few degrees around the place and a gentle push in
    if (!state.user && !REDUCED) {
      if (!state.drift) state.drift = { base: currentView(), t0: now };
      const D = state.drift, t = (now - D.t0) / 1000, ease = Math.min(1, t / 3);
      if (state.i === 0) place({ ...D.base, heading: D.base.heading + t * 2.2 });
      else place({ ...D.base, heading: D.base.heading + ease * 7 * Math.sin(t * 0.09), dist: D.base.dist * (1 - ease * 0.035 * (1 - Math.cos(t * 0.11))) });
    }
    controls.update();
  } else state.drift = null;
  // clamp the camera target to the model
  controls.target.x = THREE.MathUtils.clamp(controls.target.x, C.xmin + 300, C.xmax - 300);
  controls.target.z = THREE.MathUtils.clamp(controls.target.z, -(C.ymax - 300), -(C.ymin + 300));

  const L = state.layers;
  // frame
  U.uFocus.value.x += (goals.focus.x - U.uFocus.value.x) * (1 - Math.exp(-dt * 2.5));
  U.uFocus.value.y += (goals.focus.y - U.uFocus.value.y) * (1 - Math.exp(-dt * 2.5));
  U.uFocus.value.z += (goals.focus.z - U.uFocus.value.z) * (1 - Math.exp(-dt * 1.6));
  { const dr = Math.atan2(Math.sin(goals.rot - U.uFrameRot.value), Math.cos(goals.rot - U.uFrameRot.value)); U.uFrameRot.value += dr * (1 - Math.exp(-dt * 2)); }
  // down among the plants the frame lets go: up close it's just the Farm, in its own light
  const closeK = THREE.MathUtils.smoothstep(camera.position.distanceTo(controls.target), 90, 240);
  U.uFocusAmt.value += (goals.focusAmt * (L.beyond ? 0 : 1) * closeK - U.uFocusAmt.value) * (1 - Math.exp(-dt * 2));
  U.uBeyond.value = approach("beyond", L.beyond ? 1 : 0, dt, 1.4);
  const fr = approach("frame", L.frame ? 1 : 0, dt);
  updateFrameLines(0); // the frame is now light cast on the land, trees and roofs (see FRAME_GLSL)
  {
    const s = STOPS[state.i] || {};
    const t = now / 1000;
    for (const b of BEACON) {
      const active = s.view && (s.view.at === b.key || (s.id === "popup" && b.key === "selib"));
      b.on += ((active ? 1 : 0.5) - b.on) * (1 - Math.exp(-dt * 2.5));
      const vis = fr * (1 - cur.beyond);
      // shafts are for finding places from afar; they thin out as you arrive, while the iris opens
      const near = THREE.MathUtils.smoothstep(camera.position.distanceTo(b.beam.position), 200, 900);
      // once you're at a stop and the prints are up, the iris marks the spot and the shaft steps back
      const pr = active && PRINTS[state.i] ? PRINTS[state.i].alpha : 0;
      b.shaftMat.uniforms.uAlpha.value = vis * b.on * (0.25 + 0.75 * near) * (1 - 0.85 * pr);
      // the ground ring is for finding the stop from above; down among the beds it gets out of the way
      b.irisMat.uniforms.uAlpha.value = vis * b.on * THREE.MathUtils.smoothstep(camera.position.distanceTo(b.iris.position), 90, 260);
      b.irisMat.uniforms.uOpen.value += ((active ? 0.82 : 0.32) - b.irisMat.uniforms.uOpen.value) * (1 - Math.exp(-dt * 0.8));
      b.iris.scale.setScalar(THREE.MathUtils.clamp(camera.position.distanceTo(b.iris.position) * 0.05, 35, 140));
    }
  }
  // outlines and the route are map devices: down at ground level they would cut through the scene
  const groundK = THREE.MathUtils.smoothstep(camera.position.distanceTo(controls.target), 60, 200);
  for (const o of Object.values(outlines)) setLineOpacity(o, fr * 0.95 * groundK);
  for (const c of caseLines) setLineOpacity(c, fr * 0.45 * groundK);
  let rt = approach("route", L.route ? 1 : 0, dt);
  // the route is a map device: down at street level it would cut through the scene
  rt *= groundK;
  setLineOpacity(routeCase, rt * 0.55);
  setLineOpacity(routeBase, rt);
  setLineOpacity(routeDash, rt * 0.9);
  if (!REDUCED) routeDash.material.dashOffset -= dt * 70;
  for (const [c, b, d] of sideRoutes) {
    setLineOpacity(c, rt * 0.5); setLineOpacity(b, rt * 0.9); setLineOpacity(d, rt * 0.8);
    if (!REDUCED) d.material.dashOffset -= dt * 70;
  }
  crate.material.opacity = approach("crate", state.routeAnim ? 1 : 0, dt, 5);
  const bt = approach("buildingTint", L.campus ? 1 : 0, dt);
  for (const m of buildingMats) m.emissive.copy(bHot).multiplyScalar(bt * 0.16);
  scene.fog.color.copy(fogBase).lerp(fogWarm, cur.beyond);

  // keep the camera above the trees and roofs
  const floorY = topAt(camera.position.x, -camera.position.z) + 6;
  if (camera.position.y < floorY) camera.position.y = floorY;
  if (!LOGZ) { // near plane follows the height over the highest ground nearby: depth precision where it's needed
    const p = camera.position, x = p.x, y = -p.z, r = THREE.MathUtils.clamp(p.y - topAt(x, y), 10, 400);
    let g = topAt(x, y);
    for (const [u, w] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g = Math.max(g, topAt(x + u * r, y + w * r));
    const nr = THREE.MathUtils.clamp((p.y - g) * 0.15, 1, 250);
    if (Math.abs(nr - camera.near) > camera.near * 0.1) { camera.near = nr; camera.updateProjectionMatrix(); }
  }
  pmark("scene");
  updateFrustum();
  qtSelect(lodK()); pmark("qt");
  if (frameNo++ % 6 === 0) { updateLOD(); pmark("lod"); updateMini(); updateGrass(); pmark("grass"); }

  const flying = !!(state.anim || state.routeAnim);
  // sun shadows follow the view's centre. The shadow camera moves only on frames that redraw the shadow map,
  // so shadows stay put on the ground in between; it snaps to whole shadow texels, so edges don't crawl.
  if (!PHONE) {
    const dist = camera.position.distanceTo(controls.target);
    const shKey = Math.round(controls.target.x / 3) + "," + Math.round(controls.target.z / 3) + "," + Math.round(Math.log2(dist) * 4);
    const due = flying ? frameNo % 3 === 0 && shKey !== frame.shKey : shKey !== frame.shKey || frameNo % 120 === 0;
    if (due) {
      const half = THREE.MathUtils.clamp(dist * 0.75, 140, 1700);
      if (Math.abs(half - shadowHalf) > shadowHalf * 0.08) {
        shadowHalf = half;
        const sc = sun.shadow.camera;
        sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
        sc.updateProjectionMatrix();
        sun.shadow.normalBias = (half / 4096) * 3;
      }
      snapShadow(controls.target);
      renderer.shadowMap.needsUpdate = true;
      frame.shKey = shKey;
    }
  }
  if (!stepUploads(flying, dt * 1000)) stepCityUploads(flying, dt * 1000);
  qtUploads(dt * 1000);
  runJobs(PHONE ? 2 : flying ? 3 : 5);
  // resolution is set once, early (calibrate); a mid-walk change is a visible blur and a 100+ ms stall
  if (QUALITY.cal) calibrate(now, dt);

  pmark("pre");
  clouds.visible = camera.position.y < 1550; // from above they'd only be drawn to be hidden
  renderer.render(scene, camera);
  pmark("render");
  if (PERF) {
    const total = performance.now() - PERF.t0;
    if (total > 20) PERF.slow.push({ t: Math.round(now), stop: state.i, fly: state.anim || state.routeAnim ? 1 : 0, total: Math.round(total),
      parts: Object.fromEntries(Object.entries(PERF.parts).filter(([, v]) => v > 1.5).map(([k, v]) => [k, Math.round(v)])),
      newPrograms: renderer.info.programs.length - PERF.prog, newTex: renderer.info.memory.textures - PERF.tex, newGeo: renderer.info.memory.geometries - PERF.geo });
  }

  // pins
  const w = stage.clientWidth, h = stage.clientHeight;
  for (const [key, p] of Object.entries(pinEls)) {
    proj.copy(p.pos).project(camera);
    const behind = proj.z > 1 || proj.x < -1.1 || proj.x > 1.1 || proj.y < -1.1 || proj.y > 1.1;
    // map labels step aside while my photo prints are up: text never sits on a photo
    const printsUp = PRINTS[state.i] && PRINTS[state.i].alpha > 0.15;
    const show = !behind && L.frame && !L.beyond && !printsUp;
    p.el.classList.toggle("hidden", !show);
    const px = ((proj.x + 1) / 2) * w - 9, py = ((1 - proj.y) / 2) * h - 9;
    if (!behind) p.el.style.transform = `translate3d(${px}px, ${py}px, 0)`;
    p.box = show ? [px, py, px + (p.lw ||= p.el.offsetWidth || 120), py + 22] : null;
  }
  // labels never pile up or run off the map: a label that would overlap another, or the edge, shows only its dot
  {
    const shown = [];
    for (const p of Object.values(pinEls)) {
      if (!p.box) { p.el.classList.remove("dot"); continue; }
      const [a, b, c, d] = p.box;
      const clash = c > w - 8 || shown.some(([e, f, g, hh]) => a < g + 6 && c + 6 > e && b < hh && d > f);
      p.el.classList.toggle("dot", clash && !p.el.classList.contains("on"));
      if (!clash || p.el.classList.contains("on")) shown.push(p.box);
    }
  }
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- presenter clock (starts on the first step past the title)
const CLOCK = { t0: 0, el: null };
function startClock() {
  if (!PRESENT || CLOCK.t0) return;
  CLOCK.t0 = performance.now();
  const tick = () => {
    const sec = Math.floor((performance.now() - CLOCK.t0) / 1000);
    CLOCK.el.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    CLOCK.el.dataset.warn = sec >= 225 ? "stop" : sec >= 195 ? "wrap" : "";
    setTimeout(tick, 250);
  };
  tick();
}
if (PRESENT) {
  CLOCK.el = document.createElement("p");
  CLOCK.el.id = "clock";
  CLOCK.el.className = "clock";
  CLOCK.el.textContent = "0:00";
  CLOCK.el.title = "Presenter clock: T hides it";
  $("#aboutBtn").after(CLOCK.el); // in the story header, never over the map or a photo
  $("#next").addEventListener("click", startClock);
  $("#play").addEventListener("click", startClock);
  stopsEl.querySelector('[data-a="play"]')?.addEventListener("click", startClock);
  let idleT = 0;
  addEventListener("pointermove", () => { document.body.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add("idle"), 2500); });
  // warm the cache so no photo or clip has to load in front of the class
  addEventListener("load", () => setTimeout(() => {
    for (const s of STOPS) for (const m of s.media || []) [m.thumb, m.poster, m.type === "video" ? m.src : null].filter(Boolean).forEach((u) => fetch(u).catch(() => {}));
  }, 4000));
}

// ---------------------------------------------------------------- warm-up
// Everything the walk will need is built while the loading screen is up, its shaders compile off the main
// thread, and one hidden full draw sends its textures and buffers to the GPU. Nothing builds, compiles or
// uploads for the first time in the middle of a flight (that was a 150 ms freeze).
// the Boardwalk's Giant Dipper (white timber lattice under a red track) and the Double Shot tower: track lines from
// OpenStreetMap, heights from the 2020 lidar surface (tools/rides.py). The lattice is a pattern, not a scan.
async function buildRides() {
  if (PHONE) return;
  const R = await takeJSON(DV("data/rides.json")).catch(() => null);
  if (!R) return;
  // lattice: posts, ledgers and X-braces; one tile is 3 m along by 3.6 m up
  const [cv, g] = makeCanvas(256, 256);
  g.fillStyle = "#000"; g.fillRect(0, 0, 256, 256); g.fillStyle = g.strokeStyle = "#fff";
  for (const x of [0, 128, 256]) g.fillRect(x - 7, 0, 14, 256);
  for (const y of [0, 128, 256]) g.fillRect(0, y - 6, 256, 12);
  g.lineWidth = 8;
  for (const [cx, cy] of [[0, 0], [128, 0], [0, 128], [128, 128]]) { g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 128, cy + 128); g.moveTo(cx + 128, cy); g.lineTo(cx, cy + 128); g.stroke(); }
  const cover = new THREE.CanvasTexture(cv);
  cover.wrapS = cover.wrapT = THREE.RepeatWrapping; cover.anisotropy = MAX_ANISO; cover.colorSpace = THREE.NoColorSpace;
  // white at every mip (no map, no alpha test): far off the lattice becomes a steady see-through veil, not sparkle
  const latMat = twoSided(landShader(lam({ color: 0xece8df, alphaMap: cover, side: THREE.DoubleSide, alphaToCoverage: true }), "rideLattice", 1));
  if (!renderer.getContext().getParameter(renderer.getContext().SAMPLES)) latMat.alphaTest = 0.35; // no MSAA: alpha-to-coverage does nothing
  const solidMat = landShader(lam({ vertexColors: true, side: THREE.DoubleSide }), "rideSolid", 1);
  const L = { p: [], n: [], uv: [], i: [] }, Sd = { p: [], n: [], c: [], i: [] };
  const RED = new THREE.Color(0xa8322b), DECK = new THREE.Color(0x8a3b31), WHITE = new THREE.Color(0xf1efe9);
  R.tracks.forEach((t, w) => {
    const n = t.length / 3; let along = 0;
    const lat0 = L.p.length / 3, band0 = Sd.p.length / 3;
    for (let k = 0; k < n; k++) {
      const x = t[k * 3], y = t[k * 3 + 1], h = t[k * 3 + 2];
      const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1);
      let tx = t[b * 3] - t[a * 3], ty = t[b * 3 + 1] - t[a * 3 + 1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      if (k) along += Math.hypot(x - t[(k - 1) * 3], y - t[(k - 1) * 3 + 1]);
      const g0 = groundY(x, y), top = g0 + h + 0.04 * w; // the offset keeps overlapping decks from fighting
      // lattice: one wall on the centreline, ledgers level (v from world height)
      const nl = new THREE.Vector3(-ty * 0.45, 0.89, -tx * 0.45).normalize();
      for (const Y of [g0 - 1.5, top - 0.9]) { L.p.push(x, Y, -y); L.n.push(nl.x, nl.y, nl.z); L.uv.push(along / 3, Y / 3.6); }
      // red band and deck
      for (const Y of [top - 0.9, top]) { Sd.p.push(x, Y, -y); Sd.n.push(-ty, 0, -tx); Sd.c.push(RED.r, RED.g, RED.b); }
      for (const sgn of [-1, 1]) { Sd.p.push(x - sgn * ty * 0.6, top, -(y + sgn * tx * 0.6)); Sd.n.push(0, 1, 0); Sd.c.push(DECK.r, DECK.g, DECK.b); }
    }
    for (let k = 0; k < n - 1; k++) {
      const a = lat0 + k * 2; L.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      const s0 = band0 + k * 4, s1 = s0 + 4;
      Sd.i.push(s0, s1, s0 + 1, s0 + 1, s1, s1 + 1);           // band
      Sd.i.push(s0 + 2, s1 + 2, s0 + 3, s0 + 3, s1 + 2, s1 + 3); // deck
    }
  });
  const mk = (A, attrs, mat, cast) => {
    const geo = new THREE.BufferGeometry();
    for (const [k, v, sz] of attrs) geo.setAttribute(k, new THREE.Float32BufferAttribute(v, sz));
    geo.setIndex(A.i); geo.computeBoundingSphere();
    return geo;
  };
  const parts = [];
  if (Sd.p.length) parts.push(mk(Sd, [["position", Sd.p, 3], ["normal", Sd.n, 3], ["color", Sd.c, 3]]).toNonIndexed());
  for (const [x, y, h] of R.towers || []) { // mast, cap, seat ring
    const g0 = groundY(x, y);
    for (const [w, hh, yc] of [[1.8, h + 1.5, g0 - 1.5 + (h + 1.5) / 2], [3, 2.4, g0 + h - 1.2], [5, 1.6, g0 + 2.8]]) {
      const bx = new THREE.BoxGeometry(w, hh, w).toNonIndexed(); bx.translate(x, yc, -y); bx.deleteAttribute("uv");
      bx.setAttribute("color", new THREE.Float32BufferAttribute(new Array(bx.attributes.position.count).fill(0).flatMap(() => [WHITE.r, WHITE.g, WHITE.b]), 3));
      parts.push(bx);
    }
  }
  if (L.p.length) {
    const m = new THREE.Mesh(mk(L, [["position", L.p, 3], ["normal", L.n, 3], ["uv", L.uv, 2]]), latMat);
    m.castShadow = false; m.receiveShadow = !PHONE; scene.add(m);
  }
  if (parts.length) {
    const m = new THREE.Mesh(mergeGeometries(parts), solidMat);
    m.castShadow = m.receiveShadow = !PHONE; scene.add(m);
  }
}
async function warmUp() {
  setLoading("Getting the walk ready");
  try { await buildStructures(); } catch (e) { console.warn("structures", e); }
  try { await loadCity(); } catch (e) { console.warn("city", e); }
  try { await buildRides(); } catch (e) { console.warn("rides", e); }
  if (cropBytes && !CROP.ready) buildCrops();
  // one tile's trees at both levels: every other tile reuses these shaders
  const has = (t) => { const i = t.r * TL.cols + t.c; return TR.offsets[i + 1] - TR.offsets[i] > 50; };
  const farm = new THREE.Vector3(S.sites.farm[0], 0, -S.sites.farm[1]);
  const wt = tiles.filter(has).sort((a, b) => a.center.distanceTo(farm) - b.center.distanceTo(farm))[0];
  // ...plus the tiles over both gardens, whose orchards add fruit and their own shadow variants
  const inTile = (t, [x, y]) => x >= E.xmin + t.c * TW && x < E.xmin + (t.c + 1) * TW && y <= E.ymax - t.r * TH && y > E.ymax - (t.r + 1) * TH;
  const gardenTiles = ["farm", "chadwick"].map((k) => S.sites[k] && tiles.find((t) => inTile(t, S.sites[k]))).filter(Boolean);
  for (const t of new Set([wt, ...gardenTiles].filter(Boolean))) for (const lvl of [1, 2]) if (!t.trees[lvl]) { t.trees[lvl] = buildTrees(t, lvl); scene.add(t.trees[lvl]); t.trees[lvl].visible = false; }
  const ch = FAR.chunks.find((c) => !c.built);
  if (ch) { buildFarChunk(ch); ch.group.visible = false; }
  await Promise.all(STOPS.map((s, k) => buildPrints(k)));
  // one hidden grass tuft, so the grass shader compiles now, not on the first low pass over a meadow
  const grassProbe = GRASS.geo ? new THREE.InstancedMesh(GRASS.geo, grassLodMat({ value: new THREE.Vector3(1, 1, 0) }), 1) : null;
  if (grassProbe) { grassProbe.setColorAt(0, new THREE.Color(1, 1, 1)); grassProbe.receiveShadow = !PHONE; grassProbe.visible = false; scene.add(grassProbe); } // same variant as real cells
  const flipped = [], culled = [];
  WARM = true;
  try {
    scene.traverse((o) => {
      if (!o.visible) { flipped.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    });
    try { await Promise.race([renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, 8000))]); } catch (e) { console.warn("compile", e); }
    renderer.shadowMap.needsUpdate = true; // the shadow pass's depth programs too (crops etc.), or they compile on the first flight
    renderer.render(scene, camera);        // the one hidden full draw: every texture and buffer goes up now
  } finally {
    for (const o of flipped) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    WARM = false;
  }
  updateLOD(); // re-apply LOD and streaming right away
  if (grassProbe) scene.remove(grassProbe);
}

// ---------------------------------------------------------------- start
const startId = location.hash.slice(1);
const startIdx = atLine ? atLine.k : Math.max(0, STOPS.findIndex((s) => s.id === startId)); // where they were reading, or the stop in the address
place(viewOf({ ...STOPS[0].view, dist: STOPS[0].view.dist * 1.25, pitch: 62 }));
go(startIdx);
if (atLine) {
  const el = [...sections[startIdx].querySelectorAll(LINES)].find((e) => e.textContent === atLine.text);
  if (el) scroller.scrollTop += lineY(el) - atLine.y;
} else if (startIdx > 0) requestAnimationFrame(() => (scroller.scrollTop = stopTop(startIdx)));
U.uFocus.value.set(goals.focus.x, goals.focus.y, goals.focus.z);
U.uFrameRot.value = goals.rot;
requestAnimationFrame((t) => { last = t; frame(t); });
await warmUp();
$("#loading").classList.add("done"); document.body.classList.remove("is-loading");
QUALITY.cal = { t0: 0, steps: 0 };
window.__wtf = { DBG, PERF, state, camera, controls, go, STOPS, routeBase, routeDash, outlines, cur, U, tiles, LOD, renderer, scene, sun, sunDir, topAt, place, currentView, QT };
