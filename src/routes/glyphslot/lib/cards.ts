/**
 * Blackjack — le troisième jeu de GlyphSlot. Les règles, et la table qui les
 * déroule dans le temps.
 *
 * **Un seul geste.** L'appui long change de jeu ; il ne reste que la secousse.
 * Elle distribue quand la table est vide, et tire une carte pendant le tour du
 * joueur. Rester, c'est ne rien faire : `DECIDE` secondes sans secousse et la
 * main est arrêtée. Pas de double, pas de split, pas d'assurance — il faudrait
 * un deuxième geste pour les demander.
 *
 * Règles :
 * - sabot sans fin : chaque carte est tirée au hasard sur les treize rangs ;
 * - l'as vaut 1 ou 11, les figures 10 ;
 * - le croupier regarde sous sa carte quand il montre un as ou un 10 — un
 *   blackjack du croupier se dévoile tout de suite, avant que le joueur ne
 *   tire pour rien ;
 * - il tire jusqu'à 16 et reste sur tous les 17, souples compris ;
 * - un joueur qui saute a perdu, le croupier ne joue pas ;
 * - un joueur à 21 s'arrête de lui-même.
 *
 * Comme la roulette, tout ce qui ne dépend pas du joueur est **tiré d'avance**
 * et posé sur une chronologie : la donne au moment de la secousse, la main du
 * croupier au moment où le joueur s'arrête. L'image ne fait que relire cette
 * chronologie à l'instant `now`.
 *
 * Jumeau Kotlin à écrire une fois la préview validée : `engine/Blackjack.kt` +
 * `BlackjackEngine.kt`. Mêmes constantes, mêmes règles.
 */

/* --- règles ---------------------------------------------------------------- */

/** Rang d'une carte : 1 = as, 2..10, 11..13 = valet, dame, roi. */
export type Rank = number;

/** Valeur d'un rang : l'as compte 1 ici, `total` le relève à 11 s'il le peut. */
export const valueOf = (r: Rank) => Math.min(r, 10);

export type Total = { value: number; soft: boolean };

/** Total d'une main : un as compte 11 tant que la main ne saute pas — elle est alors « souple ». */
export function total(ranks: readonly Rank[]): Total {
  let sum = 0;
  let ace = false;
  for (const r of ranks) {
    sum += valueOf(r);
    if (r === 1) ace = true;
  }
  return ace && sum + 10 <= 21 ? { value: sum + 10, soft: true } : { value: sum, soft: false };
}

/** Blackjack : 21 en deux cartes. */
export const isNatural = (ranks: readonly Rank[]) => ranks.length === 2 && total(ranks).value === 21;

/** Le croupier tire jusqu'à 16 et reste sur tous les 17. */
export const dealerHits = (ranks: readonly Rank[]) => total(ranks).value < 17;

/** Sabot sans fin : treize rangs équiprobables. */
export const drawRank = (rnd: () => number = Math.random): Rank => 1 + Math.floor(rnd() * 13);

export type Outcome = "blackjack" | "win" | "push" | "lose";

/** Ce qui a décidé de la main — pour la dire en toutes lettres dans le rack. */
export type Reason =
  | "natural"
  | "dealerNatural"
  | "bothNatural"
  | "bust"
  | "dealerBust"
  | "higher"
  | "lower"
  | "equal";

export type Verdict = { outcome: Outcome; reason: Reason; player: number; dealer: number };

export function judge(player: readonly Rank[], dealer: readonly Rank[]): Verdict {
  const p = total(player).value;
  const d = total(dealer).value;
  const pn = isNatural(player);
  const dn = isNatural(dealer);
  const v = (outcome: Outcome, reason: Reason): Verdict => ({ outcome, reason, player: p, dealer: d });
  if (pn && dn) return v("push", "bothNatural");
  if (pn) return v("blackjack", "natural");
  if (dn) return v("lose", "dealerNatural");
  if (p > 21) return v("lose", "bust");
  if (d > 21) return v("win", "dealerBust");
  if (p > d) return v("win", "higher");
  if (p < d) return v("lose", "lower");
  return v("push", "equal");
}

/* --- chronologie, en secondes ---------------------------------------------- */

/** Le contenu précédent — la carte « 21 » ou la main d'avant — s'éteint avant la donne. */
export const CLEAR = 0.25;
/** Écart entre deux cartes de la donne : joueur, croupier, joueur, croupier face cachée. */
export const DEAL = 0.4;
/** Une carte posée s'allume en tant de secondes. */
export const CARD_IN = 0.15;
/**
 * Le temps de réflexion : sans secousse dans ce délai, le joueur reste. 4 s et
 * non 3 : le téléphone est retourné, il faut lire la main, compter, décider.
 */
export const DECIDE = 4;
/** Le joueur arrêté, la carte cachée se retourne après ce délai… */
export const REVEAL_AFTER = 0.5;
/** …en tant de secondes : le dos se resserre en une colonne, la face s'ouvre. */
export const FLIP = 0.3;
/** Écart entre deux cartes tirées par le croupier — plus lent que la donne, c'est le suspense. */
export const DRAW = 0.7;
/** Dernière carte posée → verdict. */
export const SETTLE = 0.6;
/** Les effets du verdict : pulsation de la main gagnante, anneau pour un blackjack. */
export const FX = 2;
/** Le verdict reste affiché tant de secondes, puis la table se rouvre — comme la roulette. */
export const HOLD = 8;
/** Retour au repos : la main s'éteint… */
export const DIP = 0.35;
/** …et la carte « 21 » revient. */
export const RISE = 0.35;

/* --- la table -------------------------------------------------------------- */

/** Une carte sur la table : son rang, et l'instant où elle y arrive. */
export type Card = { rank: Rank; at: number };

/**
 * Une main, de la donne au verdict. Les instants sont absolus, sur l'horloge de
 * la table. Une main n'est jamais modifiée une fois son verdict posé : la
 * suivante en crée une neuve, et l'image de la précédente peut s'éteindre
 * pendant que la nouvelle se prépare.
 */
export type Round = {
  player: Card[];
  /** La deuxième carte du croupier est la carte cachée. */
  dealer: Card[];
  /** Début du tour du joueur, une fois la donne posée. */
  turnAt: number;
  /** Fin du temps de réflexion en cours. */
  deadline: number;
  /** Le joueur s'est arrêté (resté, sauté, 21, ou blackjack) — `Infinity` tant qu'il joue. */
  doneAt: number;
  /** La carte cachée se retourne — `Infinity` tant qu'elle reste cachée. */
  revealAt: number;
  /** Le verdict tombe. */
  outcomeAt: number;
  verdict: Verdict | null;
  /**
   * À partir de là, plus d'effets — ni texte défilant, ni pulsation, ni
   * anneau : la main reste dans son état final. `Infinity` sauf quand on quitte
   * la table, voir `rest`.
   */
  calmAt: number;
};

export type Phase = "idle" | "deal" | "player" | "dealer" | "result";

/**
 * Ce qu'il y a à dessiner. `level` est linéaire, de 0 à 1 — au renderer de
 * l'adoucir.
 *
 * - `logo` : la table au repos, la carte « 21 » ;
 * - `table` : une main ; `now` est l'instant de l'image (figé quand une main
 *   s'éteint avant la suivante), `timer` le temps de réflexion restant de 1 à
 *   0, ou `null` hors du tour du joueur.
 */
export type View =
  | { kind: "logo"; level: number }
  | { kind: "table"; round: Round; now: number; timer: number | null; level: number };

export type BjEvent =
  | { type: "dealt"; toPlayer: boolean; rank: Rank; hidden: boolean }
  | { type: "stood" }
  | { type: "revealed"; rank: Rank }
  | { type: "finished"; verdict: Verdict; player: Rank[]; dealer: Rank[] };

const ranks = (cards: Card[]) => cards.map((c) => c.rank);

/**
 * La table de blackjack. Machine à états pure, temps injecté (secondes,
 * monotone), hasard injecté — comme le moteur de la roulette.
 *
 * ```
 * REPOS ──secousse──▶ DONNE ──▶ JOUEUR ──(sauté, 21, ou DECIDE s sans secousse)──▶ CROUPIER ──▶ VERDICT
 *   ▲                   │          ▲ │                                                            │
 *   │                   │          └─┘ secousse : une carte, le temps repart                       │
 *   │                   └──(blackjack d'un côté ou de l'autre)──────────────▶ CROUPIER             │
 *   └──────────────────────────────(HOLD s, puis retour)───────────────────────────────────────────┘
 * ```
 *
 * On redistribue **dès le verdict posé**, sans attendre la fin des effets —
 * la règle des deux autres jeux.
 */
export class BlackjackTable {
  private round: Round | null = null;
  /** Ce qui était à l'écran quand la donne est partie, et qui s'éteint d'abord. */
  private fadeFrom: View | null = null;
  private fadeStart = 0;
  /** Fin de ce fondu : la première carte arrive là. */
  private fadeEnd = 0;

  private shownPlayer = 0;
  private shownDealer = 0;
  private revealed = false;
  private finished = false;
  private events: BjEvent[] = [];

  constructor(private readonly rnd: () => number = Math.random) {}

  /** La main en cours ou la dernière jouée, ou `null` — pour le rack. */
  get current(): Round | null {
    return this.round;
  }

  phase(now: number): Phase {
    this.advance(now);
    const r = this.round;
    if (!r) return "idle";
    if (now < r.turnAt) return "deal";
    if (r.doneAt === Infinity) return "player";
    if (now < r.outcomeAt) return "dealer";
    return now < r.outcomeAt + HOLD + DIP + RISE ? "result" : "idle";
  }

  /** La secousse est-elle prise ? Table vide, verdict posé, ou tour du joueur. */
  canShake(now: number): boolean {
    const p = this.phase(now);
    return p === "idle" || p === "result" || p === "player";
  }

  /** Peut-on quitter la table ? Pas en pleine main : elle disparaîtrait sans verdict. */
  canSwitch(now: number): boolean {
    const p = this.phase(now);
    return p === "idle" || p === "result";
  }

  /**
   * La secousse : distribue si la table est libre, tire une carte pendant le
   * tour du joueur. False si refusée — pendant la donne ou le jeu du croupier.
   *
   * `rig` force les quatre cartes de la donne — joueur, croupier, joueur,
   * carte cachée — pour les boutons de forçage de la préview.
   */
  shake(now: number, rig?: readonly Rank[]): boolean {
    const p = this.phase(now);
    if (p === "player") return this.hit(now);
    if (p === "idle" || p === "result") {
      this.deal(now, rig);
      return true;
    }
    return false;
  }

  /**
   * Pose la table au repos avant de changer de jeu : les effets du verdict sont
   * coupés — on ne retrouve pas une main qui pulse encore. Sans effet en pleine
   * main, que `canSwitch` refuse de toute façon.
   */
  rest(now: number): void {
    this.advance(now);
    const r = this.round;
    if (r && now >= r.outcomeAt) r.calmAt = Math.min(r.calmAt, now);
    this.fadeFrom = null;
  }

  update(now: number): View {
    this.advance(now);
    const r = this.round;

    if (this.fadeFrom && now < this.fadeEnd) {
      const f = this.fadeFrom;
      return { ...f, level: f.level * ((this.fadeEnd - now) / (this.fadeEnd - this.fadeStart)) };
    }
    this.fadeFrom = null;

    if (!r) return { kind: "logo", level: 1 };

    if (r.verdict && now >= r.outcomeAt + HOLD) {
      const tb = now - r.outcomeAt - HOLD;
      if (tb < DIP) return { kind: "table", round: r, now, timer: null, level: 1 - tb / DIP };
      if (tb < DIP + RISE) return { kind: "logo", level: (tb - DIP) / RISE };
      this.round = null;
      return { kind: "logo", level: 1 };
    }

    const timer =
      r.doneAt === Infinity && now >= r.turnAt
        ? Math.max(0, Math.min(1, (r.deadline - now) / DECIDE))
        : null;
    return { kind: "table", round: r, now, timer, level: 1 };
  }

  /** Récupère et vide les événements accumulés depuis le dernier appel. */
  drainEvents(): BjEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /* ------------------------------------------------------------------------ */

  private deal(now: number, rig?: readonly Rank[]): void {
    // Ce qui est à l'écran s'éteint d'abord, depuis la luminosité où il en
    // est : un retour au repos à mi-course ne repart pas de zéro.
    // L'image de la main précédente est figée : son `now` ne bouge plus.
    const shown = this.update(now);
    this.fadeFrom = shown.level > 0 ? shown : null;
    this.fadeStart = now;
    this.fadeEnd = now + CLEAR * shown.level;

    const t0 = this.fadeEnd;
    const pick = (i: number) => rig?.[i] ?? drawRank(this.rnd);
    const player = [
      { rank: pick(0), at: t0 },
      { rank: pick(2), at: t0 + 2 * DEAL },
    ];
    const dealer = [
      { rank: pick(1), at: t0 + DEAL },
      { rank: pick(3), at: t0 + 3 * DEAL },
    ];
    const turnAt = t0 + 4 * DEAL;
    const round: Round = {
      player,
      dealer,
      turnAt,
      deadline: turnAt + DECIDE,
      doneAt: Infinity,
      revealAt: Infinity,
      outcomeAt: Infinity,
      verdict: null,
      calmAt: Infinity,
    };
    this.round = round;
    this.shownPlayer = 0;
    this.shownDealer = 0;
    this.revealed = false;
    this.finished = false;

    // Un blackjack, d'un côté ou de l'autre, se règle sans tour du joueur : le
    // croupier regarde sous sa carte quand il montre un as ou un 10, et un
    // blackjack du joueur n'a rien à tirer.
    if (isNatural(ranks(player)) || isNatural(ranks(dealer))) {
      round.doneAt = turnAt;
      round.revealAt = dealer[1].at + REVEAL_AFTER;
      round.outcomeAt = round.revealAt + FLIP + SETTLE;
      round.verdict = judge(ranks(player), ranks(dealer));
    }
  }

  private hit(now: number): boolean {
    const r = this.round!;
    r.player.push({ rank: drawRank(this.rnd), at: now });
    const p = total(ranks(r.player)).value;
    if (p > 21) this.finish(now, false);
    else if (p === 21) this.finish(now, true);
    else r.deadline = now + DECIDE;
    return true;
  }

  /**
   * Le joueur s'arrête à `at`. S'il n'a pas sauté, le croupier joue : toute sa
   * main est tirée maintenant et posée sur la chronologie.
   */
  private finish(at: number, dealerPlays: boolean): void {
    const r = this.round!;
    r.doneAt = at;
    r.revealAt = at + REVEAL_AFTER;
    let t = r.revealAt + FLIP;
    if (dealerPlays) {
      while (dealerHits(ranks(r.dealer))) {
        t += DRAW;
        r.dealer.push({ rank: drawRank(this.rnd), at: t });
      }
    }
    r.outcomeAt = t + SETTLE;
    r.verdict = judge(ranks(r.player), ranks(r.dealer));
  }

  /** Fait avancer la main jusqu'à `now` : fin du temps de réflexion, événements. */
  private advance(now: number): void {
    const r = this.round;
    if (!r) return;

    // Le temps de réflexion écoulé : le joueur reste. Le croupier part de
    // l'échéance, pas de l'image qui l'a constatée — une image en retard ne
    // décale pas la suite.
    if (r.doneAt === Infinity && now >= r.turnAt && now >= r.deadline) {
      this.finish(r.deadline, true);
      this.events.push({ type: "stood" });
    }

    while (this.shownPlayer < r.player.length && r.player[this.shownPlayer].at <= now) {
      const c = r.player[this.shownPlayer++];
      this.events.push({ type: "dealt", toPlayer: true, rank: c.rank, hidden: false });
    }
    while (this.shownDealer < r.dealer.length && r.dealer[this.shownDealer].at <= now) {
      const k = this.shownDealer++;
      const c = r.dealer[k];
      this.events.push({ type: "dealt", toPlayer: false, rank: c.rank, hidden: k === 1 });
    }
    if (!this.revealed && now >= r.revealAt) {
      this.revealed = true;
      this.events.push({ type: "revealed", rank: r.dealer[1].rank });
    }
    if (!this.finished && r.verdict && now >= r.outcomeAt) {
      this.finished = true;
      this.events.push({
        type: "finished",
        verdict: r.verdict,
        player: ranks(r.player),
        dealer: ranks(r.dealer),
      });
    }
  }
}
