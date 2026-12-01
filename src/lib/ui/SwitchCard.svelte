<script lang="ts">
  /* La carte du toy affiché, en tête de la colonne de droite (29.11.2026).

     Elle reprend ce que portait la barre du haut, supprimée : le nom du toy —
     le seul titre éditorial de la page, d'où le serif et le `<h1>` — et la
     phrase qui dit ce qu'il fait. Elle porte surtout le bouton qui déroule la
     liste des toys à la place des cartes, juste en dessous.

     **Non numérotée**, contrairement aux cartes du rack : elle n'est pas un
     étage du réglage, elle dit de quoi on parle. **Plus en évidence** : verre
     plus dense que celui des cartes, titre en serif là où les cartes ont un
     intitulé mono de 11 px, et toute la carte cliquable — le bouton s'étire
     dessus (patron du lien étiré).

     L'état « liste ouverte » se lit à la forme : le bouton passe en plein
     encre et le chevron se retourne.

     Sur la page d'arrivée il n'y a ni toy choisi ni liste à refermer : la
     carte n'a pas de bouton, elle ne fait que titrer la page. */
  import { _ } from "svelte-i18n";

  type Props = {
    title: string;
    sub: string;
    /** La liste des toys est-elle déroulée ? */
    open?: boolean;
    /** Page d'arrivée : pas de bouton, la liste ne se referme pas. */
    landing?: boolean;
    /** Sortant : le bouton, que le menu ignore au clic extérieur et à qui il rend le focus. */
    trigger?: HTMLElement;
    ontoggle?: () => void;
  };

  let { title, sub, open = false, landing = false, trigger = $bindable(), ontoggle }: Props = $props();
</script>

<section class="switch-card" class:open class:static={landing}>
  <div class="id">
    <h1 class="name">{title}</h1>
    <p class="sub meta">{sub}</p>
  </div>

  {#if !landing}
    <button
      bind:this={trigger}
      type="button"
      class="toggle"
      class:on={open}
      aria-expanded={open}
      aria-controls="toy-menu"
      aria-label={$_("common.menu.switch", { values: { name: title } })}
      onclick={ontoggle}
    >
      <span>{$_("common.menu.button")}</span>
      <svg class="chev" viewBox="0 0 12 8" width="12" height="8" aria-hidden="true">
        <path d="M1 1.5l5 5 5-5" />
      </svg>
    </button>
  {/if}
</section>

<style>
  /* Même famille que les cartes — verre, rayon, ombre — mais un verre plus
     dense (`--glass-hover`, celui du survol des cartes) : c'est elle qui se
     détache de la colonne. `position: relative` pour le lien étiré. */
  .switch-card {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem 1rem 1rem 1.1rem;
    border-radius: 1rem;
    background: var(--glass-hover);
    -webkit-backdrop-filter: var(--glass-filter);
    backdrop-filter: var(--glass-filter);
    box-shadow:
      var(--glass-shadow),
      inset 0 1px 0 var(--glass-edge);
  }

  .id {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }

  /* Le seul mot de la page qui ne soit pas en Geist : c'est la serif qui fait
     le titre. Repris de l'ancienne barre du haut, un cran plus grand — il y
     était à côté d'une ligne, il est ici le premier élément de la colonne. */
  .name {
    margin: 0;
    font-family: var(--serif);
    font-size: 1.75rem;
    font-weight: 500;
    line-height: 1.05;
    color: var(--ink);
    transition: color 0.12s;
  }

  .sub {
    margin: 0;
    font-size: 11px;
    line-height: 1.5;
  }

  /* Même gabarit que le rail des sélecteurs, en un cran plus gros : c'est la
     commande la plus importante de la colonne. */
  .toggle {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    border: 0;
    border-radius: 0.7rem;
    padding: 0.65rem 0.95rem;
    background: var(--seg-track);
    color: var(--ink);
    font-size: 11px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background 0.12s,
      color 0.12s;
  }

  /* Le lien étiré : toute la carte reçoit le clic du bouton. Le pseudo-élément
     appartient au bouton, donc un clic n'importe où sur la carte a le bouton
     pour cible — ce que lit `ToyMenu` pour ne pas compter ce clic comme
     « dehors ». */
  .toggle::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
  }

  .switch-card:not(.static):hover .toggle:not(.on) {
    background: var(--seg-hover);
  }

  .switch-card:not(.static):hover .name {
    color: var(--accent);
  }

  /* Liste ouverte : le bouton s'inverse en plein encre. */
  .toggle.on {
    background: var(--ink);
    color: var(--bg);
  }

  .chev {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform 0.18s;
  }

  .toggle.on .chev {
    transform: rotate(180deg);
  }

  /* Sur un téléphone le nom perd un cran : il partage la largeur avec le
     bouton. */
  @media (max-width: 1010px), (max-width: 1130px) and (max-aspect-ratio: 5 / 4) {
    .switch-card {
      padding: 0.85rem 0.85rem 0.85rem 1rem;
    }

    .name {
      font-size: 1.5rem;
    }
  }
</style>
