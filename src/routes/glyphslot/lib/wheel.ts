/**
 * Roulette — le mode alternatif de GlyphSlot. Le cylindre européen et la
 * cinématique d'un lancer.
 *
 * **Le numéro est tiré avant le lancer**, et la trajectoire est recalée pour
 * que la bille tombe dans sa case. L'animation ne découvre pas le résultat,
 * elle y conduit : c'est ce qui permet de forcer une couleur sans tricher sur
 * le mouvement, et de rejouer un lancer image par image pour la vignette.
 *
 * Jumeau Kotlin : `engine/Roulette.kt` du dépôt glyphslot — mêmes constantes,
 * mêmes courbes. Les deux se corrigent ensemble.
 *
 * Angles : 0 = midi, sens horaire — la convention de `discMap.angleOf`.
 */

/** Ordre des cases sur un cylindre européen, depuis le zéro, sens horaire. */
export const ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14,
  31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
] as const;

export const POCKETS = ORDER.length;
export const POCKET = (2 * Math.PI) / POCKETS;

const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export type Color = "zero" | "red" | "black";

export const colorOf = (n: number): Color => (n === 0 ? "zero" : REDS.has(n) ? "red" : "black");

/** Couleur de la case d'indice `k` — sa position sur le cylindre, pas son numéro. */
export const pocketColor = (k: number): Color =>
  colorOf(ORDER[((k % POCKETS) + POCKETS) % POCKETS]);

/** Tirage uniforme sur les 37 cases, éventuellement contraint à une couleur. */
export function draw(force?: Color, rnd: () => number = Math.random): number {
  const pool = force ? ORDER.filter((n) => colorOf(n) === force) : [...ORDER];
  return pool[Math.floor(rnd() * pool.length)];
}

/* --- chronologie d'un lancer, en secondes --------------------------------- */

/** La bille quitte la piste et descend le cône. */
export const T_FALL = 3.3;
/** Elle touche la couronne des cases : premier rebond. */
export const T_HIT = 4.05;

/* Après la pose, toutes relatives à `tLand` puisque celui-ci dépend du nombre
   de rebonds. */
/** La case gagnante clignote… */
export const BLINK = 0.6;
/** …puis le cylindre s'éteint… */
export const DIP = 0.35;
/** …et le numéro s'allume. */
export const REVEAL = 0.35;

/** Fondu d'entrée du cylindre quand le lancer part d'un résultat affiché. */
export const PRE = 0.25;

/**
 * Le numéro reste affiché tant de secondes, puis la table se rouvre : il
 * s'éteint et le cylindre revient tourner au ralenti — sur `DIP` puis
 * `REVEAL`, la révélation à l'envers. Un résultat qui ne part jamais laisse un
 * toy figé sur un chiffre ; la roulette au repos, elle, invite à relancer.
 */
export const HOLD = 8;

/* --- rebonds -------------------------------------------------------------- */

export type Hop = { d: number; h: number };

/** Nombre de rebonds, tiré uniformément. */
export const HOPS_MIN = 1;
export const HOPS_MAX = 5;

/**
 * Les rebonds d'un lancer : entre 1 et 5, au hasard, de hauteur décroissante.
 *
 * **Aucun ne descend sous une cellule.** Le rebond est un écart radial, vers la
 * piste ; sous la cellule, l'arrondi le colle à la case et il n'existe plus que
 * dans le code. Un lancer à cinq rebonds dont les deux derniers ne se voient
 * pas se lit comme un lancer à trois.
 *
 * La durée suit la racine de la hauteur, comme une vraie chute libre : un petit
 * rebond est aussi un rebond court, et la série accélère en s'éteignant.
 */
function makeHops(rnd: () => number): Hop[] {
  const n = HOPS_MIN + Math.floor(rnd() * (HOPS_MAX - HOPS_MIN + 1));
  const hops: Hop[] = [];
  let h = 2 + rnd() * 0.6;
  for (let i = 0; i < n; i++) {
    hops.push({ d: 0.28 * Math.sqrt(h), h });
    h = Math.max(1, h * (0.7 + rnd() * 0.15));
  }
  return hops;
}

/* --- cylindre et bille ---------------------------------------------------- */

/** Vitesse du cylindre au lancer (rad/s, horaire) et son amortissement. */
const W0 = 2 * Math.PI * 0.42;
const TAU_W = 5;

/** Vitesse du cylindre au repos, entre deux lancers. */
export const W_IDLE = 2 * Math.PI * 0.05;

/** Vitesse absolue de la bille sur la piste, antihoraire : du lâcher à la chute. */
const B0 = 2 * Math.PI * 1.85;
const B1 = 2 * Math.PI * 0.7;

/** Pas d'intégration de la trajectoire relative. */
const DT = 1 / 480;

export type Spin = {
  result: number;
  color: Color;
  /** Indice de la case gagnante sur le cylindre. */
  k: number;
  hops: Hop[];
  /** Posée : fin du dernier rebond. */
  tLand: number;
  /** Le numéro est entièrement affiché : le lancer est terminé. */
  tShown: number;
  /** Phase du cylindre à t = 0. */
  w0: number;
  /** Angle relatif bille/cylindre à t = 0, recalé pour tomber sur `k`. */
  psi0: number;
  /** ψ libre (sans recalage), échantillonné à `DT`, de 0 à `tLand`. */
  psiFree: Float64Array;
};

function wheelTravel(t: number): number {
  return W0 * TAU_W * (1 - Math.exp(-t / TAU_W));
}

function wheelSpeed(t: number): number {
  return W0 * Math.exp(-t / TAU_W);
}

/** Vitesse **relative** de la bille par rapport au cylindre, avant recalage. */
function relSpeed(t: number, tLand: number): number {
  if (t < T_FALL) {
    const ball = -(B0 + ((B1 - B0) * t) / T_FALL);
    return ball - wheelSpeed(t);
  }
  const atFall = -B1 - wheelSpeed(T_FALL);
  const s = Math.min(1, (t - T_FALL) / (tLand - T_FALL));
  return atFall * (1 - s) * (1 - s);
}

/**
 * Un lancer vers `result`. `w0` est la phase du cylindre au départ — celle du
 * repos, pour qu'il ne saute pas au moment où la bille part.
 */
export function makeSpin(result: number, rnd: () => number = Math.random, w0 = 0): Spin {
  const k = ORDER.indexOf(result as (typeof ORDER)[number]);
  if (k < 0) throw new Error(`numéro hors cylindre : ${result}`);

  const hops = makeHops(rnd);
  const tLand = T_HIT + hops.reduce((s, h) => s + h.d, 0);

  const n = Math.ceil(tLand / DT) + 1;
  const psiFree = new Float64Array(n);
  for (let j = 1; j < n; j++) psiFree[j] = psiFree[j - 1] + relSpeed((j - 0.5) * DT, tLand) * DT;

  return {
    result,
    color: colorOf(result),
    k,
    hops,
    tLand,
    tShown: tLand + BLINK + DIP + REVEAL,
    w0,
    psi0: k * POCKET - psiFree[n - 1],
    psiFree,
  };
}

/** Phase du cylindre. */
export function wheelAngle(s: Spin, t: number): number {
  return s.w0 + wheelTravel(Math.max(0, t));
}

/** Angle de la bille relatif au cylindre. Constant une fois posée. */
function ballRel(s: Spin, t: number): number {
  if (t >= s.tLand) return s.k * POCKET;
  const f = Math.max(0, t) / DT;
  const j = Math.min(Math.floor(f), s.psiFree.length - 2);
  const u = f - j;
  return s.psi0 + s.psiFree[j] * (1 - u) + s.psiFree[j + 1] * u;
}

/** Angle absolu de la bille. */
export function ballAngle(s: Spin, t: number): number {
  return wheelAngle(s, t) + ballRel(s, t);
}

/**
 * Position radiale de la bille, **normalisée** : `fall` vaut 0 sur la piste et
 * 1 au fond de la case ; `hop` est le rebond, en cellules, vers l'extérieur.
 * `n` est le numéro du rebond en cours, 0 hors rebond.
 */
export function ballRadial(s: Spin, t: number): { fall: number; hop: number; n: number } {
  if (t < T_FALL) return { fall: 0, hop: 0, n: 0 };
  if (t < T_HIT) {
    const u = (t - T_FALL) / (T_HIT - T_FALL);
    return { fall: u * u, hop: 0, n: 0 };
  }
  let u = t - T_HIT;
  for (let i = 0; i < s.hops.length; i++) {
    const h = s.hops[i];
    if (u < h.d) return { fall: 1, hop: h.h * Math.sin((Math.PI * u) / h.d), n: i + 1 };
    u -= h.d;
  }
  return { fall: 1, hop: 0, n: 0 };
}

export type Stage = "launch" | "track" | "drop" | "bounce" | "landed" | "reveal";

/** L'étape d'un lancer à l'instant `t`, pour la ligne d'état. */
export function stageAt(s: Spin, t: number): Stage {
  if (t < 0) return "launch";
  if (t < T_FALL) return "track";
  if (t < T_HIT) return "drop";
  if (t < s.tLand) return "bounce";
  if (t < s.tLand + BLINK) return "landed";
  return "reveal";
}
