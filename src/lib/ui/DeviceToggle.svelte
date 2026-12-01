<script lang="ts">
  /* Le sélecteur d'appareil — dans la carte [00] « Rendu » de chaque toy
     depuis le 28.11.2026, après avoir vécu dans l'en-tête (changement
     structurel, 2026-09-20).

     Il montre **toujours les deux appareils**, y compris sur un toy qui n'en
     sait dessiner qu'un : l'autre y est éteint, avec la raison en infobulle.
     Dans l'en-tête il disparaissait faute de choix ; dans une carte commune à
     tous les toys, une rangée qui saute d'une page à l'autre ferait bouger
     tout ce qui est en dessous.

     L'option retenue s'inverse en rouge d'accent et non en plein encre comme
     `Seg` : c'est la seule commande qui change ce qui tourne sur l'appareil,
     le style d'à côté ne change que la façon de le regarder. */
  import { _ } from "svelte-i18n";
  import { DEVICES, type Device } from "../matrix/devices";
  import { setDevicePref } from "../matrix/devicePref";

  type Props = {
    device: Device;
    /** Les appareils que le toy sait dessiner — les autres sont éteints. */
    devices?: Device[];
  };

  let { device = $bindable(), devices = DEVICES }: Props = $props();

  /* Une page qui n'a qu'un appareil ne lit ni n'écrit le réglage global (voir
     `devicePref.ts`) : choisir n'est possible que si le choix existe, et c'est
     alors toujours lui qu'on retient. */
  function pick(d: Device): void {
    if (d.id === device.id) return;
    device = d;
    setDevicePref(d.id);
  }

  const supported = (d: Device) => devices.some((s) => s.id === d.id);
</script>

<div class="seg">
  <span class="name">{$_("common.pane.device")}</span>
  <div class="segmented accent" role="group" aria-label={$_("common.pane.device")}>
    {#each DEVICES as d (d.id)}
      <button
        type="button"
        class:on={device.id === d.id}
        aria-pressed={device.id === d.id}
        disabled={!supported(d)}
        title={supported(d) ? undefined : $_("home.phone3only")}
        onclick={() => pick(d)}
      >
        Phone {d.ref}
      </button>
    {/each}
  </div>
</div>

<style>
  /* Même intitulé que `Seg` — les deux rangées de la carte se lisent pareil. */
  .name {
    display: block;
    font-size: 10px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--faint);
    margin-bottom: 0.35rem;
  }

  /* Rail et surbrillance rouge dans `app.css` — voir `.segmented.accent`. */
</style>
