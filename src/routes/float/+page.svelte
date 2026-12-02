<script lang="ts">
  import { DEFAULT_DEVICE, frameOf, resolveDevice, type Device, type Frame } from "$lib";
  import { offFrame, onFrame } from "$lib/matrix/frames";
  import { modeParam } from "$lib/modeParam";
  import { _ } from "svelte-i18n";
  import Card from "$lib/ui/Card.svelte";
  import PreviewPane from "$lib/matrix/PreviewPane.svelte";
  import type { PreviewMode } from "$lib/matrix/Preview.svelte";
  import Seg from "$lib/ui/Seg.svelte";
  import Shell from "$lib/ui/Shell.svelte";
  import TiltPad from "$lib/ui/TiltPad.svelte";
  import {
    PLUMB_MODES,
    PlumbEngine,
    PlumbScale,
    isGForceMode,
    nextPlumbMode,
    type PlumbMode,
    type PlumbReading,
  } from "./lib/engine";
  import { GForceEngine, type GForceReading } from "./lib/gforceEngine";
  import { PlumbRenderer } from "./lib/render";

  const VERSION = "01";

  /* Niveau et onde tournent sur n'importe quelle géométrie sans y changer une
     ligne. La boussole, elle, a deux rendus — voir `compact` dans
     `render.ts` — parce que treize colonnes ne portent ni rose de lettres ni
     aiguille fine : sur le (4a) Pro les répères deviennent des points (un
     losange pour le nord), et la lettre courante s'affiche au centre. Même
     chose pour les pics du G-Meter : le (3) les cale dans quatre coins, le
     (4a) Pro les fait défiler un par un — voir `compact` dans
     `gforceRender.ts`. */
  /* Le G-Meter a été un toy à part — sa page vivait sous `/gforce/`, qui
     redirige maintenant ici — jusqu'au 19.11.2026 : ses deux faces sont les
     modes `vif` et `pics` de Float, comme côté Haloglyph. Deux moteurs pour
     autant, parce qu'ils ne lisent pas la même chose : `engine` la pose du
     téléphone, `ride` la poussée de la voiture. */
  /* `resolveDevice()` et non `DEFAULT_DEVICE` : Float dessine les deux
     appareils, donc c'est le réglage global (thème, langue, appareil) qui
     pilote l'appareil d'ouverture — voir `devicePref.ts`. */
  let device = $state<Device>(resolveDevice());
  const engine = new PlumbEngine();
  /* Créé au montage et jamais remis à zéro ensuite : les pics survivent au
     passage d'un mode à l'autre, et ne s'effacent qu'à l'ouverture du toy —
     ici, de la page — ou au bouton de la carte [03], comme sur l'appareil. */
  const gforce = new GForceEngine();
  /* `DEFAULT_DEVICE` et non `device` : l'initial d'un `$state` ne se lit pas
     hors passe réactive, et `device` ne vaut de toute façon rien d'autre au
     montage — l'`$effect` ci-dessous reconstruit tout de suite après. */
  let renderer = new PlumbRenderer(DEFAULT_DEVICE);

  /* La portée n'a plus de réglage côté app (Haloglyph, 2026-09-16) : un fil à
     plomb sans réglage de portée reste un fil à plomb. `engine.range` garde
     donc sa valeur par défaut (`DEFAULT_RANGE`, 15°) pour toute la vie de la
     page — plus de carte "02" ni de sélecteur pour la changer. */
  /* `?mode=compass`, `?mode=live`… : les libellés anglais de `float.modes`.
     `/gforce/` redirige sur `?mode=live`, la première face du G-Meter. */
  const MODE = modeParam<PlumbMode>(
    { level: "niveau", compass: "boussole", live: "vif", peaks: "pics" },
    "niveau",
  );
  let mode = $state<PlumbMode>(MODE.read());

  /* Le pavé donne une pose et non une poussée : relâcher ne le ramène pas au
     centre, comme un téléphone qu'on continue de tenir penché. Le bord du
     pavé correspond à une inclinaison de 90° — plaquer le point sur le cerne
     bascule donc le moteur en régime vertical, exactement comme coucher le
     téléphone sur la tranche. */
  let padX = $state(0);
  let padY = $state(0);
  /* Avant tout contact, le pavé n'a rien à donner : comme le vrai capteur
     avant sa première mesure, l'instrument reste en état « pas de fix »
     plutôt que d'annoncer une pose neutre choisie par défaut. */
  let padTouched = $state(false);

  /* Poussée continue plutôt qu'un envoi par geste : un accéléromètre réel
     livre ses échantillons en continu, même téléphone immobile, ce qui est
     ce qui laisse le filtre adaptatif du moteur converger. Un pavé qui ne
     parlait qu'au mouvement du pointeur figeait le filtre à mi-course dès
     qu'on relâchait — voir la boucle d'animation plus bas, qui rappelle ces
     deux fonctions à chaque image tant que le pavé a été touché. */
  /* `mag` en degrés directement (0 à 90° linéaire) rendait le centre du pavé
     quasi impossible à viser : le rendu suit `PlumbScale`, une échelle
     logarithmique où le degré vaut une quinzaine de cellules près de zéro —
     un pixel de pavé y valait plusieurs dixièmes de degré, bien plus que la
     tolérance du niveau (voir `PlumbScale.tolerance`). En passant le pavé par
     la même courbe (`tiltAt`, son inverse), la position du doigt colle à ce
     que la bulle affiche : beaucoup de course près du centre, peu au bord —
     et le bord du pavé tombe toujours pile sur 90°, comme avant. */
  function feedLevel(nx: number, ny: number): void {
    const mag = Math.min(1, Math.hypot(nx, ny));
    const theta = Math.atan2(ny, nx);
    const angle = (PlumbScale.tiltAt(mag, 90, 1) * Math.PI) / 180;
    engine.onGravity(Math.sin(angle) * Math.cos(theta), Math.sin(angle) * Math.sin(theta), Math.cos(angle));
  }

  /* En boussole, seul l'angle du pavé compte — au centre, aucun cap n'est connu,
     comme un magnétomètre qui n'a encore rien reçu. */
  function feedHeading(nx: number, ny: number): void {
    const mag = Math.hypot(nx, ny);
    if (mag < 0.08) {
      engine.onHeading(null);
      return;
    }
    const deg = ((Math.atan2(nx, -ny) * 180) / Math.PI + 360) % 360;
    engine.onHeading(deg);
  }

  function onPad(): void {
    padTouched = true;
  }

  /** Le pavé du G-Meter simule une poussée : ce qu'on subirait dans un virage ou un freinage. */
  const MAX_G = 2;

  /* Un pavé à lui, distinct de celui du niveau : il simule une **poussée**
     (`springBack`), pas une pose — lâché, il revient au centre. */
  let pushX = $state(0);
  let pushY = $state(0);

  function onPush(nx: number, ny: number): void {
    gforce.setTarget(-ny * MAX_G, nx * MAX_G);
  }

  function clearPeaks(): void {
    gforce.clearPeaks();
  }

  /* En quittant le G-Meter, son pavé disparaît : s'il était tenu à ce
     moment-là (appui long d'un autre doigt), son `springBack` ne passerait
     jamais et la poussée resterait appliquée. On la relâche donc ici — les
     pics, eux, restent. */
  function setMode(next: PlumbMode): void {
    mode = next;
    MODE.write(next);
    if (!isGForceMode(next)) {
      gforce.release();
      pushX = 0;
      pushY = 0;
    }
  }

  function longPress(): void {
    setMode(nextPlumbMode(mode));
  }

  let previewMode = $state<PreviewMode>("phone");
  let buttonReachable = $state(true);

  let frame = $state<Frame>(frameOf(DEFAULT_DEVICE, new Float32Array(DEFAULT_DEVICE.cells)));
  let reading = $state<PlumbReading>(engine.snapshot());
  let ride = $state<GForceReading>(gforce.snapshot());

  $effect(() => {
    renderer = new PlumbRenderer(device);
    frame = frameOf(device, new Float32Array(device.cells));
  });

  $effect(() => {
    let raf = 0;
    let last = performance.now();
    let t = 0;

    const step = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      t += dt;
      if (padTouched) {
        if (mode === "niveau") feedLevel(padX, padY);
        else if (mode === "boussole") feedHeading(padX, padY);
      }
      /* Le G-Meter tourne dans tous les modes : hors des siens, plus rien ne
         pousse (voir `setMode`), la bille retombe au centre et les pics ne
         bougent plus. */
      gforce.step(dt);
      reading = engine.snapshot();
      ride = gforce.snapshot();
      const values = renderer.render(reading, ride, mode, engine.range, t);
      frame = frameOf(device, values.slice());
      raf = onFrame(step);
    };

    raf = onFrame(step);
    return () => offFrame(raf);
  });
</script>

<svelte:head>
  <title>FLOAT</title>
  <meta name="description" content={$_("float.description")} />
</svelte:head>

<Shell
  title="Float"
  sub={$_("float.sub")}
  stamp={VERSION}
  bind:device
  bind:mode={previewMode}
  repo="https://github.com/aero-md/haloglyph"
>
  {#snippet preview()}
    <PreviewPane
      {frame}
      bind:device
      mode={previewMode}
      onlongpress={longPress}
      bind:buttonReachable
    />
  {/snippet}

  {#snippet rack()}
    <!-- [00] « Rendu » est posée par `Shell`. -->
    <Card ref="01" title={$_("common.kind.app")} stat="Haloglyph">
      <p class="note">
        <b>FLOAT</b>
        {$_("common.toyCard.onlyPack", { values: { app: "Haloglyph" } })}
      </p>
      <Seg
        label={$_("float.instrument.seg")}
        value={mode}
        options={PLUMB_MODES.map((m) => ({ v: m, t: $_(`float.modes.${m}`) }))}
        onchange={setMode}
      />
    </Card>

    <Card ref="02" title={$_("float.instrument.title")} stat={$_(`float.modes.${mode}`)}>
      {#if mode === "niveau"}
        <TiltPad label={$_("float.instrument.tilt")} bind:x={padX} bind:y={padY} onchange={onPad} />
        <p class="note">{@html $_("float.instrument.note1")}</p>
      {:else if mode === "boussole"}
        <TiltPad label={$_("float.instrument.heading")} bind:x={padX} bind:y={padY} onchange={onPad} />
      {:else}
        <!-- Un seul bloc pour `vif` et `pics` : le pavé reste monté de l'un à
             l'autre, une poussée tenue survit donc au changement de cadran. -->
        <TiltPad
          label={$_("float.instrument.push")}
          bind:x={pushX}
          bind:y={pushY}
          springBack
          onchange={onPush}
        />
        <p class="note">{@html $_("float.instrument.note2")}</p>
      {/if}
    </Card>

    {#if isGForceMode(mode)}
      <Card
        ref="03"
        title={$_("float.peaks.title")}
        stat={$_("float.peaks.stat", { values: { front: ride.front.toFixed(1), rear: ride.rear.toFixed(1) } })}
      >
        <div class="btns">
          <button type="button" onclick={clearPeaks}>{$_("float.peaks.reset")}</button>
        </div>
        <p class="note">{@html $_("float.peaks.note1")}</p>
      </Card>
    {/if}
  {/snippet}
</Shell>
