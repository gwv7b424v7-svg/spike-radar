// Funzioni condivise dagli script di Spike Radar (Node 20+, nessuna dipendenza obbligatoria).
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const DATA = path.join(ROOT, 'data');
export const STORE = process.env.STORE_DIR || path.join(ROOT, '.store');

export const URLS = {
  priceGuide: 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_1.json',
  products: 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_1.json',
  setList: 'https://mtgjson.com/api/v5/SetList.json',
};

export function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJSON(file, obj, pretty = false) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, pretty ? 2 : 0));
}
export const config = () => readJSON(path.join(ROOT, 'config.json'), {});
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const round2 = (n) => (n == null || Number.isNaN(n) ? null : Math.round(n * 100) / 100);
export const today = () => new Date().toISOString().slice(0, 10);

// Scarica un JSON. Per i test offline: LOCAL_<NOME>=percorso/file.json
export async function getJSON(url, localEnv, headers = {}) {
  if (localEnv && process.env[localEnv]) return readJSON(process.env[localEnv]);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'SpikeRadar/1.0 (uso personale)', Accept: 'application/json', ...headers } });
      if (!res.ok) throw new Error(`HTTP ${res.status} per ${url}`);
      return await res.json();
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(3000 * attempt);
    }
  }
}

// Scryfall: dati della carta (immagine, set, link Cardmarket) a partire dall'id Cardmarket.
export async function scryfallByCardmarketId(id) {
  if (process.env.OFFLINE) return null;
  try {
    const res = await fetch(`https://api.scryfall.com/cards/cardmarket/${id}`, {
      headers: { 'User-Agent': 'SpikeRadar/1.0', Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const c = await res.json();
    const img = c.image_uris || c.card_faces?.[0]?.image_uris || {};
    return {
      image: img.small || img.normal || null, imageLarge: img.large || img.normal || null,
      setName: c.set_name, set: c.set?.toUpperCase(), number: c.collector_number, version: versionLabel(c) || null,
      cmUrl: c.purchase_uris?.cardmarket || null,
    };
  } catch { return null; } finally { await sleep(120); }
}

// Etichetta della versione esatta della stampa (Borderless, Showcase, Etched…)
export function versionLabel(c) {
  const v = [], fe = c.frame_effects || [];
  if (c.border_color === 'borderless') v.push('Borderless');
  if (fe.includes('showcase')) v.push('Showcase');
  if (fe.includes('extendedart')) v.push('Extended art');
  if (c.full_art) v.push('Full art');
  if (fe.includes('etched') || (c.finishes || []).join() === 'etched') v.push('Etched');
  if (c.frame === '1993' || c.frame === '1997') v.push('Retro frame');
  if (c.promo) v.push('Promo');
  if (c.textless) v.push('Textless');
  return v.join(' · ');
}
// Aggiunge foto e dettagli della stampa esatta a un oggetto con id Cardmarket
export async function withCard(o) {
  const sf = await scryfallByCardmarketId(o.id);
  if (!sf) return o;
  return { ...o, image: sf.image, imageLarge: sf.imageLarge, number: sf.number, version: sf.version, setName: sf.setName || o.setName, set: sf.set || o.set, url: sf.cmUrl || cardmarketUrl(o.id) };
}

export const cardmarketUrl = (id) => `https://www.cardmarket.com/en/Magic/Products?idProduct=${id}`;

// ---------- Notifiche ----------
export async function notify(items) {
  // items: [{title, body, url}]
  if (!items.length) return;
  const cfg = config();
  const subsFile = path.join(DATA, 'push.json');
  let subs = readJSON(subsFile, []);
  const sent = [];

  // 1) Web Push verso la web app (iPhone con app aggiunta alla schermata Home)
  if (subs.length && process.env.VAPID_PRIVATE_KEY && cfg.vapidPublicKey) {
    let webpush;
    try { webpush = (await import('web-push')).default; } catch { console.log('web-push non installato: salto le push'); }
    if (webpush) {
      webpush.setVapidDetails(cfg.vapidSubject || 'mailto:spike-radar@example.com', cfg.vapidPublicKey, process.env.VAPID_PRIVATE_KEY);
      // Se sono tante, una notifica riassuntiva invece di 30 notifiche
      const payloads = items.length > 4
        ? [{ title: `${items.length} nuovi avvisi di prezzo`, body: items.slice(0, 4).map((i) => i.title).join(' · ') + '…', url: './#home', image: items[0].image }]
        : items;
      const dead = new Set();
      for (const sub of subs) {
        for (const p of payloads) {
          try { await webpush.sendNotification(sub, JSON.stringify(p), { TTL: 60 * 60 * 12 }); }
          catch (e) { if (e.statusCode === 404 || e.statusCode === 410) dead.add(sub.endpoint); else console.log('push errore', e.statusCode, e.body); }
        }
      }
      if (dead.size) { subs = subs.filter((s) => !dead.has(s.endpoint)); writeJSON(subsFile, subs, true); }
      sent.push('webpush');
    }
  }

  // 2) Facoltativo: app ntfy (se è impostato il segreto NTFY_TOPIC)
  if (process.env.NTFY_TOPIC) {
    for (const it of items.slice(0, 10)) {
      try {
        const q = new URLSearchParams({ title: it.title, click: it.cardUrl || '', tags: 'chart_with_upwards_trend' });
        if (it.image) q.set('attach', it.image); // ntfy mostra la foto della carta anche su iPhone
        await fetch(`https://ntfy.sh/${encodeURIComponent(process.env.NTFY_TOPIC)}?${q}`, { method: 'POST', body: it.body });
      } catch {}
    }
    sent.push('ntfy');
  }
  console.log(`Notifiche inviate (${sent.join(', ') || 'nessun canale configurato'}): ${items.length}`);
}

// ---------- Storico avvisi ----------
export function addAlerts(newAlerts) {
  const file = path.join(DATA, 'alerts.json');
  const all = readJSON(file, []);
  const merged = [...newAlerts, ...all].slice(0, 400);
  writeJSON(file, merged, false);
  return merged;
}

export function recentAlert(alerts, key, hours) {
  const limit = Date.now() - hours * 3600e3;
  return alerts.find((a) => a.key === key && Date.parse(a.ts) > limit);
}

export const fmtEur = (n) => (n == null ? '–' : n.toFixed(2).replace('.', ',') + ' €');

// ---------- Soglie di avviso ----------
// key "alerts" = rialzi, "drops" = ribassi
// mode: "pct" (percentuale), "eur" (euro), "both" (entrambe) oppure "bands" (regola diversa per fascia di prezzo)
export function thresholds(key = 'alerts') {
  const a = config()[key] || {};
  const drop = key === 'drops';
  return {
    enabled: a.enabled ?? true,
    mode: a.mode || 'bands',
    pct: a.minPct ?? a.minRisePct ?? (drop ? 40 : 100),
    eur: a.minEur ?? a.minRiseEur ?? 5,
    floor: a.pctFloorEur ?? 1, // in modalità percentuale: variazione minima comunque richiesta in €
    bands: a.bands || (drop
      ? [{ min: 0.5, max: 60, type: 'eur', value: 5 }, { min: 60, max: null, type: 'pct', value: 30 }]
      : [{ min: 0.1, max: 60, type: 'eur', value: 5 }, { min: 60, max: null, type: 'pct', value: 50 }]),
  };
}
// dir = 1 controlla un rialzo, dir = -1 un ribasso. La fascia si sceglie dal prezzo di partenza.
export function passes(from, to, t = thresholds(), dir = 1) {
  if (from == null || to == null || from <= 0) return false;
  const change = (to - from) * dir, pct = (change / from) * 100;
  if (t.mode === 'bands') {
    const b = (t.bands || []).find((x) => from >= (x.min ?? 0) && (x.max == null || from < x.max));
    if (!b) return false;
    return b.type === 'pct' ? pct >= b.value : change >= b.value;
  }
  const okPct = pct >= t.pct && change >= t.floor;
  const okEur = change >= t.eur;
  return t.mode === 'eur' ? okEur : t.mode === 'both' ? okPct && okEur : okPct;
}

// ---------- Filtro anti-troll ----------
// Un prezzo che esplode (oltre N volte il riferimento, o oltre X € di differenza) è di solito un'inserzione "troll"
// rimasta l'unica in vendita. Se però le vendite lo confermano (media vendite del giorno salita almeno a metà del
// nuovo prezzo, o più venditori a quel prezzo), è un'impennata vera e viene tenuta.
export function trollRule() {
  const t = config().troll || {};
  return { enabled: t.enabled ?? true, ratio: t.maxRatio ?? 20, diff: t.maxDiffEur ?? 1000 };
}
export function isTroll(from, to, { confirmed = false } = {}, R = trollRule()) {
  if (!R.enabled || from == null || to == null || from <= 0 || confirmed) return false;
  const up = to > from ? to / from : from / to;
  return (R.ratio && up >= R.ratio) || (R.diff && Math.abs(to - from) > R.diff);
}
