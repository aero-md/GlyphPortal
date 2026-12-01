<script lang="ts">
  /* La coquille de page, commune à toutes les préviews du portail.
     Repères d'angle, deux colonnes, pied. Plus de barre en haut depuis le
     29.11.2026 : le nom du toy et le bouton qui ouvre la liste des toys sont
     dans la carte qui coiffe la colonne de droite — voir `SwitchCard`.

     Elle existe parce que Sonoglyph l'avait recopiée à la main depuis
     GlyphCast : deux copies déjà divergentes d'une mise en page qui n'a rien de
     spécifique à un toy. Ce qui change d'une préview à l'autre, c'est ce qu'on
     met dans les deux colonnes — et c'est exactement ce que prennent `preview`
     et `rack`.

     Invariant de la mise en page : **la page ne défile pas**. Elle occupe la
     fenêtre, la préview, la carte du toy et le pied restent en place, et seul
     le rack défile. En colonne unique la règle s'inverse : la page redevient
     défilante et c'est la préview, réduite à la bande qui porte le disque, qui
     s'épingle en haut.

     Un essai l'a remplacée le 29.11.2026 — préview pleine largeur rognée par
     le bas, cartes en rangée horizontale dessous — et a été abandonné le jour
     même : le rendu n'allait pas.

     Il n'y a plus de sommaire (changement structurel, 2026-11-28) : la liste
     des toys (`ToyMenu`) se déroule à la place des cartes. */
  import type { Snippet } from "svelte";
  import LangToggle from "$lib/i18n/LangToggle.svelte";
  import { _, number } from "svelte-i18n";
  import { DEVICES, deviceById, type Device } from "../matrix/devices";
  import { readDevicePref } from "../matrix/devicePref";
  import type { PreviewMode } from "../matrix/Preview.svelte";
  import { syncBackdrop } from "./deviceBackdrop.svelte";
  import RenderCard from "./RenderCard.svelte";
  import SwitchCard from "./SwitchCard.svelte";
  import ThemeToggle from "./ThemeToggle.svelte";
  import ToyMenu from "./ToyMenu.svelte";

  type Props = {
    /** Nom du toy, titre de la carte qui coiffe la colonne de droite. */
    title: string;
    /** Ce que fait le toy, en une ligne, sous son nom. */
    sub: string;
    /** Mention de gauche au pied de page, entre crochets. Souvent la version. */
    stamp?: string;
    /**
     * Appareil affiché — pour la ligne de spécifications du pied.
     *
     * Elle est construite ici et non passée en texte par chaque app : la grille,
     * le masque et le compte de LEDs ne dépendent que de l'appareil, et les
     * quatre préviews en écrivaient quatre copies du même gabarit. Ce qui
     * variait d'une copie à l'autre, c'était la queue de phrase propre au toy —
     * la plage de dB, la découpe des rouleaux — qui décrivait le toy sans dire
     * un mot de la matrice, et que le rack disait déjà mieux.
     */
    device?: Device;
    /**
     * Appareils que le toy sait dessiner — un toy 25 × 25 seul, par exemple.
     * Les autres restent dans le sélecteur de la carte « Rendu », éteints.
     * Même restriction que celle passée à `PreviewPane`, dont c'est la copie :
     * les deux composants pilotent le même `device` et doivent s'accorder sur
     * ce qui est choisissable.
     */
    devices?: Device[];
    /**
     * Style de préview — téléphone ou disque seul. Réglé par la carte [00]
     * « Rendu », que `Shell` pose lui-même ; la page le lie pour le passer à
     * `PreviewPane`.
     */
    mode?: PreviewMode;
    /** Message éphémère, en accent, sous la ligne de pied. */
    notice?: string;
    /** Cadre en accent : un fichier survole la page. */
    dragging?: boolean;
    /**
     * Dépôt vers lequel pointe la signature du pied.
     *
     * Celui du **toy**, pas celui de la préview : quelqu'un qui clique depuis
     * `/glyphslot/` cherche GlyphSlot, pas le monorepo qui héberge sa page. Les
     * deux se confondent pour GlyphCast, qui n'existe que sur le web.
     */
    repo?: string;
    /**
     * La page d'arrivée (`/`) : aucun toy actif. Le menu des toys y est ouvert
     * à demeure à la place du rack, la carte du toy n'a pas de bouton, et la
     * carte « Rendu » n'est pas posée — il n'y a rien à rendre.
     */
    landing?: boolean;
    preview: Snippet;
    rack?: Snippet;
  };

  let {
    title,
    sub,
    stamp,
    device = $bindable(),
    devices = DEVICES,
    mode = $bindable("phone"),
    notice = "",
    dragging = false,
    repo = "https://github.com/aero-md",
    landing = false,
    preview,
    rack,
  }: Props = $props();

  /* Sans appareil (toy qui n'en montre pas), c'est le réglage global qui fait
     foi pour le fond. */
  syncBackdrop(() => device?.id ?? readDevicePref());

  /* Millésime lu à l'exécution, pas écrit en dur : un pied de page figé sur
     l'année de la dernière compilation vieillit tout seul. */
  const YEAR = new Date().getFullYear();

  /* Ce que la matrice est, pas ce que le toy en fait. Le rayon passe par le
     formateur de nombres : c'est la seule fraction affichée hors des curseurs,
     et elle ne s'écrit pas de la même façon d'une langue à l'autre. */
  const spec = $derived(
    device
      ? $_("common.spec", {
          values: {
            size: device.size,
            radius: $number(device.radius),
            leds: device.ledCount,
          },
        })
      : "",
  );

  /* --- le menu des toys ---
     Ouvert d'office **sur la page d'arrivée seulement**, et à demeure : c'est
     elle, `/`, qui dit « on arrive », pas le premier chargement d'onglet. Un
     lien direct vers `/sonoglyph/` montre donc Sonoglyph, menu fermé.

     Il y a eu une autre mécanique (28.11.2026) : la racine renvoyait sur le
     premier toy avec un fragment `#menu` qui ouvrait la liste par-dessus. Elle
     a sauté quand l'arrivée est devenue un état à part, sans toy actif. */
  let menuOpen = $state(false);
  const showMenu = $derived(landing || menuOpen);
  let trigger = $state<HTMLElement>();

  /* L'appareil des vignettes du menu : celui de la page quand elle laisse le
     choix — le sélecteur écrit alors le réglage global, les deux sont donc le
     même et le menu suit la bascule en direct — sinon le réglage global. Une
     page qui force Phone (3) ne doit pas imposer ses vignettes de (3) à un
     visiteur qui a retenu le (4a) Pro : c'est ce qu'il verra en choisissant. */
  const menuDevice = $derived(
    device && devices.length > 1 ? device : deviceById(readDevicePref()),
  );
</script>

<span class="reg tl"></span>
<span class="reg tr"></span>
<span class="reg bl"></span>
<span class="reg br"></span>

<div class="page" class:dragging>
  <main>
    <!-- En premier : en colonne unique c'est lui qu'épingle
         `main > :first-child`. -->
    {@render preview()}

    <!-- La colonne de droite : la carte du toy, fixe, puis la zone des cartes
         d'interaction — où la liste des toys vient se poser à leur place. -->
    <div class="side">
      <SwitchCard
        {title}
        {sub}
        open={showMenu}
        {landing}
        bind:trigger
        ontoggle={() => (menuOpen = !menuOpen)}
      />

      <div class="deck" class:covered={showMenu}>
        <!-- La carte [00] « Rendu » est posée ici et non par chaque page :
             elle est la même partout, et c'est la seule façon de le garantir.
             Les cartes de la page commencent donc à [01]. -->
        <div class="rack scroll">
          {#if device && !landing}
            <RenderCard bind:device {devices} bind:mode />
          {/if}
          {@render rack?.()}
        </div>
        <!-- Fondus du rack, voir `.edge` dans `app.css` : hors du rack, pour
             ne pas défiler avec lui. -->
        <span class="edge top"></span>
        <span class="edge bottom"></span>

        <!-- Sur grand écran la liste recouvre exactement cette zone — sous la
             carte du toy, qui reste visible et la referme. En colonne unique
             elle passe en plein écran. -->
        {#if showMenu}
          <ToyMenu
            device={menuDevice}
            {trigger}
            pinned={landing}
            onclose={() => (menuOpen = false)}
          />
        {/if}
      </div>
    </div>
  </main>

  <footer>
    <div class="f-row">
      <div class="f-tools">
        <ThemeToggle />
        <LangToggle up />
      </div>
      {#if spec}<span class="meta">{spec}</span>{/if}
      <a class="sig" href={repo} target="_blank" rel="noopener noreferrer">
        © {YEAR} aero-md
      </a>
    </div>
    {#if notice}<p class="notice accent">{notice}</p>{/if}
  </footer>
</div>

<style>
  .page {
    position: relative;
    z-index: 2;
    /* Suit la colonne de préview : 600 + 25,6 de gouttière + 467 de rack +
       76,8 de marges. Le rack est la grandeur qu'on protège — sous 430 px ses
       libellés de curseur se cassent en deux lignes — donc élargir la préview
       de 50 px (30.11.2026) élargit la page d'autant, et pas d'un pixel de
       plus. */
    max-width: 1170px;
    margin: 0 auto;
    /* 2 rem en haut : la marge que donnait la barre supprimée, pour que la
       page garde sa respiration et ses repères d'angle leur distance. */
    padding: 2rem 2.4rem 0;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    /* Transparente : c'est le fond d'écran qui porte la page, les cartes sont
       en verre par-dessus. */
  }

  .page.dragging {
    outline: 1px solid var(--accent);
    outline-offset: -12px;
  }

  /* Thème et langue, au pied depuis le 2026-09-22. */
  .f-tools {
    flex: none;
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  /* --- corps --- */
  /* La rangée est en 1fr et non en auto : elle doit occuper toute la place
     laissée par l'en-tête et le pied, pas se dimensionner sur son contenu.
     Le minmax(0, …) lui permet de descendre sous la taille du contenu, sinon
     le rack pousserait au lieu de défiler. */
  main {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    /* 600 px : la largeur où le (3) tombe juste en cellule de 6 px, avec le
       même cerne relatif qu'à 500 en cellule de 5 (30.11.2026, voir
       frameWidth dans devices.ts). Valait 550, plafond posé pour que le
       téléphone tienne sur un écran 1080 — il y est maintenant rogné par le
       bas, avec fondu. Les appareils portent une largeur qui tient dessous et
       se centrent dans la colonne. */
    grid-template-columns: minmax(0, 600px) minmax(300px, 1fr);
    grid-template-rows: minmax(0, 1fr);
    gap: 1.6rem;
  }

  /* La colonne de droite : la carte du toy, qui ne défile pas, puis la zone
     des cartes, qui prend le reste. `min-height: 0` aux deux étages, sinon le
     rack pousserait la colonne au lieu de défiler. */
  .side {
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  /* Bloc conteneur des fondus du rack et de la liste des toys : les deux s'y
     posent en absolu, exactement sur la zone des cartes. */
  .deck {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  /* Liste ouverte : les cartes cèdent la place, elles ne restent pas sous le
     verre. Elles dépassaient sinon aux angles arrondis de la liste — le filet
     rouge d'une carte `cta` coupée par le bas en particulier. `visibility` et
     non `display` : le rack garde sa hauteur et sa position de défilement, on
     le retrouve tel quel en refermant. */
  .deck.covered > .rack,
  .deck.covered > .edge {
    visibility: hidden;
  }

  /* Le seul élément qui défile. Aucun masque ni opacité ici : un masque sur un
     ancêtre fait de lui la racine du fond pour `backdrop-filter`, et les
     cartes de verre ne floutaient plus que du vide — le fond d'écran passait
     net à travers. Le fondu est fait par `.edge`, voir `app.css`. */
  .rack {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    /* L'arrondi sous-pixel du flex + gap accumulé fait parfois tomber le bas
       de `scrollHeight` un poil avant la bordure de la dernière carte, qui se
       retrouve alors coupée d'un pixel une fois défilé au maximum. */
    padding-bottom: 1px;
  }

  /* --- pied --- */
  footer {
    flex: none;
    margin-top: 1.6rem;
    border-top: 1px solid var(--line);
    padding: 1rem 0 1.2rem;
  }

  /* `space-between` en plus de la gouttière : la ligne de specs écarte déjà les
     deux mentions, mais elle est facultative — sans elle la signature se
     collerait à la version. */
  .f-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  /* Geist Mono et taille d'origine, non concernée par le passage du reste de
     la page en Geist : ce sont des chiffres et des unités techniques, la
     chasse fixe y sert à quelque chose. */
  .f-row .meta {
    flex: 1 1 320px;
    font-family: var(--mono);
    font-size: 11px;
    text-transform: none;
    letter-spacing: 0.04em;
    line-height: 1.6;
  }

  /* Même signature que redsunshome, même lien : c'est la même main. */
  .sig {
    flex: none;
    margin-left: auto;
    font-size: 10px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--faint);
    white-space: nowrap;
    transition: color 0.12s;
  }

  .sig:hover,
  .sig:focus-visible {
    color: var(--ink);
  }

  .notice {
    margin: 0.7rem 0 0;
    font-size: 10px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }

  /* En colonne unique il n'y a plus la place pour deux zones fixes : la page
     redevient défilante et c'est la préview, réduite à la bande qui porte le
     disque, qui s'épingle en haut de l'écran. Régler un curseur sans voir la
     matrice n'aurait aucun intérêt.

     Deux seuils, dont un qui regarde la **forme** de la fenêtre et pas seulement
     sa largeur :

     - 1010 px : plancher dur. En dessous, 600 de préview + 25,6 de gouttière +
       les 300 px minimum du rack + 76,8 de marges ne tiennent plus (1002,4) :
       la colonne de préview rétrécirait, et la cellule du (3) avec.
     - 1130 px **et fenêtre pas plus large que 5/4** : entre les deux, la grille
       rentre mais le rack passe sous ~430 px. On n'y bascule que si la fenêtre
       est carrée ou portrait. Un portable — 1024 ou 1280 de large pour 640 à
       800 de haut — reste en deux colonnes : il y était envoyé en colonne unique
       par l'ancien seuil de 1200 px alors que les deux colonnes tenaient très
       bien, et le mode épinglé n'y apportait rien.

     Voir FLOOR / COMFY / LANDSCAPE dans Preview, qui doublent ces seuils côté
     script, et le même bloc dans PreviewPane. */
  @media (max-width: 1010px), (max-width: 1130px) and (max-aspect-ratio: 5 / 4) {
    /* Pas de marge en haut : la bande de préview épinglée ouvre la page et
       porte son propre rembourrage. */
    .page {
      height: auto;
      overflow: visible;
      padding: 0 1.2rem 2.5rem;
    }

    main {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto;
    }

    /* La colonne de préview est fournie par l'appelant : `:global` est la seule
       façon de l'épingler d'ici. Elle est bornée à l'enfant direct de `main`,
       donc elle n'attrape rien d'autre. */
    main > :global(:first-child) {
      position: sticky;
      top: 0;
      z-index: 3;
      /* opaque et refermée par un filet : le rack passe dessous, la trame de
         fond ne doit pas transparaître à travers */
      background: var(--glass);
      -webkit-backdrop-filter: var(--glass-filter);
      backdrop-filter: var(--glass-filter);
      border-bottom: 1px solid var(--glass-edge);
      /* un peu d'air en haut : épinglée, la bande toucherait sinon le bord de
         l'écran */
      padding: 0.6rem 0 0.8rem;
    }

    .rack {
      overflow: visible;
    }

    .edge {
      display: none;
    }

    /* Le rack et la carte du toy suivent le flux de la page sous la bande.
       La liste des toys, elle, passe en plein écran (voir `ToyMenu`). */
    .deck {
      display: block;
    }
  }
</style>
