<script lang="ts">
  /* La carte [00] « Rendu », **la même pour tous les toys** (28.11.2026) :
     l'appareil et le style de préview, c'est-à-dire tout ce qui règle la
     façon de regarder la matrice et rien de ce qui règle le toy. Posée par
     `Shell` en tête du rack — une page de toy n'a plus à la dessiner, ni à
     savoir qu'elle existe, et ses propres cartes commencent à [01].

     Elle remplace `RenderSeg`, qui logeait l'échelle et le rendu des LED dans
     la carte [00] de chaque toy, à côté de réglages qui n'avaient rien à voir.

     Le rendu des LED (Sharp / Soft) n'y est plus : seul Sharp est proposé.
     `LedStyle` et le rendu « soft » restent dans `render.ts`, et les libellés
     dans `common.pane.led`/`sharp`/`soft` des dictionnaires — le remettre,
     c'est une rangée `Seg` de plus ici et un `style` à faire remonter. */
  import { _ } from "svelte-i18n";
  import Card from "./Card.svelte";
  import DeviceToggle from "./DeviceToggle.svelte";
  import Seg from "./Seg.svelte";
  import { DEVICES, type Device } from "../matrix/devices";
  import type { PreviewMode } from "../matrix/Preview.svelte";

  type Props = {
    device: Device;
    devices?: Device[];
    mode: PreviewMode;
  };

  let { device = $bindable(), devices = DEVICES, mode = $bindable() }: Props = $props();
</script>

<Card ref="00" title={$_("common.pane.render")} stat={device.name}>
  <DeviceToggle bind:device {devices} />
  <Seg
    label={$_("common.pane.style")}
    bind:value={mode}
    options={[
      { v: "phone" as PreviewMode, t: $_("common.pane.phone") },
      { v: "large" as PreviewMode, t: $_("common.pane.large") },
    ]}
  />
</Card>
