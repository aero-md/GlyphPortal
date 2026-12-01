/**
 * Fabrique les boucles de mini-prévisu de GlyphLapse, au format du Glyph
 * Museum — une par appareil.
 *
 *     bun run scripts/glyphlapse-preview.ts
 *
 * **Elle est jouée, pas dessinée**, comme celles de GlyphSlot et de Sonoglyph :
 * `breakdown` fait la décomposition calendaire, `LapseRenderer` dessine, et le
 * script ne fait qu'avancer une horloge — exactement ce que fait
 * `+page.svelte` à l'écran.
 *
 * **Un seul lapse**, celui de `defaultLapse` — fin d'année, Jours + sablier —
 * importé et non recopié : c'est celui sur lequel la préview interactive
 * ouvre. Elle en a fait tourner trois, avec le glissement de l'appui long
 * entre eux, jusqu'à ce que la préview abandonne les lapses multiples
 * (28.11.2026).
 *
 * Le (4a) Pro rejoue le même lapse dans le format dégradé que l'appareil
 * impose à l'écran — voir `compact` dans `render.ts` : Cycle, quel que soit
 * le format réglé.
 *
 * ## Ce que cette boucle a de particulier : elle vieillit
 *
 * Les deux autres mini-prévisus sont hors du temps — une machine à sous et un
 * sonomètre montrent la même chose quel que soit le jour. Ici les nombres
 * affichés sont ceux de **l'instant où le fichier a été généré** : « J-144 »
 * restera J-144 pendant que la vraie échéance approche.
 *
 * Il n'y a pas de contournement possible dans un fichier de trames — un dessin
 * du Glyph Museum ne calcule rien, il rejoue des consignes de LED. La régénérer
 * fait partie de la mise en ligne, au même titre que la construction du site.
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/* Même greffon que les deux autres générateurs : `$lib` est un alias résolu par
   SvelteKit, et le catalogue d'appareils importe des photos dont on n'a que
   faire ici. Posé avant le premier import du moteur. */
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
const { breakdown, defaultLapse } = await import("../src/routes/glyphlapse/lib/lapse");
const { LapseRenderer } = await import("../src/routes/glyphlapse/lib/render");

/** Même cadence que les deux autres — 40 ms rond, le format compte en entiers. */
const FPS = 25;

/** Durée de la boucle, en secondes. */
const DUREE = 15;

/**
 * Seconde de la minute à laquelle la boucle commence.
 *
 * Elle compte, et c'est le seul endroit de ces générateurs où l'heure de
 * départ est un réglage plutôt qu'un détail. Les secondes sont portées par le
 * sablier, rempli à `secondes / 60` : partir à 0 ouvrirait sur un sablier
 * vide, le seul instant de la minute où il ne montre rien.
 *
 * À 20, il ouvre au tiers plein et monte jusqu'au tiers suivant ; le
 * raccord ne le fait redescendre que d'un quart de minute.
 */
const SECONDE_DEPART = 20;

/* -------------------------------------------------------------------------- */

const lapse = defaultLapse();

/* Instant de départ : maintenant, ramené sur `SECONDE_DEPART`. Les millisecondes
   sont mises à zéro — une horloge qui avance de 40 ms en 40 ms depuis un reste
   quelconque ferait tomber les changements de seconde entre deux trames, et le
   remplissage de l'anneau sauterait d'un cran de travers. */
const depart = new Date();
depart.setSeconds(SECONDE_DEPART, 0);
const DEPART_MS = depart.getTime();

const MS = Math.round(1000 / FPS);
const IMAGES = DUREE * FPS;

/** Les LEDs du disque en consignes 0-255, dans l'ordre de lecture. */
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
  const renderer = new LapseRenderer(device);
  const { frames, push } = makeFrames();

  for (let f = 0; f < IMAGES; f++) {
    const t = f / FPS;
    const values = renderer.render(
      breakdown(lapse.ref, DEPART_MS + t * 1000),
      lapse.format,
      lapse.sec,
      t,
      null,
      null,
    );
    push(toP(device, values));
  }

  /* La version de format identifie la matrice visée, pas une révision : 1
     pour le (3), 137 LEDs pour le (4a) Pro — voir `deviceForDesign`. */
  const design = { v: 1, frames };
  const json = JSON.stringify(design);
  const OUT = path.join(
    ROOT,
    "static/preview",
    device.id === "phone4apro" ? "glyphlapse4apro.json" : "glyphlapse.json",
  );

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, json);

  const total = frames.reduce((s, f) => s + f.d, 0);
  console.log(
    `${path.relative(ROOT, OUT)} — ${frames.length} trames, ` +
      `${(total / 1000).toFixed(2)} s, ${(json.length / 1024).toFixed(0)} Ko`,
  );
}
