// Classifica delle carte più vendute della settimana su Cardmarket (pagina "Weekly Top Cards").
// Una sola pagina al giorno, letta durante la scansione notturna.
import path from 'node:path';
import { STORE, readJSON, writeJSON, withCard, cardmarketUrl, sleep } from './lib.mjs';

const URL_TOP = 'https://www.cardmarket.com/en/Magic/Data/Weekly-Top-Cards';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';
const slug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’,:!?.()]/g, '').replace(/&/g, 'and').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
const euro = (t) => { const m = t && t.match(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*(?:&nbsp;)?€/); return m ? parseFloat(m[1].replace(/\./g, '').replace(',', '.')) : null; };

export function parseTop(html) {
  // Ogni carta della classifica è un link a /Magic/Products/Singles/<Espansione>/<Carta>
  const out = [], seen = new Set();
  const re = /href="(\/[a-z]{2}\/Magic\/Products\/Singles\/([^/"?]+)\/([^/"?]+))[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html))) {
    const [, href, expSlug, cardSlug, inner] = m;
    const name = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (!name || seen.has(href)) continue;
    seen.add(href);
    const tail = html.slice(re.lastIndex, re.lastIndex + 1500);
    out.push({ href: 'https://www.cardmarket.com' + href, expSlug, cardSlug, name, price: euro(tail) });
  }
  return out;
}

async function main() {
  const res = await fetch(URL_TOP, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9', Accept: 'text/html' } });
  const html = await res.text();
  if (!res.ok || /cf-chl|challenge-platform|Just a moment/i.test(html.slice(0, 5000))) throw new Error(`pagina non disponibile (HTTP ${res.status})`);
  const list = parseTop(html).slice(0, 50);
  if (!list.length) throw new Error('classifica vuota: la pagina potrebbe essere cambiata');
  // Abbino ogni voce a una carta del catalogo (nome + espansione) per foto, prezzi e scheda
  const idx = readJSON(path.join(STORE, 'index.json'), { exp: {}, cards: [] });
  const expBySlug = {}; for (const [id, n] of Object.entries(idx.exp)) expBySlug[slug(n)] = +id;
  const byKey = new Map(); for (const c of idx.cards) { const k = `${c[2]}|${slug(c[1])}`; if (!byKey.has(k)) byKey.set(k, c); }
  const top = [];
  for (const [i, it] of list.entries()) {
    const e = expBySlug[slug(it.expSlug.replace(/-/g, ' '))] ?? expBySlug[it.expSlug.toLowerCase()];
    const base = it.cardSlug.replace(/-V\d+$/i, '').toLowerCase();
    const c = e != null ? byKey.get(`${e}|${base}`) : null;
    let row = { rank: i + 1, name: it.name, setName: idx.exp[e] || it.expSlug.replace(/-/g, ' '), price: it.price, url: it.href, id: c ? c[0] : null, low: c ? c[3] : null, trend: c ? c[4] : null };
    if (row.id && i < 20) row = await withCard(row);
    row.url = it.href; // link esatto della pagina Cardmarket
    top.push(row);
    await sleep(50);
  }
  writeJSON(path.join(STORE, 'site', 'data', 'topsellers.json'), { date: new Date().toISOString(), source: URL_TOP, top });
  console.log(`Più vendute della settimana: ${top.length} carte (${top.filter((t) => t.id).length} abbinate al catalogo).`);
}

if (process.argv[1] && process.argv[1].endsWith('top-sellers.mjs')) {
  main().catch((e) => {
    console.log('Classifica più vendute non aggiornata:', e.message);
    const f = path.join(STORE, 'site', 'data', 'topsellers.json');
    const old = readJSON(f, null);
    writeJSON(f, { ...(old || { top: [] }), error: e.message, errorAt: new Date().toISOString() });
  });
}
