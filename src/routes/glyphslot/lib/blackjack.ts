/**
 * Le rendu du blackjack — le troisième jeu de GlyphSlot.
 *
 * La table est coupée en deux par l'équateur du disque : **le croupier en
 * haut, le joueur en bas**, chaque carte écrite par sa valeur en 3 × 5. Sur
 * l'équateur, un filet ; pendant le tour du joueur il devient la barre du temps
 * de réflexion, pleine sur toute la largeur, qui se vide vers le centre. Vide,
 * le joueur reste.
 *
 * - Les figures valent 10 et s'écrivent 10 : sur 25 colonnes, un V, une D et
 *   un R n'apprendraient rien de plus qu'un 10, et il faudrait les traduire.
 * - L'as s'écrit `A` : c'est la seule carte qui vaut deux choses.
 * - Deux colonnes entre deux cartes, une de plus qu'entre deux chiffres : sinon
 *   « 10 4 » se lit 104.
 * - Le 10 tient en cinq colonnes, son `1` réduit à un fût. Cinq cartes dont un
 *   10 — la plus large main qui n'ait pas sauté avant la dernière — font alors
 *   21 colonnes resserrées à un blanc, exactement la largeur du disque à ces
 *   hauteurs. Au-delà, les premières cartes sortent par la gauche.
 * - La carte cachée est un bloc en demi-teinte. Elle se retourne en se
 *   resserrant sur sa colonne du milieu, puis la face s'ouvre.
 *
 * Le verdict : la main gagnante pulse, la perdante s'éteint à moitié ; à
 * égalité les deux baissent ensemble. Un blackjack ajoute l'anneau pulsé du
 * gain de la machine à sous.
 *
 * Un blackjack ou une main qui saute se dit aussi **en toutes lettres, du côté
 * où ça arrive** : les cartes de cette rangée s'éteignent, le texte passe, puis
 * elles reviennent dans leur état final. BLACKJACK, trop large pour la rangée,
 * la traverse de droite à gauche, au verdict ; BUST, qui y tient, s'allume au
 * centre et s'éteint en fondu, dès que la carte qui fait sauter est vue — sans
 * attendre que le croupier ait retourné la sienne.
 *
 * Au repos, une carte en contour et un « 21 » dedans — sans le contour, le 21
 * se confondrait avec un résultat de la roulette.
 */

import { F3, F5, discMap, type Device } from "$lib";
import {
  CARD_IN,
  FLIP,
  FX,
  isNatural,
  total,
  valueOf,
  type Card,
  type Round,
  type View,
} from "./cards";

/* --- niveaux -------------------------------------------------------------- */

/** La carte cachée, le contour de la carte du repos : une carcasse. */
const BACK = 0.22;
/** Le filet de l'équateur, et la piste de la barre une fois vidée. */
const TRACK = 0.05;
/** La main qui a perdu, et les deux mains à égalité. */
const LOSER = 0.2;
const PUSH = 0.45;
/** Le perdant s'éteint en tant de secondes. */
const DIM_T = 0.35;

/* --- géométrie, en cellules depuis le centre ------------------------------ */

/** Haut des cartes du croupier, et des cartes du joueur. */
const DEALER_DY = -7;
const PLAYER_DY = 3;
const GLYPH_H = 5;
/** Colonnes entre deux cartes, tant que la main tient. */
const CARD_GAP = 2;

/* --- les cartes ----------------------------------------------------------- */

const ACE = ["010", "101", "111", "101", "101"];
const TEN = ["10111", "10101", "10101", "10101", "10111"];
const BACK_GLYPH = ["111", "111", "111", "111", "111"];

const faceOf = (rank: number): string[] => {
  const v = valueOf(rank);
  return v === 1 ? ACE : v === 10 ? TEN : F3.glyphs[String(v)];
};

/* --- le texte défilant ---------------------------------------------------- */

/**
 * Capitales 3 × 5, à la hauteur des cartes : le texte passe sur la rangée de
 * la main sans toucher à l'autre moitié de la table. Le `A` est celui de l'as.
 */
const LETTERS: Record<string, string[]> = {
  A: ACE,
  B: ["110", "101", "110", "101", "110"],
  C: ["011", "100", "100", "100", "011"],
  J: ["001", "001", "001", "101", "010"],
  K: ["101", "101", "110", "101", "101"],
  L: ["100", "100", "100", "100", "111"],
  S: ["011", "100", "010", "001", "110"],
  T: ["111", "010", "010", "010", "010"],
  U: ["101", "101", "101", "101", "111"],
};

const textWidth = (s: string) => s.length * 4 - 1;

/**
 * Un texte qui tient dans la rangée — BUST, 15 colonnes sur 21 — s'allume au
 * centre, reste, s'éteint : lu d'un coup d'œil, là où un défilement le
 * ferait attendre lettre à lettre. Il ne défile que s'il est plus large que la
 * rangée — BLACKJACK, 35 colonnes.
 */
const TEXT_IN = 0.15;
const TEXT_HOLD = 1;
const TEXT_OUT = 0.2;
/**
 * Vitesse du défilement, en colonnes par seconde : BLACKJACK traverse en
 * 2,7 s — près du bandeau JACKPOT de la machine à sous (~24). À 16, il traînait.
 */
const SCROLL_V = 22;
/** Les cartes de la rangée s'éteignent avant que le texte entre… */
const BANNER_OUT = 0.2;
/** …et reviennent après qu'il est sorti. */
const BANNER_IN = 0.25;
/** La carte qui fait sauter reste vue tant de secondes avant que BUST ne la remplace. */
const BUST_BEAT = 0.5;

type Banner = { text: string; at: number };

/** Ce qu'une rangée affiche : ses cartes à `level`, ou le texte, bord gauche en `x`, à `alpha`. */
type Side = { level: number; text: string | null; x: number; alpha: number; fxEnd: number };

/** Le contour de la carte du repos, en demi-largeur et demi-hauteur. */
const LOGO_HW = 7;
const LOGO_HH = 9;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};

/** Une carte prête à poser : sa trame, la colonne seule à allumer (ou −1), sa luminosité. */
type Slot = { glyph: string[]; only: number; b: number; at: number };

export class BlackjackRenderer {
  private readonly out: Float32Array;
  /** Colonnes disponibles pour une main, des deux côtés : le disque est symétrique. */
  private readonly left: number;
  private readonly right: number;

  constructor(readonly device: Device) {
    this.out = new Float32Array(device.cells);
    // La largeur d'une main est celle de la plus étroite de ses cinq rangées.
    let left = 0;
    let right = device.size - 1;
    for (let r = 0; r < GLYPH_H; r++) {
      const y = Math.round(device.cy) + DEALER_DY + r;
      let a = device.size;
      let b = -1;
      for (let x = 0; x < device.size; x++)
        if (device.isInside[y * device.size + x]) {
          a = Math.min(a, x);
          b = Math.max(b, x);
        }
      left = Math.max(left, a);
      right = Math.min(right, b);
    }
    this.left = left;
    this.right = right;
  }

  render(view: View): Float32Array {
    this.out.fill(0);
    const k = ease(view.level);
    if (k <= 0) return this.out;
    if (view.kind === "logo") this.logo(k);
    else this.table(view.round, view.now, view.timer, k);
    return this.out;
  }

  /* ------------------------------------------------------------------------ */

  private table(r: Round, now: number, timer: number | null, k: number): void {
    const d = this.device;
    const cy = Math.round(d.cy);
    const dealer = this.side(r, true, now);
    const player = this.side(r, false, now);

    this.hand(r.dealer, cy + DEALER_DY, now, r.revealAt, dealer.level * k);
    this.hand(r.player, cy + PLAYER_DY, now, null, player.level * k);
    if (dealer.text) this.write(dealer.text, dealer.x, cy + DEALER_DY, dealer.alpha * k);
    if (player.text) this.write(player.text, player.x, cy + PLAYER_DY, player.alpha * k);
    this.equator(timer, k);

    // L'anneau du blackjack court du verdict à la fin de la pulsation, texte
    // défilant compris : c'est lui qui tient la fête pendant que BLACKJACK passe.
    const te = now - r.outcomeAt;
    if (r.verdict?.outcome === "blackjack" && te >= 0 && now < player.fxEnd) {
      const ring = 0.5 * (0.5 + 0.5 * Math.cos(te * Math.PI * 6));
      for (const i of discMap(d).ring) this.lift(i, ring * k);
    }
  }

  /**
   * L'état d'une rangée selon le verdict. La gagnante — seulement celle du
   * joueur — pulse, la perdante s'éteint à moitié, l'égalité baisse les deux.
   * Quand le croupier gagne, c'est la main du joueur qui s'éteint, et ça suffit
   * à le dire.
   *
   * Une rangée qui a son texte défilant le laisse passer d'abord ; ses cartes
   * reviennent ensuite directement dans leur état final, et pulsent à partir de
   * là si elles ont gagné.
   */
  private side(r: Round, dealer: boolean, now: number): Side {
    const v = r.verdict;
    const still = { text: null, x: 0, alpha: 0, fxEnd: -Infinity };
    if (!v) return { level: 1, ...still };

    const wins = !dealer && (v.outcome === "win" || v.outcome === "blackjack");
    const final =
      v.outcome === "push" ? PUSH : (v.outcome === "lose") === dealer ? 1 : LOSER;
    if (now >= r.calmAt) return { level: final, ...still };

    const b = bannerOf(r, dealer ? r.dealer : r.player);
    if (b && now >= b.at) {
      const w = textWidth(b.text);
      const fits = w <= this.right - this.left + 1;
      const s0 = b.at + BANNER_OUT;
      const s1 = s0 + (fits ? TEXT_IN + TEXT_HOLD + TEXT_OUT : (this.device.size + w) / SCROLL_V);
      if (now < s0) return { level: 1 - ease((now - b.at) / BANNER_OUT), ...still, fxEnd: s1 + FX };
      if (now < s1) {
        const u = now - s0;
        // creux au noir, pas de fondu enchaîné : les cartes sont éteintes
        // quand le texte s'allume, et il est éteint quand elles reviennent
        const alpha = !fits
          ? 1
          : u < TEXT_IN
            ? ease(u / TEXT_IN)
            : u < TEXT_IN + TEXT_HOLD
              ? 1
              : 1 - ease((u - TEXT_IN - TEXT_HOLD) / TEXT_OUT);
        const x = fits ? Math.round(this.device.cx - (w - 1) / 2) : this.device.size - u * SCROLL_V;
        return { level: 0, text: b.text, x, alpha, fxEnd: s1 + FX };
      }
      const back = ease((now - s1) / BANNER_IN);
      return { level: back * (wins ? pulse(now - s1) : final), ...still, fxEnd: s1 + FX };
    }

    // Un texte défilant part toujours au verdict ou avant : sans lui, ou avant
    // lui, la rangée suit le verdict.
    const te = now - r.outcomeAt;
    const fxEnd = r.outcomeAt + FX;
    if (te < 0) return { level: 1, ...still, fxEnd };
    const level = wins ? pulse(te) : 1 - (1 - final) * ease(te / DIM_T);
    return { level, ...still, fxEnd };
  }

  /** Le texte, bord gauche en `x` — arrondi à la colonne : un texte tramé bave. */
  private write(text: string, x: number, y: number, k: number): void {
    if (k <= 0) return;
    let cx = Math.round(x);
    for (const ch of text) {
      const g = LETTERS[ch];
      for (let r = 0; r < g.length; r++)
        for (let c = 0; c < g[r].length; c++) if (g[r][c] === "1") this.put(cx + c, y + r, k);
      cx += g[0].length + 1;
    }
  }

  /**
   * Une main, centrée sur sa rangée. `revealAt` : l'instant où la deuxième
   * carte se retourne — `null` pour le joueur, qui n'en cache pas.
   */
  private hand(cards: Card[], y: number, now: number, revealAt: number | null, k: number): void {
    const slots: Slot[] = [];
    cards.forEach((c, i) => {
      if (c.at > now) return;
      const b = ease((now - c.at) / CARD_IN) * k;
      if (revealAt !== null && i === 1) {
        const u = (now - revealAt) / FLIP;
        // Le retournement : le dos se resserre sur sa colonne du milieu, la face
        // s'ouvre depuis la sienne.
        if (u < 0) slots.push({ glyph: BACK_GLYPH, only: -1, b: b * BACK, at: c.at });
        else if (u < 1 / 3) slots.push({ glyph: BACK_GLYPH, only: 1, b: b * BACK, at: c.at });
        else {
          const g = faceOf(c.rank);
          slots.push({ glyph: g, only: u < 2 / 3 ? (g[0].length - 1) / 2 : -1, b, at: c.at });
        }
        return;
      }
      slots.push({ glyph: faceOf(c.rank), only: -1, b, at: c.at });
    });
    if (!slots.length) return;

    const avail = this.right - this.left + 1;
    const width = (s: Slot[], gap: number) => s.reduce((w, x) => w + x.glyph[0].length + gap, -gap);
    /* Deux colonnes entre deux cartes : à une, « 10 4 » se lit 104 et « 4 A 4 »
       un mot. Une seule quand la main ne tient plus autrement — cinq cartes. */
    const gapOf = (s: Slot[]) => (width(s, CARD_GAP) <= avail ? CARD_GAP : 1);
    const center = (w: number) => Math.round(this.device.cx - (w - 1) / 2);

    // Trop large même serrée : les premières cartes sortent par la gauche, un
    // point dit qu'il y en a d'autres. Au-delà de cinq cartes — rare, jamais exclu.
    let from = 0;
    let gap = gapOf(slots);
    let x0: number;
    if (width(slots, gap) <= avail) {
      x0 = center(width(slots, gap));
      // La main se recentre en glissant quand une carte arrive, pas d'un bond.
      const last = slots[slots.length - 1];
      const u = (now - last.at) / CARD_IN;
      if (slots.length > 1 && u < 1) {
        const prev = slots.slice(0, -1);
        const before = center(width(prev, gapOf(prev)));
        x0 = Math.round(before + (x0 - before) * ease(u));
      }
    } else {
      gap = 1;
      while (from < slots.length - 1 && width(slots.slice(from), gap) + 2 > avail) from++;
      const xm = center(width(slots.slice(from), gap) + 2);
      this.put(xm, y + 2, BACK * k);
      x0 = xm + 2;
    }

    let x = x0;
    for (let s = from; s < slots.length; s++) {
      const { glyph, only, b } = slots[s];
      for (let r = 0; r < glyph.length; r++)
        for (let c = 0; c < glyph[r].length; c++) {
          if (only >= 0 && c !== only) continue;
          if (glyph[r][c] === "1") this.put(x + c, y + r, b);
        }
      x += glyph[0].length + gap;
    }
  }

  /**
   * L'équateur : un filet, et pendant le tour du joueur la barre du temps de
   * réflexion. Elle se vide **vers le centre**, symétrique : sur un disque, une
   * barre qui se vide par un bout finit sur une LED isolée au bord, loin de
   * l'œil ; celle-ci finit au milieu, entre les deux mains. Ses extrémités sont
   * anticrénelées — la barre fond, elle ne saute pas de LED en LED.
   */
  private equator(timer: number | null, k: number): void {
    const d = this.device;
    const y = Math.round(d.cy);
    const h = timer === null ? 0 : timer * discMap(d).halfWidth(y);
    for (let x = 0; x < d.size; x++) {
      const i = y * d.size + x;
      if (!d.isInside[i]) continue;
      const dx = Math.abs(x - d.cx);
      const cover = clamp01(Math.min(dx + 0.5, h) - Math.max(dx - 0.5, -h));
      this.lift(i, Math.max(TRACK, cover) * k);
    }
  }

  /** La table au repos : une carte en contour, un 21 dedans. */
  private logo(k: number): void {
    const d = this.device;
    const cx = Math.round(d.cx);
    const cy = Math.round(d.cy);
    for (let y = cy - LOGO_HH; y <= cy + LOGO_HH; y++)
      for (let x = cx - LOGO_HW; x <= cx + LOGO_HW; x++) {
        const edgeX = x === cx - LOGO_HW || x === cx + LOGO_HW;
        const edgeY = y === cy - LOGO_HH || y === cy + LOGO_HH;
        // coins arrondis : la cellule d'angle reste éteinte
        if (edgeX && edgeY) continue;
        if (edgeX || edgeY) this.put(x, y, BACK * k);
      }

    const text = "21";
    const w = text.length * (F5.glyphs["2"][0].length + 1) - 1;
    let x = Math.round(d.cx - (w - 1) / 2);
    const y0 = Math.round(d.cy - (F5.height - 1) / 2);
    for (const ch of text) {
      const g = F5.glyphs[ch];
      for (let r = 0; r < F5.height; r++)
        for (let c = 0; c < g[r].length; c++) if (g[r][c] === "1") this.put(x + c, y0 + r, k);
      x += g[0].length + 1;
    }
  }

  private lift(i: number, b: number): void {
    if (b > this.out[i]) this.out[i] = b;
  }

  private put(x: number, y: number, b: number): void {
    const d = this.device;
    if (x < 0 || y < 0 || x >= d.size || y >= d.size) return;
    const i = y * d.size + x;
    if (d.isInside[i]) this.lift(i, b);
  }
}

/**
 * La pulsation de la main gagnante, `te` secondes après son départ. cos et non
 * sin : elle part du plein et y revient, sans saut à la fin.
 */
const pulse = (te: number) =>
  te < FX ? 0.3 + 0.7 * (0.5 + 0.5 * Math.cos(te * Math.PI * 6)) : 1;

/**
 * Le texte d'une main, s'il y en a un : BLACKJACK au verdict pour deux cartes
 * qui font 21, BUST un temps après la carte qui fait sauter — la dernière, une
 * main qui saute s'arrête là. La main entière est déjà tirée, mais rien ne
 * s'affiche avant que sa dernière carte ne soit posée.
 */
function bannerOf(r: Round, cards: Card[]): Banner | null {
  if (!r.verdict) return null;
  const ranks = cards.map((c) => c.rank);
  if (isNatural(ranks)) return { text: "BLACKJACK", at: r.outcomeAt };
  if (total(ranks).value > 21) return { text: "BUST", at: cards[cards.length - 1].at + BUST_BEAT };
  return null;
}
