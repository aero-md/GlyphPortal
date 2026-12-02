<script lang="ts">
  import { DEFAULT_DEVICE, frameOf, type Frame } from "$lib";
  import { offFrame, onFrame } from "$lib/matrix/frames";
  import { modeParam } from "$lib/modeParam";
  import { Shaker, type ShakeStatus } from "$lib/motion/shake";
  import { onMount } from "svelte";
  import { _ } from "svelte-i18n";
  import Card from "$lib/ui/Card.svelte";
  import PreviewPane from "$lib/matrix/PreviewPane.svelte";
  import type { PreviewMode } from "$lib/matrix/Preview.svelte";
  import Seg from "$lib/ui/Seg.svelte";
  import Shell from "$lib/ui/Shell.svelte";
  import { SlotRenderer, type JackpotFx } from "./lib/render";
  import { RouletteRenderer, type Shown } from "./lib/roulette";
  import { BlackjackRenderer } from "./lib/blackjack";
  import {
    BlackjackTable,
    total,
    valueOf,
    type Outcome,
    type Phase as BjPhase,
    type Rank,
    type Total,
    type Verdict,
  } from "./lib/cards";
  import {
    RESULT_DUR,
    STOPS,
    draw,
    idleTargets,
    makePlan,
    offsetAt,
    resultOf,
    targetOffset,
    type Mode,
    type Plan,
    type ResultType,
  } from "./lib/slot";
  import {
    BLINK,
    DIP,
    HOLD,
    PRE,
    REVEAL,
    W_IDLE,
    ballRadial,
    draw as drawPocket,
    makeSpin,
    stageAt,
    wheelAngle,
    type Color,
    type Spin,
    type Stage,
  } from "./lib/wheel";

  const VERSION = "01";

  /* Trois rouleaux de sept colonnes plus deux gouttières font vingt-trois
     colonnes, et la couronne de la roulette n'aurait pas une cellule par case
     sur une grille de treize : les deux jeux sont dessinés pour les 25 × 25 du
     (3) et ne se réduisent pas. L'appareil est donc figé. */
  const device = DEFAULT_DEVICE;
  const slotRenderer = new SlotRenderer(device);
  const rouletteRenderer = new RouletteRenderer(device);
  const blackjackRenderer = new BlackjackRenderer(device);

  let mode = $state<PreviewMode>("phone");

  /** Le jeu à l'écran. L'appui long passe au suivant, dans cet ordre, comme sur le toy. */
  type Game = "slot" | "roulette" | "blackjack";
  const GAMES: Game[] = ["slot", "roulette", "blackjack"];
  /** `?mode=roulette`, `?mode=blackjack` : un lien qui ouvre sur un autre jeu. */
  const MODE = modeParam<Game>({ slot: "slot", roulette: "roulette", blackjack: "blackjack" }, "slot");
  let game = $state<Game>(MODE.read());

  /* Le message éphémère est gardé sous forme de **fonction**, pas de texte.
     Un texte y serait figé dans la langue qui avait cours à l'instant où il a
     été posé, et un changement de langue laisserait une phrase orpheline au
     pied de page. La fonction relit le dictionnaire courant à chaque rendu. */
  let noticeFn = $state<(() => string) | null>(null);
  const notice = $derived(noticeFn ? noticeFn() : "");

  let frame = $state<Frame>(frameOf(device, new Float32Array(device.cells)));

  const now = () => performance.now() / 1000;

  /* --- état de la machine à sous ---
     Hors du système réactif : la boucle le lit et l'écrit soixante fois par
     seconde, et rien dans la page n'en dépend directement. Ce qui doit remonter
     à l'interface passe par les `$state` plus bas, écrits seulement quand ils
     changent. */
  let machineMode: Mode = "idle";
  let offsets: number[] = idleTargets().map((k, i) => targetOffset(i, k));
  let plans: Plan[] | null = null;
  let targets: [number, number, number] | null = null;
  let t0 = 0;
  let resultStart = 0;
  let resultType: ResultType | null = null;
  let fx: JackpotFx | null = null;
  let announced = -1;

  /* La ligne d'état, gardée en **clé** et non en phrase, pour la même raison
     que la note ci-dessus — elle, en plus, reste à l'écran indéfiniment. */
  type StatusKey = "idle" | "spinning" | "reel" | "jackpot" | "win" | "lose";
  let statusKey = $state<StatusKey>("idle");
  let statusReel = $state(0);

  let progress = $state(0);
  /** Un geste est-il refusé en ce moment ? Vrai tant qu'un rouleau tourne ou que la bille roule. */
  let busy = $state(false);
  /** Le dernier tirage de la machine, pour la carte de relevé. */
  let lastRoll = $state<{ syms: [number, number, number]; type: ResultType } | null>(null);

  /** Le tirage en cours est-il conclu ? Dès l'arrêt du dernier rouleau. */
  const slotStopped = (n: number) => machineMode !== "spin" || n - t0 >= STOPS[2];

  /** Passe en résultat : rouleaux recalés sur leur cible, effets armés. */
  function enterResult(n: number) {
    if (!targets) return;
    machineMode = "result";
    resultStart = n;
    resultType = resultOf(targets);
    offsets = targets.map((k, i) => targetOffset(i, k));
    lastRoll = { syms: targets, type: resultType };
    fx = resultType === "jackpot" ? slotRenderer.makeFx() : null;
    statusKey = resultType;
  }

  /**
   * Lance la machine — ce que fait la secousse.
   *
   * **On relance dès que le dernier rouleau est arrêté**, sans attendre la fin
   * des effets : un jackpot de 7,5 s n'est pas un temps mort qu'on doit subir.
   * Relancé dans les 0,15 s entre l'arrêt et l'annonce, le tirage est d'abord
   * conclu — il compte au relevé comme les autres.
   */
  function spin(force?: "win" | "jackpot") {
    const n = now();
    if (!slotStopped(n)) {
      refuse(() => $_("glyphslot.stillSpinning"));
      return;
    }
    if (machineMode === "spin") enterResult(n);
    resultType = null;
    fx = null;
    targets = draw(force);
    plans = offsets.map((o, i) => makePlan(i, o, targets![i], STOPS[i]));
    t0 = n;
    machineMode = "spin";
    announced = -1;
    statusKey = "spinning";
  }

  /* --- état de la roulette --- même règle : hors du système réactif. */
  let rSpin: Spin | null = null;
  /** Le résultat encore affiché quand un lancer part — il s'éteint d'abord. */
  let rFrom: Shown | null = null;
  /** Le résultat posé, affiché `HOLD` secondes puis rendu au cylindre au repos. */
  let rShown: Shown | null = null;
  /** Instant où le résultat a fini de s'allumer : c'est de là que court `HOLD`. */
  let rShownAt = 0;
  let rT0 = 0;
  let rLanded = false;
  /** Phase du cylindre au repos — reprise par le lancer, pour qu'il ne saute pas. */
  let wIdle = 0;

  type Phase = Stage | "idle" | "result";
  let rPhase = $state<Phase>("idle");
  let rHop = $state(0);

  /** Lancers gardés à l'historique de la roulette. */
  const HISTORY = 12;
  type Roll = { result: number; color: Color; hops: number };
  let history = $state<Roll[]>([]);
  let tally = $state<Record<Color, number>>({ red: 0, black: 0, zero: 0 });
  const lastPocket = $derived(history[0] ?? null);

  /** Relève le lancer en cours, une seule fois — à la pose. */
  function recordLanding(s: Spin) {
    if (rLanded) return;
    rLanded = true;
    history = [{ result: s.result, color: s.color, hops: s.hops.length }, ...history].slice(
      0,
      HISTORY,
    );
    tally[s.color] += 1;
  }

  /**
   * Lance la bille — ce que fait la secousse en mode roulette.
   *
   * Refusé tant qu'elle roule ; permis **dès qu'elle est posée**, comme la
   * machine dès l'arrêt du dernier rouleau. Relancé pendant la révélation : si
   * le cylindre est encore à l'écran, il continue d'où il en est ; sinon c'est
   * le numéro qui s'éteint avant qu'il revienne.
   *
   * Relancé pendant le retour au repos : numéro à demi éteint, son fondu
   * reprend là où il en est — `ease` étant symétrique, avancer l'origine de
   * `PRE · (1 − tb / DIP)` retombe exactement sur la luminosité affichée ;
   * cylindre déjà revenu, il continue de tourner.
   */
  function launchBall(force?: Color) {
    const n = now();
    let w0 = wIdle;
    let from: Shown | null = rShown;
    let lead = from ? PRE : 0;
    if (rSpin) {
      const t = n - rT0;
      if (t < rSpin.tLand) {
        refuse(() => $_("glyphslot.roulette.reject.spinning"));
        return;
      }
      recordLanding(rSpin);
      if (t < rSpin.tLand + BLINK + DIP) {
        w0 = wheelAngle(rSpin, t);
        from = null;
        lead = 0;
      } else {
        from = { result: rSpin.result, color: rSpin.color };
        lead = PRE;
      }
    } else if (rShown) {
      const tb = n - rShownAt - HOLD;
      if (tb >= DIP) {
        from = null;
        lead = 0;
      } else if (tb > 0) lead = PRE * (1 - tb / DIP);
    }
    rShown = null;
    rFrom = from;
    rSpin = makeSpin(drawPocket(force), Math.random, w0);
    rLanded = false;
    rT0 = n + lead;
  }

  /* --- état du blackjack ---
     La table tient tout : la main, sa chronologie, le temps de réflexion. La
     page n'en garde que ce que le rack affiche. */
  const bj = new BlackjackTable();
  let bjPhase = $state<BjPhase>("idle");
  /** Le total du joueur pendant son tour, écrit « 7/17 » quand il est souple. */
  let bjHand = $state("");
  /** La dernière main jugée, pour la carte de relevé. */
  type Hand = { verdict: Verdict; player: Rank[]; dealer: Rank[] };
  let bjLast = $state<Hand | null>(null);
  const TALLY = ["win", "push", "lose"] as const;
  let bjTally = $state<Record<(typeof TALLY)[number], number>>({ win: 0, push: 0, lose: 0 });

  /** Tour du joueur : la secousse tire une carte. */
  const bjTurn = $derived(game === "blackjack" && bjPhase === "player");
  /** Table libre : on peut distribuer — et changer de jeu. */
  const bjFree = $derived(bjPhase === "idle" || bjPhase === "result");

  const handText = (t: Total) => (t.soft ? `${t.value - 10}/${t.value}` : String(t.value));
  const cardText = (r: Rank) => (r === 1 ? "A" : String(valueOf(r)));

  function recordHand(h: Hand) {
    bjLast = h;
    const o: Outcome = h.verdict.outcome;
    bjTally[o === "blackjack" ? "win" : o] += 1;
  }

  /**
   * La secousse en mode blackjack : distribue, ou tire une carte pendant le
   * tour du joueur. `rig` : les quatre cartes de la donne, pour le forçage.
   */
  function shakeTable(rig?: Rank[]) {
    const n = now();
    const p = bj.phase(n);
    if (rig && p === "player") return;
    if (!bj.shake(n, rig))
      refuse(() => $_(p === "deal" ? "glyphslot.blackjack.reject.deal" : "glyphslot.blackjack.reject.dealer"));
  }

  /** Une donne forcée : un blackjack du joueur, ou du croupier. */
  function dealRigged(side: "player" | "dealer") {
    const ten = () => 10 + Math.floor(Math.random() * 4);
    const low = () => 2 + Math.floor(Math.random() * 8);
    // Une carte basse en face : l'autre côté ne peut pas avoir de blackjack.
    shakeTable(side === "player" ? [1, low(), ten(), low()] : [low(), 1, low(), ten()]);
  }

  /** La secousse — et le bouton qui la simule : lance le jeu à l'écran. */
  function launch() {
    if (game === "slot") spin();
    else if (game === "roulette") launchBall();
    else shakeTable();
  }

  /**
   * Changer de jeu — ce que fait l'appui long.
   *
   * Refusé en plein tirage : changer de jeu ferait disparaître un résultat déjà
   * tiré. Le jeu quitté est posé au repos — tirage conclu, effets coupés —
   * pour qu'on le retrouve tel qu'on l'a laissé, et pas au milieu d'un jackpot.
   */
  let segKey = $state(0);

  function switchGame(to?: Game) {
    const target = to ?? GAMES[(GAMES.indexOf(game) + 1) % GAMES.length];
    if (target === game) return;
    const n = now();
    if (game === "blackjack") {
      if (!bj.canSwitch(n)) {
        refuse(() => $_("glyphslot.blackjack.reject.hand"));
        segKey++;
        return;
      }
      bj.rest(n);
    } else if (game === "slot") {
      if (!slotStopped(n)) {
        refuse(() => $_("glyphslot.stillSpinning"));
        segKey++;
        return;
      }
      if (machineMode === "spin") enterResult(n);
      machineMode = "idle";
      resultType = null;
      fx = null;
      statusKey = "idle";
    } else if (rSpin) {
      if (n - rT0 < rSpin.tLand) {
        refuse(() => $_("glyphslot.roulette.reject.spinning"));
        segKey++;
        return;
      }
      recordLanding(rSpin);
      wIdle = wheelAngle(rSpin, n - rT0);
      rShown = { result: rSpin.result, color: rSpin.color };
      rShownAt = n;
      rSpin = null;
      rFrom = null;
    }
    game = target;
    MODE.write(target);
    const picked = target;
    flash(() => $_(`glyphslot.games.${picked}`));
  }

  $effect(() => {
    let raf = 0;
    let last = now();

    const step = () => {
      const n = now();
      const dt = Math.min(0.1, n - last);
      last = n;

      if (game === "slot") stepSlot(n);
      else if (game === "roulette") stepRoulette(n, dt);
      else stepBlackjack(n);

      raf = onFrame(step);
    };

    raf = onFrame(step);
    return () => offFrame(raf);
  });

  function stepSlot(n: number) {
    if (machineMode === "spin" && plans && targets) {
      const t = n - t0;
      offsets = plans.map((p) => offsetAt(p, t));
      progress = Math.min(t / 5, 1);

      // « Rouleau 1 arrêté… » : le suspense du toy tient à ce que les trois
      // ne se posent pas ensemble, autant le dire.
      const stopped = STOPS.filter((s) => t >= s).length;
      if (stopped !== announced && stopped > 0 && stopped < 3) {
        announced = stopped;
        statusReel = stopped;
        statusKey = "reel";
      }

      if (t >= STOPS[2] + 0.15) enterResult(n);
    } else if (machineMode === "idle") {
      progress = 0;
    }

    if (machineMode === "result" && resultType && n - resultStart > RESULT_DUR[resultType]) {
      machineMode = "idle";
      resultType = null;
      fx = null;
      statusKey = "idle";
    }

    const b = !slotStopped(n);
    if (b !== busy) busy = b;

    const result =
      machineMode === "result" && resultType
        ? { type: resultType, elapsed: n - resultStart, fx }
        : null;

    frame = frameOf(device, slotRenderer.render(offsets, result).slice());
  }

  function stepRoulette(n: number, dt: number) {
    if (rSpin) {
      const t = n - rT0;

      // Le relevé se fait à la pose, pas à l'affichage : c'est là que le numéro
      // existe. Le rack se met à jour pendant que la case clignote.
      if (t >= rSpin.tLand) recordLanding(rSpin);

      if (t >= rSpin.tShown) {
        rShown = { result: rSpin.result, color: rSpin.color };
        rShownAt = rT0 + rSpin.tShown;
        wIdle = wheelAngle(rSpin, rSpin.tShown);
        rSpin = null;
        rFrom = null;
      } else {
        const st = stageAt(rSpin, t);
        if (st !== rPhase) rPhase = st;
        const hop = st === "bounce" ? ballRadial(rSpin, t).n : 0;
        if (hop !== rHop) rHop = hop;
        progress = Math.max(0, Math.min(1, t / rSpin.tShown));
        const b = t < rSpin.tLand;
        if (b !== busy) busy = b;
        frame = frameOf(device, rouletteRenderer.spin(rSpin, t, rFrom).slice());
        return;
      }
    }

    if (busy) busy = false;
    progress = 0;
    rHop = 0;
    // le cylindre tourne aussi derrière le numéro : il revient où il en est
    wIdle += W_IDLE * dt;
    if (rShown) {
      const tb = n - rShownAt - HOLD;
      if (tb < 0) {
        if (rPhase !== "result") {
          rPhase = "result";
          frame = frameOf(device, rouletteRenderer.shown(rShown).slice());
        }
        // un résultat affiché est une image fixe : rien à redessiner
        return;
      }
      if (tb < DIP + REVEAL) {
        frame = frameOf(device, rouletteRenderer.back(rShown, wIdle, tb).slice());
        return;
      }
      rShown = null;
    }
    // au repos, le cylindre tourne doucement — une table ouverte, pas éteinte
    if (rPhase !== "idle") rPhase = "idle";
    frame = frameOf(device, rouletteRenderer.idle(wIdle).slice());
  }

  function stepBlackjack(n: number) {
    const view = bj.update(n);
    for (const e of bj.drainEvents()) if (e.type === "finished") recordHand(e);

    const p = bj.phase(n);
    if (p !== bjPhase) bjPhase = p;
    const r = bj.current;
    if (p === "player" && r) {
      const s = handText(total(r.player.filter((c) => c.at <= n).map((c) => c.rank)));
      if (s !== bjHand) bjHand = s;
    }

    // la barre du rack suit celle du hublot : le temps de réflexion qui reste
    progress = view.kind === "table" && view.timer !== null ? view.timer : 0;
    const b = !bj.canShake(n);
    if (b !== busy) busy = b;
    frame = frameOf(device, blackjackRenderer.render(view).slice());
  }

  /* Au changement de jeu, l'image fixe du résultat de la roulette doit être
     redessinée : la boucle ne la repeint qu'à l'entrée dans l'état. Pas si
     `HOLD` est passé entre-temps — la boucle enchaîne alors sur le retour au
     repos, et le numéro aurait flashé une image. */
  $effect(() => {
    if (game === "roulette" && rShown && now() - rShownAt < HOLD) {
      rPhase = "result";
      frame = frameOf(device, rouletteRenderer.shown(rShown).slice());
    }
  });

  /* --- la secousse ---
     L'accéléromètre du téléphone qui affiche la page, quand il y en a un. Sur
     Android il écoute dès l'ouverture ; iOS — et Chrome de bureau, qui déclare
     la même API — exigent un geste avant de le prêter, d'où le bouton
     « Activer ». Ailleurs il est muet, et le bouton « Secouer » du rack le
     remplace — voir `$lib/motion/shake.ts`. */
  const shaker = new Shaker();
  let sensor = $state<ShakeStatus>(shaker.status);

  type MotionCtor = typeof DeviceMotionEvent & { requestPermission?: () => Promise<string> };
  const needsGesture =
    typeof window !== "undefined" &&
    "DeviceMotionEvent" in window &&
    typeof (DeviceMotionEvent as MotionCtor).requestPermission === "function";

  onMount(() => {
    shaker.onshake = () => launch();
    shaker.onlevel = (_level, s) => {
      if (s !== sensor) sensor = s;
    };
    if (shaker.supported && !needsGesture) void shaker.start();
    return () => shaker.stop();
  });

  let flashTimer: ReturnType<typeof setTimeout>;
  function flash(msg: (() => string) | null) {
    noticeFn = msg;
    clearTimeout(flashTimer);
    if (msg) flashTimer = setTimeout(() => (noticeFn = null), 2600);
  }

  /* Le refus se dit **dans la carte**, sur la ligne d'état que l'œil suit déjà
     pendant un tirage — voir la même note dans Just a dice. */
  let rejectFn = $state<(() => string) | null>(null);
  const reject = $derived(rejectFn ? rejectFn() : "");
  let rejectTimer: ReturnType<typeof setTimeout>;
  function refuse(msg: (() => string) | null) {
    rejectFn = msg;
    clearTimeout(rejectTimer);
    if (msg) rejectTimer = setTimeout(() => (rejectFn = null), 2200);
  }

  let showForce = $state(false);

  const bjStatus = $derived(
    bjPhase === "player"
      ? $_("glyphslot.blackjack.status.player", { values: { hand: bjHand } })
      : bjPhase === "result" && bjLast
        ? $_(`glyphslot.blackjack.result.${bjLast.verdict.reason}`, {
            values: { p: bjLast.verdict.player, d: bjLast.verdict.dealer },
          })
        : $_(`glyphslot.blackjack.status.${bjPhase === "result" ? "idle" : bjPhase}`),
  );

  const status = $derived(
    game === "blackjack"
      ? bjStatus
      : game === "slot"
      ? statusKey === "reel"
        ? $_("glyphslot.status.reel", { values: { n: statusReel } })
        : $_(`glyphslot.status.${statusKey}`)
      : rPhase === "idle"
        ? $_("glyphslot.status.idle")
        : rPhase === "bounce"
          ? $_("glyphslot.roulette.status.bounce", { values: { n: rHop } })
          : rPhase === "landed" || rPhase === "reveal"
            ? $_("glyphslot.roulette.status.landed", { values: { hops: lastPocket?.hops ?? 0 } })
            : $_(`glyphslot.roulette.status.${rPhase}`),
  );

  const rollText = $derived(
    lastRoll ? lastRoll.syms.map((k) => $_(`glyphslot.symbols.${k}`)).join(" · ") : "—",
  );
  const resultText = $derived(lastRoll ? $_(`glyphslot.result.${lastRoll.type}`) : "—");

  const COLORS: Color[] = ["red", "black", "zero"];
</script>

<svelte:head>
  <title>GLYPHSLOT</title>
  <meta name="description" content={$_("glyphslot.description")} />
</svelte:head>

<Shell
  title="Glyphslot"
  sub={$_("glyphslot.sub")}
  stamp={VERSION}
  {device}
  devices={[device]}
  bind:mode
  repo="https://github.com/aero-md/glyphslot"
  {notice}
>
  {#snippet preview()}
    <PreviewPane
      {frame}
      {device}
      devices={[device]}
      {mode}
      onlongpress={() => switchGame()}
    />
  {/snippet}

  {#snippet rack()}
    <!-- [01], juste sous « Rendu » que pose `Shell` : la page est une
         préview, le toy est un APK qui s'installe sur le téléphone. Sans cette
         carte, rien ne dit où il se récupère. Le jeu est le seul réglage qui
         change ce qui tourne sur le téléphone : il est ici, comme le solide de
         Just a dice. Le jeu en titre à droite — l'appareil est déjà celui de
         la carte du dessus. -->
    <Card ref="01" title={$_("common.kind.toy")} stat={$_(`glyphslot.games.${game}`)}>
      <p class="note">
        <b>GLYPHSLOT</b>
        {$_("common.toyCard.apk", { values: { device: device.name } })}
      </p>
      <div class="btns">
        <a
          href="https://github.com/aero-md/glyphslot/releases"
          target="_blank"
          rel="noopener noreferrer">{$_("common.toyCard.download")}</a
        >
      </div>
      <!-- Remonté à chaque refus : `Seg` retient localement l'option cliquée,
           et un changement de jeu refusé en plein tirage laissait le sélecteur
           sur un jeu qui n'est pas à l'écran. -->
      {#key segKey}
        <Seg
          label={$_("glyphslot.games.seg")}
          value={game}
          options={[
            { v: "slot", t: $_("glyphslot.games.slot") },
            { v: "roulette", t: $_("glyphslot.games.roulette") },
            { v: "blackjack", t: $_("glyphslot.games.blackjack") },
          ]}
          onchange={(v) => switchGame(v)}
        />
      {/key}
    </Card>

    <Card
      ref="02"
      title={$_("glyphslot.spinCard.title")}
      stat={bjTurn
        ? $_("glyphslot.blackjack.yourTurn")
        : busy
          ? $_("glyphslot.spinCard.running")
          : $_("glyphslot.spinCard.idle")}
      cta={!busy}
    >
      <div class="bar" class:idle={progress === 0} aria-hidden="true">
        <span style="width:{progress * 100}%"></span>
      </div>
      <p
        class="status"
        class:accent={!!reject ||
          (game === "slot" && statusKey === "jackpot") ||
          (game === "blackjack" && bjPhase === "result" && bjLast?.verdict.outcome === "blackjack")}
      >
        {reject || status}
      </p>
      <div class="btns">
        <!-- Pendant le tour du joueur, la secousse tire une carte : le bouton
             qui la simule le dit. -->
        <button type="button" onclick={launch} disabled={busy}>
          {bjTurn ? $_("glyphslot.blackjack.hit") : $_("glyphslot.spinCard.shake")}
        </button>
        <button
          type="button"
          class:on={showForce}
          aria-pressed={showForce}
          onclick={() => (showForce = !showForce)}>{$_("glyphslot.spinCard.force")}</button
        >
      </div>
      {#if showForce}
        <div class="btns">
          {#if game === "slot"}
            <button type="button" onclick={() => spin("win")} disabled={busy}>
              {$_("glyphslot.spinCard.forceWin")}
            </button>
            <button type="button" onclick={() => spin("jackpot")} disabled={busy}>
              {$_("glyphslot.spinCard.forceJackpot")}
            </button>
          {:else if game === "roulette"}
            {#each COLORS as c (c)}
              <button type="button" onclick={() => launchBall(c)} disabled={busy}>
                {$_(`glyphslot.roulette.colors.${c}`)}
              </button>
            {/each}
          {:else}
            <!-- Une donne forcée n'a de sens que table libre : pendant le tour
                 du joueur, la secousse tire une carte. -->
            <button type="button" onclick={() => dealRigged("player")} disabled={!bjFree}>
              {$_("glyphslot.blackjack.forceNatural")}
            </button>
            <button type="button" onclick={() => dealRigged("dealer")} disabled={!bjFree}>
              {$_("glyphslot.blackjack.forceDealer")}
            </button>
          {/if}
        </div>
        <p class="note">
          {@html game === "slot"
            ? $_("glyphslot.spinCard.note1")
            : game === "roulette"
              ? $_("glyphslot.roulette.forceNote")
              : $_("glyphslot.blackjack.forceNote")}
        </p>
      {/if}
      <p class="note">{@html $_("glyphslot.spinCard.note2")}</p>

      <div class="sensor">
        <span class="k">{$_("glyphslot.sensor.label")}</span>
        <span class="v" class:live={sensor === "live"}>{$_(`glyphslot.sensor.state.${sensor}`)}</span>
        {#if sensor === "off" && shaker.supported}
          <span class="btns">
            <button type="button" onclick={() => shaker.start()}>{$_("glyphslot.sensor.enable")}</button>
          </span>
        {/if}
      </div>
    </Card>

    {#if game === "slot"}
      <Card ref="03" title={$_("glyphslot.roll.title")} stat={resultText}>
        <dl class="readout">
          <dt>{$_("glyphslot.roll.symbols")}</dt>
          <dd>{rollText}</dd>
          <dt>{$_("glyphslot.roll.result")}</dt>
          <dd class:accent={lastRoll?.type === "jackpot"}>{resultText}</dd>
        </dl>
        <p class="note">{$_("glyphslot.roll.note")}</p>
      </Card>
    {:else if game === "blackjack"}
      <Card
        ref="03"
        title={$_("glyphslot.blackjack.last.title")}
        stat={bjLast ? $_(`glyphslot.blackjack.outcome.${bjLast.verdict.outcome}`) : "—"}
      >
        <!-- Les cartes comme la matrice les écrit — figures à 10, as en A —,
             puis le total. -->
        <dl class="readout">
          <dt>{$_("glyphslot.blackjack.last.dealer")}</dt>
          <dd>
            {bjLast ? `${bjLast.dealer.map(cardText).join(" ")} · ${bjLast.verdict.dealer}` : "—"}
          </dd>
          <dt>{$_("glyphslot.blackjack.last.player")}</dt>
          <dd class:accent={bjLast?.verdict.outcome === "blackjack"}>
            {bjLast ? `${bjLast.player.map(cardText).join(" ")} · ${bjLast.verdict.player}` : "—"}
          </dd>
        </dl>
        {#if bjLast}
          <p class="tally">
            {#each TALLY as k (k)}
              <span>{$_(`glyphslot.blackjack.tally.${k}`)} <b>{bjTally[k]}</b></span>
            {/each}
          </p>
        {/if}
        <p class="note">{$_("glyphslot.blackjack.last.note")}</p>
      </Card>
    {:else}
      <Card
        ref="03"
        title={$_("glyphslot.roulette.last.title")}
        stat={lastPocket ? $_(`glyphslot.roulette.colors.${lastPocket.color}`) : "—"}
      >
        <dl class="readout">
          <dt>{$_("glyphslot.roulette.last.number")}</dt>
          <dd class="big">{lastPocket ? lastPocket.result : "—"}</dd>
          <dt>{$_("glyphslot.roulette.last.color")}</dt>
          <dd>{lastPocket ? $_(`glyphslot.roulette.colors.${lastPocket.color}`) : "—"}</dd>
          <dt>{$_("glyphslot.roulette.last.hops")}</dt>
          <dd>{lastPocket ? lastPocket.hops : "—"}</dd>
        </dl>

        {#if history.length}
          <span class="k">{$_("glyphslot.roulette.last.history")}</span>
          <!-- La barre de la matrice, en petit : pleine pour le rouge, en contour
               pour le noir, absente pour le zéro. Le rack pourrait écrire la
               couleur en toutes lettres ; il reprend plutôt le signe du toy,
               pour qu'on l'apprenne ici avant de le lire sur le hublot. -->
          <ol class="history">
            {#each history as r, i (i)}
              <li class:first={i === 0}>
                <span class="n">{r.result}</span>
                <span class="mark {r.color}"></span>
              </li>
            {/each}
          </ol>
          <p class="tally">
            {#each COLORS as c (c)}
              <span>{$_(`glyphslot.roulette.colors.${c}`)} <b>{tally[c]}</b></span>
            {/each}
          </p>
        {/if}
        <p class="note">{$_("glyphslot.roulette.last.note")}</p>
      </Card>
    {/if}
  {/snippet}
</Shell>

<style>
  .status {
    margin: 0;
    font-size: 11px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--dim);
  }

  /* Progression du lancement : un filet, pas une barre à coins arrondis. Elle
     n'a pas de graduation — elle dit « ça tourne encore », pas « il reste tant ». */
  .bar {
    height: 2px;
    background: var(--line);
  }

  .bar.idle {
    background: transparent;
  }

  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }

  .k {
    font-size: 10px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--faint);
  }

  .sensor {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
    font-size: 11px;
  }

  .sensor .v {
    color: var(--dim);
  }

  .sensor .v.live {
    color: var(--ink);
  }

  .readout {
    margin: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.28rem 1rem;
    font-size: 11px;
  }

  .readout dt {
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--faint);
  }

  .readout dd {
    margin: 0;
    text-align: right;
    color: var(--ink);
  }

  .readout dd.big {
    font-size: 15px;
    line-height: 1;
  }

  .history {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .history li {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    min-width: 1.6rem;
    font-size: 11px;
    color: var(--dim);
  }

  .history li.first {
    color: var(--ink);
  }

  /* La barre du hublot : pleine = rouge, contour = noir, rien = zéro. Le rouge
     prend l'accent — c'est le seul endroit de la page où la couleur dit
     littéralement ce qu'elle est. */
  .mark {
    width: 100%;
    height: 5px;
    box-sizing: border-box;
  }

  .mark.red {
    background: var(--accent);
  }

  .mark.black {
    border: 1px solid var(--ink);
  }

  .tally {
    margin: 0;
    display: flex;
    gap: 1.2rem;
    font-size: 11px;
    color: var(--dim);
  }

  .tally b {
    color: var(--ink);
    font-weight: 500;
  }
</style>
