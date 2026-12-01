import { redirect } from "@sveltejs/kit";

/**
 * `/gforce/` n'a plus de page : le G-Meter a rejoint Float le 19.11.2026, ses
 * deux faces en sont les modes `vif` et `pics`. La route reste pour ne pas
 * casser les liens déjà partagés, et renvoie sur `/float/`.
 *
 * Un `load` **serveur** et non universel, et c'est ce qui rend la redirection
 * statique : `ssr` est faux (voir `+layout.ts`), mais le pré-rendu exécute
 * quand même les `load` serveur, et une redirection levée là est écrite par
 * Kit en `build/gforce/index.html` — un `<meta http-equiv="refresh">` doublé
 * d'un `location.href`, sans rien à charger avant. Un `load` universel, lui,
 * ne tournerait qu'une fois l'appli démarrée dans le navigateur : la coquille
 * vide, puis le bundle, puis seulement le saut.
 *
 * Pas de carte de partage ni de balises `og:*` ici (voir `inject-meta.ts`) :
 * il n'y a plus d'entrée `gforce` au catalogue, donc plus rien à déplier.
 */
export function load(): never {
  redirect(308, "/float/");
}
