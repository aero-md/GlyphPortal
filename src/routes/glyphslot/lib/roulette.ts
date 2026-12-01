/**
 * Le rendu de la roulette, vue du dessus — le mode alternatif de GlyphSlot.
 * Jumeau Kotlin : `render/RouletteRenderer.kt` du dépôt glyphslot.
 *
 * Le cylindre entier : la piste sur le contour, la couronne des 37 cases, le
 * moyeu au centre. La bille est lancée sur la piste en sens inverse, décroche,
 * rebondit dans les cases et se pose ; la case gagnante clignote, le cylindre
 * s'éteint et le numéro s'allume, avec sa couleur dessous. `HOLD` secondes
 * plus tard, le numéro s'éteint et le cylindre revient tourner au ralenti.
 *
 * **Rouge / noir n'est jamais écrit.** La matrice est monochrome : rouge =
 * plein, noir = creux, sur le cylindre comme sous le numéro. Sur le cylindre
 * une case rouge est allumée et une case noire presque éteinte ; sous le
 * numéro, une barre pleine ou une barre en contour. Le zéro n'a pas de barre —
 * il n'est ni l'un ni l'autre, et c'est ce que dit l'absence.
 *
 * Noires éteintes pour de bon, avec un rebord intérieur pour les dessiner :
 * essayé le 28.11.2026, rejeté — le lavis d'origine se lisait mieux.
 *
 * Trois niveaux, comme les autres toys : la bille et le numéro portent
 * l'information et sont pleins ; les cases rouges et le moyeu sont une
 * carcasse à mi-hauteur perçue ; la piste et les cases noires un lavis.
 *
 * Dessiné pour les 25 × 25 du (3) et pas plus petit : sur une grille de 13, la
 * couronne n'aurait pas une cellule par case, et l'alternance rouge/noir — la
 * seule chose qui fasse d'un anneau une roulette — ne se dessinerait plus.
 */

import { F5, Grid, discMap, type Device } from "$lib";
import {
  BLINK,
  DIP,
  POCKET,
  POCKETS,
  PRE,
  REVEAL,
  ballAngle,
  ballRadial,
  pocketColor,
  wheelAngle,
  type Color,
  type Spin,
} from "./wheel";

/* --- niveaux -------------------------------------------------------------- */

const RED = 0.22;
const BLACK = 0.03;
/** Le zéro est plus clair que tout le reste : c'est le repère qui fait voir le cylindre tourner. */
const ZERO = 0.6;
/** La case gagnante, allumée au clignotement. */
const WIN = 0.75;
/* Le moyeu : un point plein au centre, un cercle autour. Le point est le plus
   clair — c'est l'axe ; le cercle est une carcasse, à la hauteur des cases
   rouges. */
const HUB_CORE = 0.45;
const HUB_RING = 0.22;
const TRACK = 0.03;

/* --- géométrie, en cellules ----------------------------------------------- */

/** Couronne des cases : de `R − POCKET_IN` à `R − POCKET_OUT`, depuis le bord nominal. */
const POCKET_IN = 3.9;
const POCKET_OUT = 1.6;

/**
 * Le moyeu, dessiné pixel par pixel et non tramé : des LEDs pleines ou
 * éteintes, sans anticrénelage. `C` le point central — le plus petit disque
 * de la grille, une croix de cinq —, `R` le cercle, de rayon 4 : à 3, la
 * trame n'en fait qu'un octogone, qui se lit carré. Centré sur le centre du
 * disque.
 *
 * Il est fixe et ne montre pas la rotation — c'est le zéro, plus clair que le
 * reste de la couronne, qui s'en charge. Essayés le 28.11.2026 et rejetés : un
 * disque plein à une, deux ou quatre encoches ; puis ce cercle-ci avec quatre
 * plots, puis avec quatre rayons jusqu'aux cases ; puis le tout anticrénelé ;
 * puis la croix tournante, basculant droite / diagonale à chaque huitième de
 * tour.
 */
const HUB_SPRITE = [
  "...RRR...",
  ".RR...RR.",
  ".R.....R.",
  "R...C...R",
  "R..CCC..R",
  "R...C...R",
  ".R.....R.",
  ".RR...RR.",
  "...RRR...",
];

/** Traînée de la bille, en secondes de trajectoire, et pas d'échantillonnage. */
const TRAIL = 0.05;
const TRAIL_DT = 0.004;

/** Période du clignotement de la case gagnante. */
const BLINK_HALF = 0.14;

/* --- le numéro et sa barre ------------------------------------------------ */

/**
 * La barre de couleur : à la largeur d'un numéro à deux chiffres, quatre rangées
 * pour qu'il reste deux rangées éteintes dans le contour — à trois, le creux du
 * noir n'était plus qu'un trait et se lisait comme deux barres.
 */
const BAR: Record<"red" | "black", string[]> = {
  red: ["11111111111", "11111111111", "11111111111", "11111111111"],
  black: ["11111111111", "10000000001", "10000000001", "11111111111"],
};

/** Écart entre le numéro et sa barre, en cellules. */
const GAP = 2;

/** Quatre sous-échantillons par cellule : la couronne tourne sans crénelage franc. */
const SUB = [
  [-0.25, -0.25],
  [0.25, -0.25],
  [-0.25, 0.25],
  [0.25, 0.25],
] as const;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
const norm = (k: number) => ((k % POCKETS) + POCKETS) % POCKETS;

/**
 * Un angle ramené dans ]−π, π] — le domaine de `discMap.angleOf`, donc celui
 * qu'attend `edgeDist`. L'angle de la bille cumule les tours : passé tel quel,
 * l'écart angulaire calculé par `edgeDist` sortait négatif, et le rayon de la
 * piste tombait sur une cellule du contour prise au hasard.
 */
const wrap = (a: number) => {
  let x = a % (2 * Math.PI);
  if (x > Math.PI) x -= 2 * Math.PI;
  if (x <= -Math.PI) x += 2 * Math.PI;
  return x;
};

export type Shown = { result: number; color: Color };

export class RouletteRenderer {
  private readonly out: Float32Array;
  private readonly grid: Grid;
  /** Rayon et angle de chaque sous-échantillon, une fois pour toutes. */
  private readonly sr: Float64Array;
  private readonly sa: Float64Array;
  /** Le moyeu, posé une fois pour toutes : fixe, il ne change pas quand le cylindre tourne. */
  private readonly hub: Float32Array;

  constructor(readonly device: Device) {
    const { cells, size, cx, cy } = device;
    this.out = new Float32Array(cells);
    this.grid = new Grid(device);
    this.sr = new Float64Array(cells * 4);
    this.sa = new Float64Array(cells * 4);
    for (let i = 0; i < cells; i++) {
      const x = i % size;
      const y = (i - x) / size;
      for (let s = 0; s < 4; s++) {
        const dx = x + SUB[s][0] - cx;
        const dy = y + SUB[s][1] - cy;
        this.sr[i * 4 + s] = Math.hypot(dx, dy);
        const a = Math.atan2(dx, -dy);
        this.sa[i * 4 + s] = a < 0 ? a + 2 * Math.PI : a;
      }
    }

    this.hub = new Float32Array(cells);
    const y0 = Math.round(cy - (HUB_SPRITE.length - 1) / 2);
    const x0 = Math.round(cx - (HUB_SPRITE[0].length - 1) / 2);
    for (let r = 0; r < HUB_SPRITE.length; r++)
      for (let c = 0; c < HUB_SPRITE[r].length; c++) {
        const ch = HUB_SPRITE[r][c];
        if (ch !== ".") this.hub[(y0 + r) * size + x0 + c] = ch === "C" ? HUB_CORE : HUB_RING;
      }
  }

  /** Le cylindre au repos, sans bille : il tourne doucement entre deux lancers. */
  idle(w: number): Float32Array {
    this.out.fill(0);
    this.wheel(w, -1);
    return this.out;
  }

  /** Un résultat posé, numéro et barre. */
  shown(r: Shown, b = 1): Float32Array {
    this.out.fill(0);
    this.result(r, b);
    return this.out;
  }

  /**
   * L'image `t` du lancer `s`. `from` est le résultat encore affiché quand le
   * lancer est parti d'un résultat — il s'éteint avant que le cylindre ne
   * revienne, voir `PRE`.
   *
   * Le tampon est réutilisé d'une image à l'autre : à l'appelant d'en prendre
   * une copie s'il le garde.
   */
  spin(s: Spin, t: number, from: Shown | null = null): Float32Array {
    const out = this.out;
    out.fill(0);

    if (t < 0) {
      if (from) this.result(from, ease(-t / PRE));
      return out;
    }

    const dip0 = s.tLand + BLINK;
    const reveal0 = dip0 + DIP;

    if (t < reveal0) {
      // Le cylindre revient en fondu s'il succède à un résultat ; au repos il
      // était déjà là, il n'a qu'à continuer de tourner.
      const fadeIn = from ? ease(t / PRE) : 1;
      const fadeOut = t < dip0 ? 1 : 1 - ease((t - dip0) / DIP);
      const blink = t > s.tLand + 0.1 && Math.floor((t - s.tLand) / BLINK_HALF) % 2 === 0;
      this.wheel(wheelAngle(s, t), blink ? s.k : -1);
      this.ball(s, t);
      const f = fadeIn * fadeOut;
      if (f < 1) for (const i of this.device.inside) out[i] *= f;
      return out;
    }

    /* Creux au noir et non fondu enchaîné : deux trames superposées à
       mi-chemin donnent un numéro posé sur une couronne, qui ne se lit ni
       comme l'un ni comme l'autre. */
    this.result(s, ease((t - reveal0) / REVEAL));
    return out;
  }

  /**
   * Le retour au repos, une fois le résultat resté `HOLD` secondes : le numéro
   * s'éteint, puis le cylindre revient — le creux au noir de la révélation, à
   * l'envers, sur les mêmes durées. `t` part de 0 à la fin de `HOLD` ; passé
   * `DIP + REVEAL`, c'est `idle`.
   */
  back(r: Shown, w: number, t: number): Float32Array {
    const out = this.out;
    out.fill(0);
    if (t < DIP) {
      this.result(r, 1 - ease(t / DIP));
      return out;
    }
    this.wheel(w, -1);
    const f = ease((t - DIP) / REVEAL);
    if (f < 1) for (const i of this.device.inside) out[i] *= f;
    return out;
  }

  /* ------------------------------------------------------------------------ */

  /** Piste, couronne des cases et moyeu. `win` : case allumée, ou −1. */
  private wheel(w: number, win: number): void {
    const { device: d, out, sr, sa } = this;
    const R = d.radius;
    const rIn = R - POCKET_IN;
    const rOut = R - POCKET_OUT;

    // la piste : un lavis sur le contour, fixe — c'est la cuvette, elle ne tourne pas
    for (const i of discMap(d).edge) out[i] = TRACK;

    for (const i of d.inside) {
      let acc = 0;
      for (let s = 0; s < 4; s++) {
        const r = sr[i * 4 + s];
        if (r < rIn || r >= rOut) continue;
        const k = norm(Math.round((sa[i * 4 + s] - w) / POCKET));
        if (k === win) acc += WIN;
        else {
          const c = pocketColor(k);
          acc += c === "zero" ? ZERO : c === "red" ? RED : BLACK;
        }
      }
      const v = acc / 4;
      if (v > out[i]) out[i] = v;
    }

    // le moyeu, posé au constructeur
    const hub = this.hub;
    for (const i of d.inside) if (hub[i] > out[i]) out[i] = hub[i];
  }

  /**
   * La bille, et une courte traînée : sur la piste elle parcourt deux à trois
   * cellules d'une image à l'autre, et une LED seule qui saute se lit comme un
   * clignotement, pas comme un mouvement.
   *
   * Sur la piste elle suit le **contour** du disque (`edgeDist`) et non un
   * rayon constant : un cercle tramé sur 25 pixels est un escalier, et un rayon
   * fixe la ferait entrer et sortir de la piste selon l'angle.
   */
  private ball(s: Spin, t: number): void {
    const d = this.device;
    const dm = discMap(d);
    const rPocket = d.radius - (POCKET_IN + POCKET_OUT) / 2;
    const n = Math.round(TRAIL / TRAIL_DT);
    for (let j = n; j >= 0; j--) {
      const tj = t - j * TRAIL_DT;
      if (tj < 0) continue;
      const a = ballAngle(s, tj);
      const { fall, hop } = ballRadial(s, tj);
      const r = dm.edgeDist(wrap(a)) * (1 - fall) + rPocket * fall + hop;
      this.put(d.cx + r * Math.sin(a), d.cy - r * Math.cos(a), j === 0 ? 1 : 0.5 * (1 - j / (n + 1)));
    }
  }

  /** Le numéro, et sous lui la barre de couleur. Centré dans le hublot. */
  private result(r: Shown, b: number): void {
    if (b <= 0) return;
    const d = this.device;
    const h = F5.height + (r.color === "zero" ? 0 : GAP + BAR.red.length);
    const y = Math.round(d.cy - (h - 1) / 2);

    const g = this.grid;
    g.clear();
    g.centeredText(F5, String(r.result), y, b);
    for (const i of d.inside) if (g.g[i] > this.out[i]) this.out[i] = g.g[i];

    if (r.color === "zero") return;
    const rows = BAR[r.color];
    const x0 = Math.round(d.cx - (rows[0].length - 1) / 2);
    const y0 = y + F5.height + GAP;
    for (let rr = 0; rr < rows.length; rr++)
      for (let c = 0; c < rows[rr].length; c++) if (rows[rr][c] === "1") this.put(x0 + c, y0 + rr, b);
  }

  private put(x: number, y: number, b: number): void {
    const d = this.device;
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= d.size || yi >= d.size) return;
    const i = yi * d.size + xi;
    if (d.isInside[i] && b > this.out[i]) this.out[i] = b;
  }
}
