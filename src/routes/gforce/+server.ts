/**
 * `/gforce/` n'a plus de page : le G-Meter a rejoint Float le 19.11.2026, ses
 * deux faces en sont les modes `vif` et `pics`. La route reste pour ne pas
 * casser les liens déjà partagés, et renvoie sur `/float/?mode=live` : un lien
 * vers le G-Meter ouvre toujours le G-Meter, sur sa bille — voir
 * `$lib/modeParam.ts`.
 *
 * Un endpoint qui **écrit** la page de redirection, et non un `redirect()` levé
 * dans un `load` serveur comme avant. Le pré-rendu suit la cible d'une
 * redirection pour la pré-rendre à son tour, et garde sa query : il cherchait
 * à écrire `float/?mode=live.html`, que Windows refuse — le build cassait. Un
 * 200 en HTML n'est pas suivi, et ses liens le seraient sans leur query.
 *
 * Le résultat est le même fichier statique que celui qu'écrivait Kit —
 * `build/gforce/index.html`, sans bundle à charger avant le saut —, à un
 * détail près : `location.replace` et non `location.href`, pour que le
 * retour arrière ne retombe pas sur cette page, qui renverrait aussitôt en
 * avant.
 *
 * Pas de carte de partage ni de balises `og:*` ici (voir `inject-meta.ts`) :
 * il n'y a plus d'entrée `gforce` au catalogue, donc plus rien à déplier.
 */

export const prerender = true;
/* Un endpoint n'hérite pas du `trailingSlash` de `+layout.ts` — il vaut
   `never` par défaut —, et sortait en `build/gforce.html` à plat : `/gforce/`
   n'y menait plus. */
export const trailingSlash = "always";

const TARGET = "/float/?mode=live";

export function GET(): Response {
  return new Response(
    `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${TARGET}">` +
      `<link rel="canonical" href="${TARGET}"><script>location.replace(${JSON.stringify(TARGET)})</script>`,
    { headers: { "content-type": "text/html" } },
  );
}
