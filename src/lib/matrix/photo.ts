/**
 * Réduction de la photo du dos aux pixels physiques, en Lanczos-3.
 *
 * **Pourquoi pas le navigateur** (30.11.2026). Les dos font 704 px de large et
 * s'affichent à 600 ou 595,83 : une réduction de 0,85. Chrome la fait au
 * bilinéaire sans préfiltre — chaque pixel affiché ne lit que les 2 × 2 pixels
 * source les plus proches, et environ un sur six n'est jamais lu. Les fins
 * liserés du contour et les stries du métal brossé en ressortent crénelés,
 * irréguliers. Les assets, eux, sont propres : bord sous-pixel stable, coins
 * lissés. C'est le filtre qui crénelait.
 *
 * Ici chaque pixel affiché moyenne tous les pixels source qu'il couvre, noyau
 * élargi de 1/échelle, sur alpha **prémultiplié** — sans quoi les pixels
 * transparents autour du téléphone, de couleur quelconque, baveraient sur le
 * contour. Le résultat est posé dans un canvas aux pixels physiques, sur un
 * cadre déjà recalé sur la grille (voir `sousPixel` dans `Preview`) : il est
 * affiché en 1:1, sans second rééchantillonnage.
 *
 * Agrandir n'a pas ce défaut — interpoler n'oublie aucun pixel source — donc
 * seule la réduction passe par ici. C'est le cas d'un écran de bureau à dpr 1 ;
 * un téléphone à dpr 2 ou 3 agrandit la photo et garde l'`<img>`.
 */

const LOBES = 3;

/** Garde les dernières réductions : deux appareils, une ou deux tailles. */
const CACHE_MAX = 4;
const cache = new Map<string, ImageData>();
const decoded = new Map<string, Promise<HTMLImageElement>>();

/** Photo décodée, une fois par source. */
export function decodePhoto(src: string): Promise<HTMLImageElement> {
  let p = decoded.get(src);
  if (!p) {
    const img = new Image();
    img.src = src;
    p = img.decode().then(() => img);
    decoded.set(src, p);
  }
  return p;
}

const photoKey = (src: string, scale: number) => `${src}@${scale}`;

/**
 * La photo réduite d'un facteur `scale` (< 1). Le cadre résultant fait
 * `ceil(largeur × scale)` pixels : la dernière colonne et la dernière ligne
 * ne sont que partiellement couvertes, mais l'échelle reste **exacte** — c'est
 * elle qui porte le calage du hublot, pas la taille entière du canvas.
 */
export function resamplePhoto(img: HTMLImageElement, src: string, scale: number): ImageData {
  const key = photoKey(src, scale);
  const hit = cache.get(key);
  if (hit) return hit;

  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas 2d indisponible");
  ctx.drawImage(img, 0, 0);
  const out = lanczos(ctx.getImageData(0, 0, sw, sh).data, sw, sh, scale);

  cache.set(key, out);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return out;
}

/* -------------------------------------------------------------------------- */

const kernel = (x: number) => {
  if (x === 0) return 1;
  if (x <= -LOBES || x >= LOBES) return 0;
  const p = Math.PI * x;
  return (LOBES * Math.sin(p) * Math.sin(p / LOBES)) / (p * p);
};

/** Poids d'un axe, à plat : `start[i]`..`start[i + 1]` indexe les prises de la sortie i. */
function axis(sn: number, dn: number, scale: number) {
  const support = LOBES / scale;
  const start = new Int32Array(dn + 1);
  const idx: number[] = [];
  const wt: number[] = [];
  for (let i = 0; i < dn; i++) {
    start[i] = idx.length;
    const center = (i + 0.5) / scale - 0.5;
    const from = idx.length;
    let sum = 0;
    for (let j = Math.ceil(center - support); j <= Math.floor(center + support); j++) {
      const k = kernel((j - center) * scale);
      if (k === 0) continue;
      idx.push(Math.min(sn - 1, Math.max(0, j)));
      wt.push(k);
      sum += k;
    }
    for (let t = from; t < wt.length; t++) wt[t] /= sum;
  }
  start[dn] = idx.length;
  return { start, idx: Int32Array.from(idx), wt: Float32Array.from(wt) };
}

function lanczos(src: Uint8ClampedArray, sw: number, sh: number, scale: number): ImageData {
  const dw = Math.ceil(sw * scale - 1e-6);
  const dh = Math.ceil(sh * scale - 1e-6);

  // prémultiplié, alpha en 0-1
  const pre = new Float32Array(sw * sh * 4);
  for (let i = 0; i < pre.length; i += 4) {
    const a = src[i + 3] / 255;
    pre[i] = src[i] * a;
    pre[i + 1] = src[i + 1] * a;
    pre[i + 2] = src[i + 2] * a;
    pre[i + 3] = a;
  }

  // horizontal : sw → dw, sur toutes les lignes source
  const h = axis(sw, dw, scale);
  const mid = new Float32Array(dw * sh * 4);
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let t = h.start[x]; t < h.start[x + 1]; t++) {
        const o = (row + h.idx[t]) * 4;
        const w = h.wt[t];
        r += pre[o] * w;
        g += pre[o + 1] * w;
        b += pre[o + 2] * w;
        a += pre[o + 3] * w;
      }
      const o = (y * dw + x) * 4;
      mid[o] = r;
      mid[o + 1] = g;
      mid[o + 2] = b;
      mid[o + 3] = a;
    }
  }

  // vertical : sh → dh, puis retour en non prémultiplié
  const v = axis(sh, dh, scale);
  const out = new ImageData(dw, dh);
  const px = out.data;
  for (let y = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let t = v.start[y]; t < v.start[y + 1]; t++) {
        const o = (v.idx[t] * dw + x) * 4;
        const w = v.wt[t];
        r += mid[o] * w;
        g += mid[o + 1] * w;
        b += mid[o + 2] * w;
        a += mid[o + 3] * w;
      }
      // les lobes négatifs peuvent sortir de 0-1 : on borne l'alpha, la
      // couleur est bornée par le tableau lui-même
      const A = Math.min(1, Math.max(0, a));
      const o = (y * dw + x) * 4;
      if (A > 0) {
        px[o] = r / A;
        px[o + 1] = g / A;
        px[o + 2] = b / A;
      }
      px[o + 3] = A * 255;
    }
  }
  return out;
}
