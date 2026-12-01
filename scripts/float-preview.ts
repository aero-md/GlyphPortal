/**
 * Fabrique les boucles de mini-prévisu de Float (Haloglyph), au format du
 * Glyph Museum — une par appareil.
 *
 *     bun run scripts/float-preview.ts
 *
 * Les quatre modes à la suite, dans l'ordre de l'appui long :
 *
 * 1. Port de `PlumbDemo.kt` pour le niveau — un téléphone qu'on redresse, une
 *    bulle qui se pose dans la couronne, et qui repart.
 * 2. Un tour de boussole complet à un rythme choisi pour la vignette et non
 *    pour le hub de l'app : à 9°/s comme sur l'appareil, le tour prendrait
 *    quarante secondes.
 * 3. Port de `GForceDemo.kt` pour la bille du G-Meter : un tour de circuit,
 *    freinages dégressifs et virages qui se recouvrent plutôt qu'une arche
 *    isolée par axe. Seize secondes.
 * 4. Les pics de ce tour. Le (3) les affiche d'un coup, dans les quatre
 *    coins, tenus quatre secondes — le temps de les lire, comme un appui long
 *    sur l'appareil laisserait le temps de le faire. Le (4a) Pro les fait
 *    défiler un par un (voir `compact` dans `gforceRender.ts`) ; la boucle y
 *    tient donc un cycle complet — `PEAK_PER * 4` — pour montrer les quatre
 *    avant de reboucler.
 *
 * Les deux derniers viennent de l'ancien `scripts/gforce-preview.ts`, repris
 * tels quels quand le G-Meter est devenu un mode de Float (19.11.2026) et
 * supprimé avec lui : la boucle de Float s'arrêtait jusque-là après la
 * boussole, et celle du G-Meter vivait dans un `gforce.json` à part. Les
 * trames sont les mêmes, à la trame près, que les deux anciennes boucles mises
 * bout à bout.
 *
 * Les deux appareils rejouent la même scène : `render.ts` et `gforceRender.ts`
 * basculent seuls sur leur rendu compact (couronne en losanges, boussole à
 * répères et lettre centrale, pics qui défilent) selon `device.id`, il n'y a
 * rien de plus à écrire ici pour le (4a) Pro que la durée des pics.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

Bun.plugin({
  name: "hors-vite",
  setup(build) {
    build.onResolve({ filter: /^\$lib(\/|$)/ }, (args) => ({
      path: path.join(ROOT, "src/lib", args.path.slice("$lib".length)),
    }));
    build.onLoad({ filter: /\.(webp|png|jpe?g|svg)$/ }, () => ({
      contents: 'export default "";',
      loader: "js",
    }));
  },
});

const { DEVICES } = await import("../src/lib/index");
const { PlumbRenderer } = await import("../src/routes/float/lib/render");
const { PlumbScale, RANGES, Heading } = await import("../src/routes/float/lib/engine");
const { PEAK_PER } = await import("../src/routes/float/lib/gforceRender");

const FPS = 25;
const MS = Math.round(1000 / FPS);

const LEVEL_PERIOD = 7;
const MAX_TILT = 6;
const WOBBLE = 0.12;
const WOBBLE_TURNS = 3;
const SWIVEL = 0.7;
const START_ANGLE = 0.8;
const range = RANGES.normale;

function levelReadingAt(seconds: number) {
  const phase = (seconds / LEVEL_PERIOD) % 1;
  const approach = 0.5 + 0.5 * Math.cos(2 * Math.PI * phase);
  const wobble = 1 + WOBBLE * Math.sin(2 * Math.PI * WOBBLE_TURNS * phase);
  const tilt = Math.max(0, MAX_TILT * approach * approach * wobble);
  const direction = 2 * Math.PI * SWIVEL * phase + START_ANGLE;
  return {
    tiltDegrees: tilt,
    dirX: Math.cos(direction),
    dirY: Math.sin(direction),
    hasTilt: true,
    vertical: false,
    alongX: true,
    level: tilt <= PlumbScale.tolerance(range),
    heading: 0,
    hasHeading: false,
    headingTrusted: true,
  };
}

/** Un tour complet en quatre secondes — lisible en vignette, pas réaliste. */
const COMPASS_PERIOD = 4;
const COMPASS_RATE = 360 / COMPASS_PERIOD;

function compassReadingAt(seconds: number) {
  return {
    tiltDegrees: 0,
    dirX: 0,
    dirY: 0,
    hasTilt: true,
    vertical: false,
    alongX: true,
    level: false,
    heading: Heading.normalize(seconds * COMPASS_RATE),
    hasHeading: true,
    headingTrusted: true,
  };
}

/* --- G-Meter : un tour de circuit, puis ses pics --- */

const RIDE_PERIOD = 16;

/** `[début, fin, amplitude signée en g]` — voir `GForceDemo.kt`. */
type Arc = [number, number, number];

/**
 * Freinage (positif) et accélération (négatif) : lancer, freinage dégressif
 * du premier virage, remise de gaz, léger coup de frein pour la chicane,
 * longue accélération, gros freinage de l'épingle, remise de gaz en sortie.
 */
const FRONT: Arc[] = [
  [0.0, 0.09, -0.35],
  [0.09, 0.2, 1.1],
  [0.23, 0.33, -0.55],
  [0.39, 0.44, 0.4],
  [0.48, 0.52, 0.25],
  [0.56, 0.71, -0.75],
  [0.73, 0.87, 1.3],
  [0.89, 0.98, -0.5],
];

/**
 * Latéral : entrée du premier virage, léger contre-braquage en sortie,
 * chicane gauche-droite franche, un appui avant l'épingle, l'épingle
 * elle-même — qui recouvre la fin du gros freinage — puis la sortie.
 */
const RIGHT: Arc[] = [
  [0.13, 0.29, 0.85],
  [0.29, 0.35, -0.15],
  [0.43, 0.49, -0.9],
  [0.49, 0.55, 0.9],
  [0.65, 0.75, 0.55],
  [0.75, 0.91, -1.05],
  [0.91, 0.98, 0.2],
];

function bump(phase: number, from: number, to: number): number {
  if (phase < from || phase > to) return 0;
  return Math.sin((Math.PI * (phase - from)) / (to - from));
}

function sumOf(arcs: Arc[], phase: number): number {
  let v = 0;
  for (const [from, to, amp] of arcs) v += amp * bump(phase, from, to);
  return v;
}

function peakOf(arcs: Arc[], positive: boolean): number {
  let best = 0;
  for (const [, , amp] of arcs) if (positive ? amp > 0 : amp < 0) best = Math.max(best, Math.abs(amp));
  return best;
}

function rideReadingAt(seconds: number) {
  const phase = (seconds / RIDE_PERIOD) % 1;
  return {
    towardFront: sumOf(FRONT, phase),
    towardRight: sumOf(RIGHT, phase),
    hasFix: true,
    front: peakOf(FRONT, true),
    rear: peakOf(FRONT, false),
    left: peakOf(RIGHT, false),
    right: peakOf(RIGHT, true),
  };
}

/** Une lecture de pose quelconque : le niveau et la boussole ne la regardent pas en G-Meter. */
const NO_POSE = compassReadingAt(0);

function toP(device: (typeof DEVICES)[number], values: Float32Array): number[] {
  return device.inside.map((i) => {
    const v = values[i];
    return v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
  });
}

function makeFrames() {
  const frames: { p: number[]; d: number }[] = [];
  function push(p: number[]): void {
    const last = frames[frames.length - 1];
    if (last && last.p.length === p.length && last.p.every((v, i) => v === p[i])) {
      last.d += MS;
      return;
    }
    frames.push({ p, d: MS });
  }
  return { frames, push };
}

for (const device of DEVICES) {
  const renderer = new PlumbRenderer(device);
  const { frames, push } = makeFrames();

  for (let f = 0; f * (1 / FPS) < LEVEL_PERIOD; f++) {
    const t = f / FPS;
    push(toP(device, renderer.renderLevel(levelReadingAt(t), range)));
  }

  for (let f = 0; f * (1 / FPS) < COMPASS_PERIOD; f++) {
    const t = f / FPS;
    push(toP(device, renderer.renderCompass(compassReadingAt(t), t)));
  }

  /* Le G-Meter passe par `render()` et non par un renderer à lui : c'est
     `PlumbRenderer` qui délègue, comme sur la page. */
  for (let f = 0; f * (1 / FPS) < RIDE_PERIOD; f++) {
    push(toP(device, renderer.render(NO_POSE, rideReadingAt(f / FPS), "vif", range)));
  }

  const peaks = rideReadingAt(RIDE_PERIOD - 0.01);
  /* Un cycle complet du défilement compact sur le (4a) Pro, quatre secondes
     tenues sur le (3) — voir l'en-tête du fichier. */
  const peaksFor = device.id === "phone4apro" ? PEAK_PER * 4 : 4;
  for (let f = 0; f * (1 / FPS) < peaksFor; f++) {
    push(toP(device, renderer.render(NO_POSE, peaks, "pics", range, f / FPS)));
  }

  const json = JSON.stringify({ v: 1, frames });
  const OUT = path.join(
    ROOT,
    "static/preview",
    device.id === "phone4apro" ? "float4apro.json" : "float.json",
  );

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, json);

  const total = frames.reduce((s, f) => s + f.d, 0);
  console.log(
    `${path.relative(ROOT, OUT)} — ${frames.length} trames, ${(total / 1000).toFixed(2)} s, ${(json.length / 1024).toFixed(0)} Ko`,
  );
}
