/**
 * Le mode d'un toy, porté par l'URL : `/glyphslot/?mode=blackjack` ouvre
 * Glyphslot sur la table de blackjack.
 *
 * Un « mode », ici, c'est ce que l'appui long fait tourner sur le toy — les
 * trois jeux de Glyphslot, les trois affichages de Sonoglyph, les quatre
 * instruments de Float, les quatre solides de Just a dice. Les réglages qui ne
 * changent pas de toy à l'appui long (le style d'Alt Clock, le format de
 * GlyphLapse) n'en sont pas.
 *
 * Les noms d'URL sont **anglais** et non les identifiants internes, souvent
 * français (`aiguille`, `niveau`) : un lien partagé se lit dans n'importe
 * laquelle des cinq langues, et l'anglais y est déjà la langue de repli.
 * L'identifiant interne reste accepté à la lecture, la casse est ignorée.
 *
 * Le mode d'ouverture ne s'écrit pas : `/glyphslot/` et non
 * `/glyphslot/?mode=slot`. Un nom inconnu ouvre sur le mode d'ouverture,
 * comme s'il n'y avait rien.
 */

import { replaceState } from "$app/navigation";
import { page } from "$app/state";

const KEY = "mode";

export type ModeParam<T extends string> = {
  /** Le mode demandé par l'URL, ou celui d'ouverture. */
  read(): T;
  /**
   * Réécrit `?mode=` dans la barre d'adresse, sans navigation ni entrée
   * d'historique : l'URL copiée rouvre le toy là où on l'a laissé.
   *
   * À n'appeler que sur un geste — appui long, sélecteur —, jamais au
   * montage : en dev, Kit refuse un `replaceState` tant que son routeur
   * n'a pas fini de démarrer.
   */
  write(mode: T): void;
};

/**
 * @param slugs les modes du toy, par leur nom d'URL.
 * @param initial le mode d'ouverture, celui qui ne s'écrit pas.
 */
export function modeParam<T extends string>(
  slugs: Readonly<Record<string, T>>,
  initial: T,
): ModeParam<T> {
  const entries = Object.entries(slugs) as [string, T][];

  return {
    /* `location` et non `page.url` : `replaceState` ne met pas `page.url` à
       jour, et Kit range cette URL d'origine dans l'entrée d'historique. Un
       retour arrière sur la page y relirait le mode d'avant le dernier geste,
       quand la barre d'adresse, elle, dit le bon. */
    read() {
      const raw = new URLSearchParams(location.search).get(KEY)?.trim().toLowerCase();
      if (!raw) return initial;
      return entries.find(([s, m]) => s === raw || m === raw)?.[1] ?? initial;
    },

    write(mode) {
      const url = new URL(location.href);
      const slug = entries.find(([, m]) => m === mode)?.[0];
      if (mode === initial || !slug) url.searchParams.delete(KEY);
      else url.searchParams.set(KEY, slug);
      if (url.href !== location.href) replaceState(url, page.state);
    },
  };
}
