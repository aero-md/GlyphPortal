<script lang="ts">
  /* La colonne de préview complète : la matrice et la place d'une note sous
     celle-ci.

     Ni les réglages du toy, ni l'appareil et le style de préview n'y vivent
     plus : les premiers sont dans les cartes de chaque page, les seconds dans
     la carte [00] « Rendu » que pose `Shell` — voir `RenderCard`. Cette
     colonne ne fait donc plus que dessiner la matrice qu'on lui donne.

     `mode` et `style` restent des props : `Preview` en a besoin pour savoir
     comment dessiner, ce composant se contente de les transmettre. `style`
     n'est plus réglable (Sharp seulement, 28.11.2026) mais le rendu « soft »
     reste disponible derrière.

     `device` reste `$bindable` ici malgré tout : la grille qu'il change est
     celle que cette colonne dessine, donc l'app doit le voir pour recalculer
     sa trame — que le choix vienne de `Shell` ou d'ailleurs ne change rien à
     ça. */
  import type { Snippet } from "svelte";
  import { DEVICES, type Device } from "./devices";
  import type { Frame } from "./frame";
  import type { LedStyle } from "./render";
  import Preview, { type PreviewMode } from "./Preview.svelte";

  type Props = {
    frame: Frame;
    device: Device;
    mode?: PreviewMode;
    style?: LedStyle;
    /**
     * Les appareils que `Preview` précharge — un toy 25 × 25 seul, par
     * exemple. Le sélecteur qui s'appuyait dessus a déménagé dans `Shell`,
     * qui prend la même liste ; celle-ci ne sert donc plus qu'au préchargement.
     */
    devices?: Device[];
    /** Note sous la matrice — consigne d'usage, état vide. */
    note?: Snippet;
    /** Reçoit l'appui long — la seule commande qu'un Glyph Toy reçoive. */
    onlongpress?: () => void;
    /**
     * Sortant : le Glyph Button de la photo est-il atteignable ? Faux quand le
     * cadre est rogné au-dessus de lui — voir `Preview`. Une app qui pose une
     * commande sur l'appui long s'y lie pour offrir un repli dans son rack.
     */
    buttonReachable?: boolean;
  };

  let {
    frame,
    device = $bindable(),
    mode = "phone" as PreviewMode,
    style = "sharp" as LedStyle,
    devices = DEVICES,
    note,
    onlongpress,
    buttonReachable = $bindable(true),
  }: Props = $props();

  /* Largeur de la colonne, pour que le mode « grand » occupe exactement la
     place du téléphone. Mesurée ici : aucune app n'a de raison de la porter. */
  let colW = $state(600);
</script>

<div class="pane" bind:clientWidth={colW}>
  <Preview
    {frame}
    {mode}
    {style}
    {onlongpress}
    {devices}
    bind:buttonReachable
    width={colW}
  />

  {@render note?.()}
</div>

<style>
  /* Calé en haut de la colonne. Un centrage vertical a été essayé le
     29.11.2026 et retiré le jour même : le téléphone reste aligné sur le
     haut de la page, comme la carte du toy en face. */
  .pane {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
    min-height: 0;
  }
</style>
