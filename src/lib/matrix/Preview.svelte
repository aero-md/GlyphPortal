<script module lang="ts">
  export type PreviewMode = "phone" | "large";
</script>

<script lang="ts">
  /* Deux échelles pour la même matrice.
     - « téléphone » : la matrice calée sur le hublot de la photo du dos. Le dos
       est rendu à la largeur que porte le profil — elle est choisie par appareil
       pour que sa cellule tombe sur un entier confortable, et n'a donc rien à
       voir d'un appareil à l'autre.
     - « grand » : le disque seul sur un panneau de verre, réduit s'il le faut
       pour tenir en entier.

     La géométrie n'est jamais passée en propriété : elle est lue dans
     `frame.device`. Une trame et son cadre ne peuvent donc pas se désaccorder
     pendant une bascule d'appareil. */
  import { onMount, untrack } from "svelte";
  import { _ } from "svelte-i18n";
  import { DEVICES, previewBand, type Device, type Disc } from "./devices";
  import type { Frame } from "./frame";
  import { decodePhoto, resamplePhoto } from "./photo";
  import { DISC_BG, paint, screenGrid, type PixelGrid, type LedStyle } from "./render";

  /* Colonne unique : la préview est épinglée en haut de l'écran et le rack
     défile dessous, pour qu'on voie l'effet d'un curseur pendant qu'on le
     manipule. On n'en garde donc qu'une bande, dont la hauteur se déduit du bas
     du disque (voir `previewBand`).
     - SHARE plafonne la bande en hauteur d'écran, sinon un appareil large sur
       un écran court ne laisserait rien au rack.
     - NARROW double le point de rupture du CSS. */
  const SHARE = 0.4;
  /* Point de rupture des deux colonnes — **deux seuils, pas un**, et le second
     regarde la forme de la fenêtre.

     - FLOOR : la largeur en dessous de laquelle la grille ne rentre plus, point.
       600 px de colonne de préview, 25,6 de gouttière, les 300 px minimum du
       rack et 76,8 de marges font 1002,4. En dessous, la colonne de préview
       rétrécit au lieu de passer en colonne unique — et la cellule du (3) avec.
       Arrondi à 1010 (960 tant que la colonne faisait 550).
     - COMFY / LANDSCAPE : entre FLOOR et COMFY la grille rentre mais le rack
       descend sous ~430 px et ses libellés de curseur se cassent en deux
       lignes. On n'y bascule en colonne unique que si la fenêtre est **carrée
       ou plus haute que large** (ratio ≤ 5/4) — fenêtre étroite sur un bureau,
       tablette en portrait. Un portable reste en deux colonnes : il est large
       de 1024 ou 1280 px pour 640 à 800 de haut, la colonne unique y épinglait
       une bande de préview et rendait la page défilante alors que les deux
       colonnes tenaient parfaitement.

     Le ratio est le bon critère parce que c'est la hauteur qui décide de
     l'intérêt de la colonne unique, pas la largeur : sur un écran large et
     court, épingler une bande de 40 % ne laisse rien au rack.

     Le CSS des deux fichiers double ces seuils — voir les media queries. */
  const FLOOR = 1010;
  const COMFY = 1130;
  const LANDSCAPE = 5 / 4;

  /** Durée d'appui à partir de laquelle le système déclenche « change ». */
  const LONG_PRESS_MS = 450;

  /* Rembourrage du fond du mode grand, autour du disque, en px CSS — voir
     `.plate`. Sur grand écran seulement : en colonne unique la bande
     épinglée porte déjà son verre, le disque s'y pose sans second fond. */
  const PAD = 28;

  type Props = {
    frame: Frame;
    mode?: PreviewMode;
    style?: LedStyle;
    /** Largeur disponible en px CSS, pour caler la grille du mode « grand ». */
    width?: number;
    /** Reçoit l'appui long — la seule commande qu'un Glyph Toy reçoive. */
    onlongpress?: () => void;
    /** Les appareils entre lesquels l'app laisse basculer — pour le préchargement. */
    devices?: Device[];
    /**
     * Sortant, en lecture seule pour l'appelant : le Glyph Button est-il visible
     * et cliquable ? Faux dès que le cadre est rogné au-dessus de lui. Une app
     * s'en sert pour reposer l'appui long dans son rack.
     */
    buttonReachable?: boolean;
  };

  let {
    frame,
    mode = "phone",
    style = "sharp",
    width = 600,
    onlongpress,
    devices = DEVICES,
    buttonReachable = $bindable(true),
  }: Props = $props();

  let cvs = $state<HTMLCanvasElement>();
  let phoneEl = $state<HTMLElement>();
  let dpr = $state(1);
  let vw = $state(1440);
  let vh = $state(900);
  /* Hauteur réellement obtenue par le cadre de rognage : elle sert de plafond au
     mode grand et de détecteur de rognage au mode téléphone. */
  let stageH = $state(0);
  /* Position du cadre à l'écran, pour recaler le canvas sur la grille de pixels
     (voir `snap`). Mesurée, jamais déduite : le centrage en flex peut poser le
     téléphone sur un demi-pixel. */
  let phoneX = $state(0);
  let phoneY = $state(0);

  onMount(() => {
    const sync = () => {
      dpr = window.devicePixelRatio || 1;
      vw = window.innerWidth;
      vh = window.innerHeight;
    };
    sync();
    window.addEventListener("resize", sync);

    /* Les dos des autres appareils sont préchargés une fois la page montée :
       sans ça, la première bascule laisse un trou le temps du téléchargement, et
       une bascule qui clignote n'a pas l'air instantanée. Après le montage et
       pas avant — le premier rendu ne doit rien attendre.

       Ceux que l'app propose, et pas le catalogue entier : une préview dont les
       toys ne tiennent que sur une matrice 25 × 25 allait chercher les 70 Ko du
       dos d'un (4a) Pro vers lequel elle ne bascule jamais. */
    for (const d of devices) new Image().src = d.photo.src;

    return () => window.removeEventListener("resize", sync);
  });

  const dev = $derived(frame.device);

  /** Un disque du dos : centré sur ses coordonnées, carré, en % du cadre. */
  const at = (c: Disc) =>
    `left:${c.left * 100}%;top:${c.top * 100}%;width:${c.pct * 100}%`;

  const size = $derived(Math.min(dev.frameWidth, width));
  const narrow = $derived(vw <= FLOOR || (vw <= COMFY && vw / vh <= LANDSCAPE));
  const cap = $derived(Math.floor(vh * SHARE));

  /* Hauteur de bande gardée en colonne unique. Nulle part ailleurs : le CSS ne
     s'en sert que sous le point de rupture.

     **Elle ne dépend pas du mode.** Basculer d'échelle change la façon de
     regarder la matrice, pas la place que la préview occupe dans la page :
     quand la bande suivait le mode, le rack qui passe dessous sautait de
     70 px à chaque aller-retour, et la page entière se réorganisait sous le
     doigt pour un réglage qui ne concerne que la préview.

     **Ni de l'appareil** (28.11.2026). Elle se dérivait du bas du disque sur
     la photo du dos de l'appareil **affiché** (`previewBand`) : le (4a) Pro,
     disque plus grand et plus bas, avait une bande d'un quart plus haute. Le
     mode grand, plafonné par la bande, montrait donc sur le (3) un disque
     d'un quart plus petit que sur le (4a) Pro — 162 contre 205 px sur un
     téléphone de 360. On prend maintenant la plus haute des deux : le mode
     grand a la même taille sur les deux appareils, et basculer d'appareil ne
     fait plus sauter le rack non plus. Le prix : en mode téléphone, le (3)
     montre un peu plus de son dos sous le hublot. Le fondu de rognage tombe
     toujours sous les LEDs. */
  const band = $derived(
    Math.min(
      Math.round(Math.max(...DEVICES.map((d) => Math.min(d.frameWidth, width) * previewBand(d)))),
      cap,
    ),
  );

  /* Le disque seul **doit tenir en entier**, quitte à réduire : le rogner ferait
     perdre des LEDs, et une matrice amputée ne dit plus ce qu'elle contient.
     C'est l'inverse du téléphone, dont on ne perd que le bas du dos.

     `stageH` est la hauteur que le cadre a réellement obtenue, déjà comprimée
     par la mise en page quand la place manque. S'en servir comme plafond
     converge en une passe : le disque redescend à cette hauteur, le cadre n'a
     alors plus besoin de comprimer, et les deux se stabilisent.

     En colonne unique le plafond est la **bande**, pas la part d'écran brute :
     c'est ce qui aligne le mode grand sur le mode téléphone.

     La perte de netteté que ça coûte est acceptée ici — les cellules du mode
     grand sont trois à six fois plus grosses que sur le téléphone, un pixel
     d'arrondi s'y voit beaucoup moins.

     Sur grand écran le disque est posé sur un fond carré (`.plate`), calé en
     haut de la colonne : `PAD` de chaque côté sont pris sur la place offerte.
     Le cadre (`.stage.big`), lui, transparent, grandit sur toute la colonne
     au lieu de coller au fond, donc `stageH` est la hauteur disponible et non
     celle du disque — le disque regrandit quand la fenêtre s'agrandit, au
     lieu de rester bloqué sur sa dernière taille. */
  const pad = $derived(narrow ? 0 : PAD);
  const discSize = $derived(
    Math.max(
      0,
      Math.min(width, narrow ? band : Infinity, stageH > 0 ? stageH : Infinity) - 2 * pad,
    ),
  );

  /* Les deux modes ne diffèrent que par le diamètre offert au disque : celui
     relevé sur la photo, ou toute la place de la colonne. La grille et le cerne
     s'en déduisent — la cellule suit le diamètre réellement affiché et jamais une
     valeur figée, sinon la trame devient irrégulière sur colonne étroite.

     Le mode grand demande en plus un disque qui **ne dépasse pas** le diamètre
     offert : là, contrairement au téléphone, il est réellement dessiné et vit
     dans une colonne de largeur finie. Le mode téléphone, lui, a besoin de
     l'arrondi vers le haut — c'est ce qui lui donne sa cellule. */
  const grid = $derived<PixelGrid>(
    mode === "phone"
      ? screenGrid(dev, size * dev.disc.pct, dpr)
      : screenGrid(dev, discSize, dpr, true),
  );

  /* Diamètre du disque **dessiné** en mode grand : toute la place offerte,
     ramenée au pixel physique — et non `grid.discCss`, le diamètre que la
     grille aurait avec son cerne nominal.

     La grille est un nombre entier de cellules (28 de large sur un (3), cerne
     compris, 16 sur un (4a) Pro) : arrondie à la cellule, elle perdait jusqu'à
     une cellule entière, soit un disque jusqu'à 14 % plus petit sur le (3)
     que sur le (4a) Pro pour la même place. Le disque noir prend maintenant
     la place exacte sur les deux appareils, le champ de LEDs y est centré, et
     c'est le cerne qui absorbe l'arrondi — il ne descend jamais sous sa
     consigne, `screenGrid` ne rend pas de grille plus grande que `discSize`. */
  const bigDisc = $derived(Math.max(grid.discCss, Math.floor(discSize * dpr) / dpr));

  /* Si la préview ne rentre pas en hauteur, le cadre la rogne **par le bas**
     plutôt que de la réduire ou de rendre la page défilante. Le disque est dans
     le haut de l'appareil : ce qu'on perd, c'est le Glyph Button et le bas du
     dos, décoratifs. D'où l'alignement en haut du cadre — un centrage rognerait
     des deux côtés et mangerait la matrice. */
  /* Le rognage ne concerne que le téléphone : le disque du mode grand est
     toujours réduit pour tenir entier, et son fond remplit la colonne. Deux
     pixels de mou : les deux hauteurs s'égalisent pile quand ça rentre, et
     l'arrondi à l'entier ferait apparaître le fondu sur un cheveu. */
  const clipped = $derived(mode === "phone" && stageH > 0 && size / dev.aspect - stageH > 2);

  /**
   * Le Glyph Button est-il **atteignable** ?
   *
   * Le rognage se fait par le bas et le bouton est en bas : dès que le cadre est
   * comprimé — colonne unique, où la préview est réduite à la bande du disque,
   * ou simplement fenêtre courte — il passe sous la coupe. Il n'est alors ni
   * visible ni cliquable.
   *
   * L'appui long étant la **seule** commande qu'un Glyph Toy reçoive, une app
   * doit pouvoir la reposer ailleurs quand ça arrive. D'où cette propriété,
   * remontée plutôt que devinée côté app : elle suit la mesure réelle du cadre,
   * et non un seuil de largeur ou de hauteur écrit en dur qui se déciderait sur
   * un appareil et se tromperait sur l'autre.
   *
   * `dev.button.pct` est une fraction de la **largeur** du cadre, `top` une
   * fraction de sa hauteur — d'où le passage par l'`aspect` pour les comparer.
   */
  const buttonBottom = $derived(
    dev.button ? size * (dev.button.top / dev.aspect + dev.button.pct / 2) : 0,
  );

  $effect(() => {
    /* Tant que le cadre n'a pas été mesuré on répond « oui » : afficher un repli
       pour le retirer à l'image suivante ferait sauter la mise en page. */
    const ok = mode === "phone" && !!dev.button && (stageH <= 0 || buttonBottom <= stageH);
    if (ok !== buttonReachable) buttonReachable = ok;
  });

  /* Position à l'écran de **l'ancre** — la boîte qui porte le cadre, et qui ne
     porte jamais la correction sous-pixel. Relue à chaque changement de taille
     ou de mode — et de hauteur du cadre, qui centre le disque du mode grand. */
  $effect(() => {
    void size;
    void mode;
    void vw;
    void vh;
    void grid;
    void bigDisc;
    void stageH;
    if (!phoneEl) return;
    const r = phoneEl.getBoundingClientRect();
    phoneX = r.left;
    phoneY = r.top;
  });

  /**
   * Décalage sous-pixel qui repose une coordonnée sur la grille de pixels
   * **physiques** de l'écran.
   *
   * La page est centrée en `margin: 0 auto` et le cadre l'est en flex dans sa
   * colonne : dès que la fenêtre a la mauvaise parité, le cadre se pose sur un
   * demi-pixel. Le canvas, lui, doit tomber sur des pixels entiers — un canvas
   * rééchantillonné devient flou d'un coup alors que son contenu est net.
   *
   * Le code corrigeait ça **côté canvas**, en arrondissant sa position écran et
   * en repassant en coordonnées locales. Net, mais au prix d'un décalage de
   * jusqu'à un demi-pixel entre le canvas et la photo, **variable avec la
   * largeur de la fenêtre** : en redimensionnant d'un pixel, le dos bougeait
   * sans le canvas, puis l'inverse, et les deux se recollaient tous les 3-4 px.
   * Régler le calage à l'œil dans ces conditions revient à viser une cible
   * mouvante — c'est comme ça que `disc` a fini 1,7 px trop à droite.
   *
   * On corrige donc **côté cadre** : l'ancre est mesurée, le cadre reçoit le
   * décalage qui le repose sur la grille, et le canvas se positionne alors en
   * coordonnées purement locales (`gridSnap`). Le canvas est net, il ne bouge
   * plus jamais par rapport à la photo, et le calage devient une constante du
   * profil au lieu d'une fonction de la fenêtre.
   *
   * **La correction porte sur un autre élément que celui qu'on mesure.** Une
   * transformation entre dans `getBoundingClientRect`, donc l'appliquer à
   * l'ancre ferait mesurer la position déjà corrigée, la correction retomberait
   * à zéro et la valeur oscillerait d'une image à l'autre. D'où l'ancre nue et
   * le cadre transformé à l'intérieur.
   */
  const sousPixel = (v: number) => (Math.round(v * dpr) - v * dpr) / dpr;
  const subX = $derived(sousPixel(phoneX));
  const subY = $derived(sousPixel(phoneY));

  /**
   * Arrondit une coordonnée **locale** au pixel physique. Le cadre étant sur la
   * grille, une position locale sur la grille l'est aussi à l'écran.
   *
   * Le `dpr` compte : arrondir au pixel CSS jette la précision d'un écran dense.
   * Sur un appareil à dpr 3, un pixel CSS vaut trois pixels physiques, et la
   * matrice pouvait atterrir à un pixel et demi du centre du hublot — invisible
   * tant que le cerne faisait 7 px, franc une fois tombé à 3,7, et introuvable
   * en émulation où le dpr vaut 1 et où les deux grilles se confondent.
   */
  const gridSnap = (local: number) => Math.round(local * dpr) / dpr;

  const frameH = $derived(size / dev.aspect);
  /* En mode téléphone le canvas se cale sur le hublot de la photo ; en mode
     grand il se centre dans le disque dessiné. Dans les deux cas la position
     est **purement locale** : le cadre étant reposé sur la grille physique par
     `subX`/`subY`, une coordonnée locale sur la grille l'est aussi à l'écran.
     Ni `phoneX` ni la largeur de la fenêtre n'entrent plus dans le calcul — le
     canvas ne peut donc plus se décaler de la photo. */
  const matrixX = $derived(
    gridSnap(
      mode === "phone"
        ? dev.disc.left * size - grid.cssSize / 2
        : (bigDisc - grid.cssSize) / 2,
    ),
  );
  const matrixY = $derived(
    gridSnap(
      mode === "phone"
        ? dev.disc.top * frameH - grid.cssSize / 2
        : (bigDisc - grid.cssSize) / 2,
    ),
  );

  $effect(() => {
    if (!cvs) return;
    const g = grid;
    if (cvs.width !== g.size) cvs.width = cvs.height = g.size;
    const ctx = cvs.getContext("2d");
    // LEDs agrandies en mode grand seulement : le mode téléphone garde les
    // proportions relevées sur la photo
    if (ctx) paint(ctx, frame, g, { style, grand: mode === "large" });
  });

  /* --- la photo du dos, réduite par nos soins ---

     Réduite par le navigateur, elle sortait crénelée — voir `photo.ts`. Quand
     elle doit être réduite (largeur affichée en px physiques sous sa largeur
     native), elle est rééchantillonnée ici et posée dans un canvas en 1:1 ;
     l'`<img>` reste dessous, pour le texte de remplacement, le tout premier
     affichage et l'agrandissement, qu'elle fait très bien seule.

     `drawn` dit ce que porte le canvas, **élément compris** : le canvas est
     recréé à chaque retour du mode grand, et un canvas neuf est vide. Tant
     que ce qu'il porte ne correspond pas exactement à l'appareil, à la taille
     et à l'élément affichés, il est caché et l'`<img>` reprend la main —
     jamais le dos d'un autre appareil, ni un trou. */
  let photoCvs = $state<HTMLCanvasElement>();
  let drawn = $state<{
    cvs: HTMLCanvasElement;
    src: string;
    target: number;
    w: number;
    h: number;
  } | null>(null);
  /** Largeur du dos en pixels physiques. */
  const target = $derived(size * dpr);
  const photoOk = $derived(
    mode === "phone" &&
      !!drawn &&
      drawn.cvs === photoCvs &&
      drawn.src === dev.photo.src &&
      drawn.target === target,
  );

  $effect(() => {
    const src = dev.photo.src;
    const t = target;
    const k = dpr;
    const cvs = photoCvs;
    if (mode !== "phone" || !cvs) return;
    /* Même photo, même canvas, autre taille : c'est un redimensionnement de
       fenêtre, on attend qu'il se termine plutôt que de recalculer à chaque
       pixel. L'`<img>` assure l'intérim. */
    const wait = untrack(() => drawn?.cvs === cvs && drawn.src === src) ? 150 : 0;
    let off = false;
    const timer = setTimeout(async () => {
      const img = await decodePhoto(src);
      const scale = t / img.naturalWidth;
      if (off || scale >= 1) return;
      const data = resamplePhoto(img, src, scale);
      if (off) return;
      cvs.width = data.width;
      cvs.height = data.height;
      cvs.getContext("2d")?.putImageData(data, 0, 0);
      drawn = { cvs, src, target: t, w: data.width / k, h: data.height / k };
    }, wait);
    return () => {
      off = true;
      clearTimeout(timer);
    };
  });

  /* --- ce que fait le Glyph Button ---

     Une seule fonction : l'**appui long**, seule commande que le système
     transmette à un Glyph Toy. Il faut le maintenir 450 ms, comme sur
     l'appareil, et un relâchement trop tôt ne fait rien : c'est le
     comportement qu'on simule. Sans `onlongpress`, le bouton est éteint.

     Il portait aussi, sur les pages sans appui long, un maintien A/B —
     « montre-moi le rendu sans réglages », GlyphCast seulement — doublé d'une
     barre « Maintenir : avant / après » sous la préview. Retiré entièrement
     le 30.11.2026 : rôle du bouton, barre et trame de comparaison.

     `pressed` dit qu'un doigt est posé. Relâché avant le seuil, rien ne se
     passe — c'est ce que ferait le système. Il y avait là un rappel
     « Maintenir → » ; il est parti avec la légende, voir `glyphbtn`. */
  let pressed = $state(false);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function pressStart() {
    if (pressed || !onlongpress) return;
    pressed = true;
    timer = setTimeout(() => {
      navigator.vibrate?.(12);
      onlongpress?.();
    }, LONG_PRESS_MS);
  }

  function pressEnd() {
    if (!pressed) return;
    pressed = false;
    if (timer) clearTimeout(timer);
    timer = null;
  }

  const handlers = {
    onpointerdown: () => pressStart(),
    onpointerup: () => pressEnd(),
    onpointerleave: () => pressEnd(),
    onpointercancel: () => pressEnd(),
    onkeydown: (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && !e.repeat) pressStart();
    },
    onkeyup: () => pressEnd(),
    onclick: (e: MouseEvent) => e.preventDefault(),
    oncontextmenu: (e: Event) => e.preventDefault(),
  };

  /* **Le Glyph Button est un easter egg** depuis le 28.11.2026 : plus de
     légende (« Mode suivant », « Maintenir → »), plus d'anneau rouge. Il
     marche toujours sur le (3) — qui le cherche le trouve, et il s'éclaire
     d'un voile blanc tant qu'on appuie. Chaque toy expose déjà ce que fait
     l'appui long dans ses propres cartes.

     En colonne unique il est **éteint pour de bon** : sur un téléphone, le
     doigt qui fait défiler la page passerait dessus sans le vouloir, et il
     tombe de toute façon presque toujours sous la coupe de la bande. */
  const buttonOff = $derived(!onlongpress || narrow);
</script>

<figure class="device" class:big={mode === "large"}>
  <div
    class="stage"
    class:big={mode === "large"}
    class:clipped
    style="--band:{band}px"
    bind:clientHeight={stageH}
  >
    {#if mode === "phone"}
      <!-- Ancre nue : c'est elle qu'on mesure, elle ne porte jamais la
           correction sous-pixel. Le cadre transformé est à l'intérieur — voir
           `sousPixel`, mesurer l'élément transformé annulerait la correction. -->
      <div
        bind:this={phoneEl}
        class="anchor"
        style="width:{size}px;aspect-ratio:{dev.aspect}"
      >
      <div class="phone" style="transform:translate({subX}px,{subY}px)">
        <img
          src={dev.photo.src}
          alt={$_("common.photoAlt", { values: { device: dev.name } })}
          draggable="false"
          class:covered={photoOk}
        />
        <!-- La même photo réduite en Lanczos, aux pixels physiques — voir
             `photo.ts`. Décorative : le texte de remplacement est sur l'`<img>`. -->
        <canvas
          bind:this={photoCvs}
          class="photo"
          class:ready={photoOk}
          aria-hidden="true"
          style={photoOk && drawn ? `width:${drawn.w}px;height:${drawn.h}px` : ""}
        ></canvas>

        <!-- Le hublot de la photo est noirci : il n'y a rien à masquer, donc
             pas d'aplat. Le canvas est posé seul, centré sur le hublot, et
             c'est le fond de la photo — biseau du verre et reflets compris —
             qui fait le fond. -->
        <canvas
          bind:this={cvs}
          class="matrix"
          style="left:{matrixX}px;top:{matrixY}px;width:{grid.cssSize}px;height:{grid.cssSize}px"
        ></canvas>

        {#if dev.button}
          <button
            class="glyphbtn"
            class:is-held={pressed}
            disabled={buttonOff}
            style={at(dev.button)}
            aria-label={$_("common.button.pressLabel")}
            {...handlers}
          ></button>
        {/if}
      </div>
      </div>
    {:else}
      <!-- Le fond carré, au plus juste autour du disque : `PAD` de chaque
           côté, et rien de plus. -->
      <div class="plate" style="width:{bigDisc + 2 * pad}px;height:{bigDisc + 2 * pad}px">
        <!-- le disque, cerne compris : le canvas ne porte que les LEDs, et il
             y est posé en pixels entiers comme sur le dos. Même ancre qu'au
             mode téléphone, pour la même raison. -->
        <div
          bind:this={phoneEl}
          class="anchor big"
          style="width:{bigDisc}px;height:{bigDisc}px"
        >
          <div
            class="disc big"
            style="transform:translate({subX}px,{subY}px);background:{DISC_BG[style]}"
          >
            <canvas
              bind:this={cvs}
              class="matrix"
              style="left:{matrixX}px;top:{matrixY}px;width:{grid.cssSize}px;height:{grid.cssSize}px"
            ></canvas>
          </div>
        </div>
      </div>
    {/if}
  </div>

  <!-- Pas de légende de lectures. Le compte de LED, la luminosité moyenne et
       l'échelle en px/LED décrivaient la trame sans jamais servir à la régler :
       on les lisait une fois, puis on regardait le disque. Elles occupaient une
       ligne juste sous lui, pile là où l'œil fait l'aller-retour vers le rack.
       `frame.lit` et `frame.mean` restent dans le contrat — c'est le toy Android
       qui les définit, pas cette page. -->
</figure>

<style>
  .device {
    margin: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.9rem;
    /* ne grandit pas — il n'y aurait rien à mettre dans la place en trop — mais
       se comprime, et c'est ce qui déclenche le rognage */
    flex: 0 1 auto;
    min-height: 0;
  }

  /* Mode grand : la figure prend toute la hauteur de la colonne — c'est ce
     qui mesure la place offerte au fond carré (voir `.stage.big`). */
  .device.big {
    flex: 1 1 auto;
  }

  /* Cadre de rognage. Il colle à la hauteur de son contenu tant que celui-ci
     tient, et se comprime sinon. Seul enfant de .device depuis le retrait de
     la barre A/B (30.11.2026). */
  .stage {
    --fade: 56px;
    flex: 0 1 auto;
    min-height: 0;
    width: 100%;
    display: flex;
    /* en haut, pas au centre : le rognage doit se faire par le bas */
    align-items: flex-start;
    justify-content: center;
    overflow: hidden;
  }

  /* Cadre du mode grand : transparent, sur toute la hauteur de la colonne.
     Il ne sert qu'à mesurer la place (`stageH`) ; le fond est `.plate`, calé
     en haut. */
  .stage.big {
    flex: 1 1 auto;
  }

  /* **Le fond du mode grand** (28.11.2026). Le disque flottait seul sur le fond
     d'écran, cerné d'un filet clair ; il est maintenant posé sur un panneau de
     verre — celui des cartes — et le filet est parti : c'est le panneau qui le
     détoure.

     **Carré, et calé en haut** (29.11.2026). Il occupait d'abord toute la
     colonne, disque centré dedans : sur un écran haut c'était un grand
     rectangle avec un disque au milieu. Il colle maintenant au disque, `PAD`
     de chaque côté — dimensions posées en ligne par le script, qui retire
     aussi ce rembourrage de la place offerte. Nul en colonne unique, où le
     panneau perd sa surface : la bande épinglée a déjà la sienne, deux verres
     l'un dans l'autre feraient boîte. */
  .plate {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 1rem;
    background: var(--glass);
    -webkit-backdrop-filter: var(--glass-filter);
    backdrop-filter: var(--glass-filter);
    box-shadow:
      var(--glass-shadow),
      inset 0 1px 0 var(--glass-edge);
  }

  /* Fondu au bord du rognage, seulement quand il y a rognage — c'est le seul
     dégradé du téléphone. Quand le dos tient en entier, aucun. */
  .stage.clipped {
    -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - var(--fade)), transparent 100%);
    mask-image: linear-gradient(to bottom, #000 calc(100% - var(--fade)), transparent 100%);
  }

  /* Ancre : largeur et proportions posées en ligne, la taille de cellule s'en
     déduit. Elle occupe la place et sert de repère de mesure ; c'est son enfant
     qui reçoit le décalage sous-pixel. Une transformation ne change pas la mise
     en page, donc l'ancre reste là où le flex l'a posée. */
  .anchor {
    position: relative;
    flex: none;
  }

  .anchor.big {
    max-width: 100%;
  }

  .phone {
    position: absolute;
    inset: 0;
  }

  /* **Pas de fondu propre à la photo** (29.11.2026). Elle se terminait en
     dégradé sur ses 14 % du bas, pour masquer la coupe d'un dos recadré au
     milieu du corps. Les dos montrent maintenant le téléphone entier (voir
     `devices.ts`) : quand il tient dans la colonne il s'affiche tel quel, et
     le seul fondu qui reste est celui du rognage (`.stage.clipped`), quand
     la place manque. */
  .phone img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    /* hors du hit-test : sinon l'appui long sur le bouton, qui la recouvre,
       ouvre le menu contextuel « enregistrer l'image » de Chrome Android */
    pointer-events: none;
    -webkit-user-drag: none;
    user-select: none;
  }

  /* Recouverte par la version réduite en Lanczos : `opacity` et non
     `visibility`, pour qu'elle reste dans l'arbre d'accessibilité. */
  .phone img.covered {
    opacity: 0;
  }

  /* Dimensions posées en ligne : celles du canvas en px physiques, ramenées en
     px CSS. Calé en haut à gauche du cadre, lui-même recalé sur la grille
     physique, donc affiché en 1:1. */
  .photo {
    position: absolute;
    left: 0;
    top: 0;
    display: block;
    pointer-events: none;
    visibility: hidden;
  }

  .photo.ready {
    visibility: visible;
  }

  /* Mode téléphone : le canvas seul, calé sur le hublot. Aucun conteneur, donc
     aucun cercle qui pourrait rogner une LED — le masque de la matrice teste le
     centre des cellules, si bien que les LEDs des rangées extrêmes débordent du
     rayon nominal et se faisaient trancher par le découpage circulaire d'avant.

     Position posée en pixels entiers depuis le script (voir `snap`), et non en
     pourcentage avec un `translate(-50%)` : le centre tombait alors sur un
     demi-pixel une fois sur deux, et le canvas entier partait au flou. */
  .matrix {
    position: absolute;
    display: block;
  }

  /* Mode grand : là il n'y a pas de photo, le disque doit donc être dessiné.
     La couleur de fond vient du style de LED, posée en ligne. Le canvas y est
     centré plutôt qu'étiré — sa taille est un multiple entier de la cellule,
     donc rarement le diamètre exact du hublot, et l'étirer redonnerait la trame
     irrégulière que le calcul en pixels entiers évite. */
  .disc {
    position: relative;
    border-radius: 50%;
  }

  /* remplit son ancre : c'est elle qui porte les dimensions. Plus de filet
     autour — voir `.plate`. */
  .disc.big {
    position: absolute;
    inset: 0;
  }

  /* dimensions posées en ligne depuis la grille */
  .disc canvas {
    display: block;
    flex: none;
  }

  /* Bouton Glyph, calé sur le bouton de l'appareil — **invisible au repos**,
     c'est un easter egg (voir `buttonOff`). Pas d'anneau, pas de curseur
     main : rien ne le distingue de la photo tant qu'on n'appuie pas dessus.
     Enfoncé, un voile blanc léger — posé sur le corps noir de l'appareil, il
     n'a pas à suivre le thème. */
  .glyphbtn {
    position: absolute;
    aspect-ratio: 1;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    border: 0;
    padding: 0;
    background: transparent;
    cursor: default;
    /* tactile : le navigateur ne doit prendre l'appui ni pour un début de
       scroll ni pour un appui long système */
    touch-action: none;
    -webkit-touch-callout: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    transition: background 0.12s;
  }

  /* Éteint, il disparaît du hit-test : la photo dessous reprend la main, et
     un doigt qui fait défiler la page sur un téléphone n'accroche rien. */
  .glyphbtn:disabled {
    pointer-events: none;
  }

  .glyphbtn.is-held {
    background: rgba(255, 255, 255, 0.16);
  }

  /* Le focus clavier reste visible, lui : un bouton qu'on atteint à la
     tabulation sans le voir serait un piège, pas un easter egg. */
  .glyphbtn:focus-visible {
    outline: 1px solid rgba(255, 255, 255, 0.5);
    outline-offset: 2px;
  }

  /* Bande calculée dans le script — voir previewBand / SHARE. Le fondu y est
     plus court : sur une colonne de téléphone, 56 px mordraient sur le bas du
     disque.

     Condition identique à FLOOR / COMFY / LANDSCAPE côté script — les deux
     doivent basculer sur la même fenêtre, sinon la bande se plafonne sans que
     la mise en page ait changé. */
  @media (max-width: 1010px), (max-width: 1130px) and (max-aspect-ratio: 5 / 4) {
    /* `height` et non `max-height` : la bande doit faire cette hauteur, pas
       « au plus » cette hauteur. Le disque du mode grand est un multiple entier
       de sa cellule, donc presque toujours un peu plus court que la bande — sur
       un `max-height` le cadre se serait recollé à lui et la colonne aurait
       encore sauté d'une quinzaine de pixels à la bascule, ce qu'on cherche
       précisément à supprimer. Le mou tombe sous le disque, où il ne se voit
       pas : le fond est transparent et le cadre aligné en haut. */
    .stage {
      --fade: 28px;
      height: var(--band);
    }

    /* Le fond du mode grand s'efface : la bande épinglée porte déjà le sien
       (voir `Shell`). Le disque s'y pose seul, à la hauteur de la bande — la
       même sur les deux appareils, voir `band`. */
    .device.big,
    .stage.big {
      flex: 0 1 auto;
    }

    .stage.big {
      align-items: center;
    }

    .plate {
      border-radius: 0;
      background: none;
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
      box-shadow: none;
    }
  }
</style>


