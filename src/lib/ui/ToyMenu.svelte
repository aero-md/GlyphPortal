<script module lang="ts">
  /* Même bascule que `Shell` et `Preview` — voir leurs requêtes média. Lue ici
     au montage pour choisir la taille des disques : le CSS sait passer le
     panneau en plein écran, il ne sait pas dire à `ToyPreview` quelle boîte
     prendre. */
  const NARROW = "(max-width: 1010px), (max-width: 1130px) and (max-aspect-ratio: 5 / 4)";
</script>

<script lang="ts">
  /* Le sélecteur de toy — ce qui reste du sommaire depuis qu'il a disparu
     (changement structurel, 2026-11-28). On passe d'un toy à l'autre par ce
     menu, déroulé depuis le bouton de la carte du toy (`SwitchCard`) ; la racine,
     elle, l'affiche d'office et à demeure (`pinned`) — voir `routes/+page.svelte`.

     Sur grand écran il prend **la place des cartes d'interaction, et elle
     seule** (29.11.2026 — il recouvrait d'abord la colonne du téléphone) : le
     téléphone reste visible à côté, la carte du toy au-dessus. En colonne
     unique il prend l'écran entier : une colonne de préview épinglée de 40 %
     de haut ne laisserait rien à la liste.

     Une liste et rien d'autre : pour chaque entrée la vignette, le nom, la
     ligne et une flèche. Pas de carte autour de chaque entrée, c'est l'espace
     qui les sépare. La tranche de l'ancien sommaire (« Glyph toy », « Outil
     web ») n'a pas suivi — la ligne dit déjà ce que fait l'entrée. */
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { _ } from "svelte-i18n";
  import ToyPreview from "../matrix/ToyPreview.svelte";
  import { deviceById, type Device } from "../matrix/devices";
  import { thumbGrid } from "../matrix/thumb";
  import { TOYS } from "../../routes/toys";
  import HaloglyphMark from "./HaloglyphMark.svelte";

  type Props = {
    /** L'appareil dont les vignettes empruntent la boucle — le réglage global. */
    device: Device;
    /** Le déclencheur, pour le rendre au focus et ignorer ses clics. */
    trigger?: HTMLElement;
    /**
     * Ouvert à demeure — la page d'arrivée, où il n'y a rien derrière : pas
     * de bouton de fermeture, ni Échap ni clic extérieur ne le referment.
     */
    pinned?: boolean;
    onclose?: () => void;
  };

  let { device, trigger, pinned = false, onclose }: Props = $props();

  const narrow = typeof matchMedia === "function" && matchMedia(NARROW).matches;
  const reduced =
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Boîte de la vignette, en px CSS — un plafond, voir `ToyPreview`. 112 tombe
     pile sur une cellule de 4 px d'un (3) en densité 1 (champ de 100, cerne de
     6), donc sur un disque qui remplit sa boîte. En colonne unique, 88 : sur un
     téléphone de 360 px, 112 laisserait moins de 170 px au texte. */
  const DISC = narrow ? 88 : 112;

  /* Le hublot Haloglyph se cale sur le disque **réellement peint** des autres
     entrées, pas sur la boîte — même raisonnement que sur l'ancien sommaire. */
  const appDisc = $derived(thumbGrid(device, DISC).discCss);
  const ICON_SIZE = Math.round(DISC * 0.92);

  /* Les entrées prêtes d'abord, dans l'ordre du catalogue ; celles qui n'ont
     pas de page (Haloglyph) en queue. Le menu est un sélecteur : une entrée
     qu'on ne peut pas choisir n'a rien à faire en tête de liste. */
  const entries = $derived(
    [...TOYS.filter((t) => t.ready), ...TOYS.filter((t) => !t.ready)].map((toy) => {
      const has4aPro = !!toy.preview?.phone4apro;
      const usePro = device.id === "phone4apro" && has4aPro;
      return {
        ...toy,
        href: `/${toy.slug}/`,
        src: usePro ? toy.preview!.phone4apro : toy.preview?.phone3,
        thumbDevice: toy.preview ? deviceById(usePro ? "phone4apro" : "phone3") : device,
        /* Propriété du toy, pas de l'appareil choisi — voir `home.phone3only`. */
        exclusive: !!toy.preview && !has4aPro,
      };
    }),
  );

  let panel = $state<HTMLElement>();

  /* Le focus entre dans le panneau, sur le panneau lui-même et non sur la
     première entrée : après un clic de souris, un anneau de focus sur un lien
     qu'on n'a pas visé serait du bruit. Tab mène à la première entrée.

     La page est verrouillée tant que le menu est ouvert — en colonne unique
     elle défile, et le doigt qui atteint le bas de la liste ferait sinon
     défiler la page dessous. Sur grand écran elle ne défile pas, le verrou n'y
     change rien. */
  onMount(() => {
    panel?.focus({ preventScroll: true });
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";

    /* Remesuré quand la liste change de taille — fenêtre redimensionnée,
       bascule en colonne unique — et pas seulement au défilement : une liste
       qui cesse de déborder doit perdre son chevron sans qu'on la touche. */
    const ro = new ResizeObserver(measureMore);
    if (list) ro.observe(list);
    measureMore();

    return () => {
      root.style.overflow = before;
      ro.disconnect();
    };
  });

  /* --- reste-t-il de la liste sous le bord ? ---
     Vrai tant qu'on n'a pas atteint le bas, faux sinon — et faux d'emblée si
     la liste tient entière. Quatre pixels de mou : l'arrondi sous-pixel du
     défilement laisse parfois `scrollTop` un poil sous son maximum. */
  let list = $state<HTMLElement>();
  let more = $state(false);

  function measureMore(): void {
    if (!list) return;
    more = list.scrollTop + list.clientHeight < list.scrollHeight - 4;
  }

  function close(refocus = false): void {
    if (pinned) return;
    onclose?.();
    if (refocus) trigger?.focus();
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    }
  }

  /* Un clic hors du panneau le referme, comme tout menu déroulant. Le
     déclencheur est exclu : c'est lui qui bascule, et le compter comme
     « dehors » refermerait puis rouvrirait d'un même clic. */
  function onpointerdown(e: PointerEvent): void {
    const t = e.target as Node | null;
    if (!t || panel?.contains(t) || trigger?.contains(t)) return;
    close();
  }

  /* Le toy affiché se reconnaît à l'URL : aucune page n'a à se nommer. Le
     choisir ne fait que refermer le menu — naviguer vers la même URL ne
     relancerait rien d'utile. Sur la page d'arrivée aucune entrée ne
     correspond : aucun toy n'y est actif, aucun n'est marqué. */
  const isCurrent = (href: string) => page.url.pathname === href;

  function pick(e: MouseEvent, href: string): void {
    if (!isCurrent(href)) return;
    e.preventDefault();
    close();
  }

  /* Le menu se déroule depuis le haut, comme il est tiré de l'en-tête. Un
     `clip-path` plutôt qu'une hauteur animée : rien ne se remet en page sous
     les vignettes pendant l'ouverture. */
  function drop(_node: Element, { out = false } = {}) {
    if (reduced) return { duration: 0 };
    return {
      duration: out ? 140 : 240,
      easing: (t: number) => 1 - Math.pow(1 - t, 3),
      css: (t: number) => `clip-path: inset(0 0 ${(1 - t) * 100}% 0); opacity: ${Math.min(1, t * 1.6)}`,
    };
  }
</script>

<svelte:window {onkeydown} />
<svelte:document {onpointerdown} />

<nav
  bind:this={panel}
  id="toy-menu"
  class="menu"
  aria-label={$_("common.menu.label")}
  tabindex="-1"
  in:drop
  out:drop={{ out: true }}
>
  <!-- La barre ne sert qu'en plein écran : l'en-tête de la page est alors
       recouvert, et son déclencheur avec. Sur grand écran le CSS la retire.
       Pas de bouton de fermeture quand le menu est à demeure : il n'y a rien
       derrière. -->
  <div class="bar">
    <p class="intro meta">{@html $_("home.intro")}</p>
    {#if !pinned}
      <button type="button" class="close" aria-label={$_("common.menu.close")} onclick={() => close(true)}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
        </svg>
      </button>
    {/if}
  </div>

  <ul class="list" bind:this={list} onscroll={measureMore}>
    {#each entries as toy (toy.slug)}
      {@const current = isCurrent(toy.href)}
      <li>
        <!-- Pas de `href` pour une entrée sans page — Haloglyph : un `<a>`
             sans `href` n'est pas un lien, ni focusable ni cliquable, et
             `.off` retire flèche et survol. Même règle que l'ancienne tuile. -->
        <a
          class="entry"
          class:off={!toy.ready}
          class:current
          href={toy.ready ? toy.href : undefined}
          aria-current={current ? "page" : undefined}
          onclick={(e) => pick(e, toy.href)}
        >
          {#if toy.slug === "haloglyph"}
            <span class="appicon-box" style:width="{DISC}px" style:height="{DISC}px" aria-hidden="true">
              <span class="appicon" style:width="{appDisc}px" style:height="{appDisc}px">
                <HaloglyphMark size={ICON_SIZE} />
              </span>
            </span>
          {:else}
            <ToyPreview src={toy.src} device={toy.thumbDevice} size={DISC} />
          {/if}

          <span class="body">
            <span class="name">{toy.name}</span>
            <span class="line">{$_(`home.lines.${toy.slug}`)}</span>
            {#if !toy.ready}
              <span class="tag label">{$_("home.soon")}</span>
            {/if}
            {#if toy.exclusive}
              <span class="tag label">{$_("home.phone3only")}</span>
            {/if}
          </span>

          <!-- La flèche dit « ça se choisit ». Sur l'entrée affichée, un point
               à l'accent à la place : il n'y a nulle part où aller, et le
               cercle est la marque de ce qui est allumé. -->
          {#if current}
            <span class="mark dot" aria-hidden="true"></span>
          {:else if toy.ready}
            <svg class="mark arrow" viewBox="0 0 20 12" width="20" height="12" aria-hidden="true">
              <path d="M0 6h18M13 1l5 5-5 5" />
            </svg>
          {/if}
        </a>
      </li>
    {/each}
  </ul>

  <!-- « Il y a une suite. » Posé sur le fondu du bas, hors de la liste pour
       échapper à son masque. Décoratif pour un lecteur d'écran, qui parcourt
       la liste entrée par entrée sans avoir à défiler. -->
  <span class="more" class:on={more} aria-hidden="true">
    <svg viewBox="0 0 16 10" width="16" height="10">
      <path d="M2 2l6 6 6-6" />
    </svg>
  </span>
</nav>

<style>
  /* Grand écran : la zone des cartes, exactement — `.deck` de `Shell`, sous
     la carte du toy qui reste visible et le referme. Il passe aussi
     par-dessus les fondus du rack (`z-index` 3).

     Il a d'abord été placé par lignes de grille dans `main` (colonne 1, puis
     2). Piège de cette époque, à retenir : pour un enfant absolu, une ligne
     de fin laissée en `auto` désigne le bord du conteneur, pas la fin de la
     colonne de départ — `grid-column: 1` l'étalait sur les deux colonnes.

     Verre plus dense que celui des cartes : les cartes sont juste dessous, et
     leur texte flouté à 42 % d'opacité reste assez contrasté pour brouiller
     une liste. */
  .menu {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    border-radius: 1rem;
    background: color-mix(in srgb, var(--bg) var(--menu-fill), transparent);
    -webkit-backdrop-filter: blur(28px) saturate(1.4);
    backdrop-filter: blur(28px) saturate(1.4);
    box-shadow:
      var(--glass-shadow),
      inset 0 1px 0 var(--glass-edge);
    overflow: hidden;
  }

  /* Densité du voile, par thème — réglée quand le panneau recouvrait le
     téléphone : en clair son dos noir bavait en tache grise à 72 %. Gardée
     sur le rack, où les cartes et leur texte demandent autant de couverture. */
  .menu {
    --menu-fill: 90%;
  }

  :global(:root[data-theme="dark"]) .menu {
    --menu-fill: 72%;
  }

  .menu:focus {
    outline: none;
  }

  .bar {
    display: none;
  }

  /* La seule zone qui défile du panneau. Pas `.scroll` d'`app.css` : sa
     chronologie nommée est déjà celle du rack, et deux zones sous le même nom
     rendent la chronologie inactive — les fondus du rack s'éteindraient.

     Les fondus sont donc un simple masque. Il est sans danger ici, contrairement
     au rack : aucune entrée ne porte de `backdrop-filter`, il n'y a pas de verre
     à priver de son fond. Le rembourrage vertical est au moins aussi haut que
     le fondu, pour qu'au repos la première et la dernière entrée soient
     entières.

     Le fondu du bas est plus long que celui du haut : il porte le chevron
     « il y a une suite » (`.more`), et à 28 px le texte de l'entrée coupée
     venait encore le toucher. */
  .list {
    --fade: 28px;
    --fade-end: 44px;
    flex: 1 1 auto;
    min-height: 0;
    margin: 0;
    padding: var(--fade) 1.6rem var(--fade-end);
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 1.6rem;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    -webkit-mask-image: linear-gradient(
      to bottom,
      transparent,
      #000 var(--fade),
      #000 calc(100% - var(--fade-end)),
      transparent
    );
    mask-image: linear-gradient(
      to bottom,
      transparent,
      #000 var(--fade),
      #000 calc(100% - var(--fade-end)),
      transparent
    );
  }

  /* Le chevron « il y a une suite » : centré au pied du panneau, sur le
     fondu de la liste. Il s'éteint au bas de la liste, ou si elle tient
     entière — un indicateur qui resterait allumé sans rien en dessous
     mentirait. Hors du hit-test : il ne doit pas voler le clic de l'entrée
     qu'il chevauche. */
  .more {
    position: absolute;
    left: 50%;
    bottom: 0.45rem;
    display: grid;
    place-items: center;
    color: var(--dim);
    opacity: 0;
    transform: translateX(-50%);
    pointer-events: none;
    transition: opacity 0.18s;
  }

  .more.on {
    opacity: 1;
    animation: nudge 2.4s ease-in-out infinite;
  }

  .more svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* Un léger va-et-vient vers le bas : il dit le sens du geste, pas
     seulement qu'il y a quelque chose. Coupé pour qui a demandé moins
     d'animations — le chevron fixe suffit. */
  @keyframes nudge {
    0%,
    100% {
      transform: translateX(-50%) translateY(0);
    }
    50% {
      transform: translateX(-50%) translateY(3px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .more.on {
      animation: none;
    }
  }

  .list::-webkit-scrollbar {
    display: none;
  }

  /* Vignette, texte, flèche. Aucun fond, aucun filet, aucun fond au survol non
     plus : une surface qui apparaît sous la souris ferait de chaque entrée la
     carte qu'elle ne doit pas être. Le survol passe par le nom et la flèche. */
  .entry {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 1.4rem;
    border-radius: 0.5rem;
  }

  .entry:hover,
  .entry:focus-visible {
    text-decoration: none;
  }

  .entry.off {
    cursor: default;
  }

  .body {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .name {
    font-size: 15px;
    letter-spacing: 0.22em;
    color: var(--ink);
    transition: color 0.12s;
  }

  .entry:not(.off):hover .name,
  .entry:not(.off):focus-visible .name,
  .entry.current .name {
    color: var(--accent);
  }

  .off .name {
    color: var(--dim);
  }

  /* Une phrase, lue comme une phrase — voir `.line` de l'ancien sommaire. */
  .line {
    font-size: 14px;
    line-height: 1.55;
    color: var(--dim);
  }

  .tag {
    font-size: 10px;
    color: var(--faint);
  }

  .mark {
    flex: none;
  }

  .arrow {
    fill: none;
    stroke: var(--faint);
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition:
      stroke 0.12s,
      transform 0.12s;
  }

  .entry:hover .arrow,
  .entry:focus-visible .arrow {
    stroke: var(--ink);
    transform: translateX(3px);
  }

  .dot {
    width: 7px;
    height: 7px;
    margin-inline: 6.5px;
    border-radius: 50%;
    background: var(--accent);
  }

  /* Repris de l'ancien sommaire : la boîte tient la place d'une vignette, le
     hublot est au diamètre du disque réel des autres entrées. */
  .appicon-box {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .appicon {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.18);
  }

  :global(:root[data-theme="dark"]) .appicon {
    background: #000;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55);
  }

  /* Colonne unique : plein écran. `fixed` sort le panneau de la grille — aucun
     ancêtre ne porte de `transform` ni de filtre, donc c'est bien la fenêtre
     qui sert de repère. L'en-tête de la page est recouvert : la barre en
     reprend la ligne d'intro et porte de quoi refermer. */
  @media (max-width: 1010px), (max-width: 1130px) and (max-aspect-ratio: 5 / 4) {
    .menu {
      position: fixed;
      inset: 0;
      z-index: 20;
      border-radius: 0;
      box-shadow: none;
      --menu-fill: 90%;
    }

    :global(:root[data-theme="dark"]) .menu {
      --menu-fill: 84%;
    }

    .bar {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      margin: 0 1.2rem;
      padding: 1.2rem 0 1rem;
      border-bottom: 1px solid var(--line);
    }

    .intro {
      margin: 0;
      min-width: 0;
      font-size: 11px;
    }

    /* Même accent que la ligne d'intro de l'ancien sommaire — `:global` parce
       que ce `<b>` vient du dictionnaire par `{@html}`. */
    .intro :global(b) {
      color: var(--accent);
      font-weight: inherit;
    }

    .close {
      flex: none;
      display: grid;
      place-items: center;
      width: 2.2rem;
      height: 2.2rem;
      border: 0;
      border-radius: 0.7rem;
      background: var(--seg-track);
      color: var(--dim);
      cursor: pointer;
      transition:
        background 0.12s,
        color 0.12s;
    }

    .close:hover {
      background: var(--seg-hover);
      color: var(--ink);
    }

    .close svg {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.4;
      stroke-linecap: round;
    }

    .list {
      padding-inline: 1.2rem;
      gap: 1.4rem;
    }

    .entry {
      gap: 1rem;
    }

    .line {
      font-size: 13px;
    }
  }
</style>
