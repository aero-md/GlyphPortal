<script lang="ts">
  /* La page d'arrivée (29.11.2026). Aucun toy n'y est actif : le téléphone
     de l'appareil retenu, matrice éteinte, et la liste des toys à la place
     des cartes — ouverte à demeure, sans rien derrière (voir `landing` dans
     `Shell`). Choisir une entrée mène à sa page.

     Elle remplace un renvoi vers le premier toy du catalogue, menu ouvert
     par-dessus : on arrivait alors sur un toy qu'on n'avait pas choisi, et
     qui tournait déjà sous la liste.

     Même coquille que les pages de toy, pour que passer de l'arrivée à un
     toy ne déplace rien : le téléphone reste où il est, la liste cède la
     place aux cartes. */
  import { emptyFrame, resolveDevice, type Device } from "$lib";
  import { _ } from "svelte-i18n";
  import PreviewPane from "$lib/matrix/PreviewPane.svelte";
  import Shell from "$lib/ui/Shell.svelte";

  /* L'appareil retenu par le visiteur, sans sélecteur pour le changer ici :
     la carte « Rendu » ne vient qu'avec un toy. */
  const device: Device = resolveDevice();
  const frame = emptyFrame(device);
</script>

<svelte:head>
  <title>GLYPH</title>
  <meta name="description" content={$_("home.description")} />
</svelte:head>

<Shell title="Glyph" sub={$_("home.pick")} {device} landing>
  {#snippet preview()}
    <!-- Pas d'appui long : le Glyph Button reste éteint, il n'y a aucun toy
         pour le recevoir. -->
    <PreviewPane {frame} {device} />
  {/snippet}
</Shell>
