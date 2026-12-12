// Scansione giornaliera di TUTTE le carte Magic su Cardmarket (file pubblico del price guide).
// - confronta il prezzo minimo in vendita (low) con quello del giorno prima
// - invia le notifiche delle impennate
// - genera i dati per la web app (ricerca, espansioni, storico 30 giorni)
import fs from 'node:fs';
import path from 'node:path';
import {
  DATA, STORE, URLS, readJSON, writeJSON, config, getJSON, round2, scryfallByCardmarketId,
  cardmarketUrl, notify, addAlerts, recentAlert, fmtEur, thresholds, passes, withCard, isTroll,
} from './lib.mjs';

const HIST_DAYS = 30;
const EXP_HIST_DAYS = 120;
const cfg = config().daily || {};
const T = thresholds('alerts');
const D = thresholds('drops');
const MIN_PREV = cfg.minPrevPrice ?? 0;
// Inserzioni troll (es. tendenza 3 € → in vendita a 15.000 €): ignorate, salvo conferma dalle vendite
const salesOk = (to, a1) => a1 != null && to != null && a1 >= to * 0.5;
const MAX_ALERTS = cfg.maxAlertsPerDay ?? 40;
const INCLUDE_FOIL = cfg.includeFoil ?? true;

const histFile = path.join(STORE, 'hist.json');
const H = readJSON(histFile, null) || { guide: null, dates: [], low: {}, trend: {}, lowF: {}, expHist: { dates: [], v: {} } };

console.log('Scarico il price guide di Magic…');
const guide = await getJSON(URLS.priceGuide, 'LOCAL_PRICE_GUIDE');
const createdAt = guide.createdAt || new Date().toISOString();
if (H.guide === createdAt && !process.env.FORCE) {
  console.log(`Il file (${createdAt}) è lo stesso dell'ultima scansione: niente di nuovo.`);
  process.exit(0);
}
console.log('Scarico catalogo prodotti ed elenco espansioni…');
const productsFile = await getJSON(URLS.products, 'LOCAL_PRODUCTS');
let setList = { data: [] };
try { setList = await getJSON(URLS.setList, 'LOCAL_SETLIST'); } catch (e) { console.log('Elenco espansioni non disponibile:', e.message); }

// Nomi delle espansioni (id Cardmarket -> nome/codice/data) da MTGJSON
const expInfo = {};
for (const s of setList.data || []) {
  if (s.mcmId) expInfo[s.mcmId] = { name: s.mcmName || s.name, code: s.code, release: s.releaseDate };
  if (s.mcmIdExtras) expInfo[s.mcmIdExtras] = { name: (s.mcmName || s.name) + ': Extras', code: s.code, release: s.releaseDate };
}

const products = new Map();
for (const p of productsFile.products || []) products.set(p.idProduct, p);

const date = createdAt.slice(0, 10);
let dayIdx = H.dates.length;
if (H.dates[H.dates.length - 1] === date) dayIdx = H.dates.length - 1; // stesso giorno: sovrascrive
else H.dates.push(date);
const prevIdx = dayIdx - 1;

const setVal = (obj, id, v) => {
  let arr = obj[id];
  if (!arr) arr = obj[id] = [];
  while (arr.length < dayIdx) arr.push(null);
  arr[dayIdx] = v;
};
const prevVal = (obj, id) => (prevIdx >= 0 && obj[id] ? obj[id][prevIdx] ?? null : null);

const n = (v) => (typeof v === 'number' && v > 0 ? round2(v) : null);
const rows = [];
const movers = [];
const candidates = [];
const dropCandidates = [];
const trendDrops = [];
const weekly = [];
const at = (obj, id, i) => (i >= 0 && obj[id] ? obj[id][i] ?? null : null);
// riferimento per la tendenza: 7 giorni fa (o il giorno più vecchio disponibile, almeno 3 giorni fa)
const refIdx = dayIdx >= 7 ? dayIdx - 7 : dayIdx >= 3 ? 0 : -1;

for (const g of guide.priceGuides || []) {
  const p = products.get(g.idProduct);
  if (!p) continue; // solo carte singole
  const id = g.idProduct;
  const r = {
    id, name: p.name, e: p.idExpansion,
    low: n(g.low), trend: n(g.trend), avg: n(g.avg), a1: n(g.avg1), a7: n(g.avg7), a30: n(g.avg30),
    lowF: n(g['low-foil']), trendF: n(g['trend-foil']), a1F: n(g['avg1-foil']), a7F: n(g['avg7-foil']),
  };
  r.prevLow = prevVal(H.low, id);
  r.prevLowF = prevVal(H.lowF, id);
  r.prevTrend = prevVal(H.trend, id);
  setVal(H.low, id, r.low); setVal(H.trend, id, r.trend); setVal(H.lowF, id, r.lowF);
  rows.push(r);

  for (const foil of INCLUDE_FOIL ? [false, true] : [false]) {
    const now = foil ? r.lowF : r.low;
    // riferimento = il più alto tra ieri e l'altro ieri: se ieri c'era una copia svenduta, il ritorno al prezzo normale non conta come impennata
    const y1 = foil ? r.prevLowF : r.prevLow, y2 = at(foil ? H.lowF : H.low, id, dayIdx - 2);
    const before = y1 == null ? null : y2 == null ? y1 : Math.max(y1, y2);
    if (now == null || before == null || before < 0.02) continue;
    const riseEur = round2(now - before);
    const risePct = Math.round(((now - before) / before) * 100);
    const m = { id, name: p.name, e: p.idExpansion, foil, from: before, to: now, riseEur, risePct, trend: foil ? r.trendF : r.trend };
    if (isTroll(before, now, { confirmed: salesOk(now, foil ? r.a1F : r.a1) })) continue;
    if (riseEur >= 1 && risePct >= 30) movers.push(m);
    if (passes(before, now, T) && before >= MIN_PREV) candidates.push(m);
  }

  // ---- Rialzi della settimana (tendenza, cioè vendite): vs 7 giorni fa, oppure vs media 30 giorni ----
  {
    const t7 = dayIdx >= 7 ? at(H.trend, id, dayIdx - 7) : null;
    const ref = t7 ?? r.a30, refKind = t7 != null ? '7g' : '30g';
    if (r.trend && ref && ref >= 0.5 && !isTroll(ref, r.trend)) {
      const ch = r.trend - ref, pc = Math.round((ch / ref) * 100);
      if (ch >= 1 && pc >= 10) weekly.push({ id, name: p.name, e: p.idExpansion, from: round2(ref), to: r.trend, riseEur: round2(ch), risePct: pc, refKind, low: r.low });
    }
  }
  // ---- Ribassi (protetti dalle inserzioni singole a prezzo stracciato) ----
  if (D.enabled) {
    // 1) la tendenza (basata sulle vendite) è scesa rispetto a 7 giorni fa
    const tRef = at(H.trend, id, refIdx);
    if (r.trend && tRef) {
      const d = { id, name: p.name, e: p.idExpansion, foil: false, from: tRef, to: r.trend, riseEur: round2(r.trend - tRef), risePct: Math.round(((r.trend - tRef) / tRef) * 100), trend: r.trend, kind: 'drop-trend' };
      if (isTroll(tRef, r.trend)) { /* assurdo: ignorato */ } else if (passes(tRef, r.trend, D, -1)) dropCandidates.push(d);
      if (d.risePct <= -20 && d.riseEur <= -1) trendDrops.push(d);
    }
    // 2) il prezzo minimo è sceso ed è rimasto basso per 2 giorni di fila
    for (const foil of INCLUDE_FOIL ? [false, true] : [false]) {
      const obj = foil ? H.lowF : H.low;
      const l2 = at(obj, id, dayIdx - 2), l1 = at(obj, id, dayIdx - 1), l0 = foil ? r.lowF : r.low;
      if (l2 && l1 != null && l0 != null && !isTroll(l2, l0) && passes(l2, l1, D, -1) && passes(l2, l0, D, -1)) {
        dropCandidates.push({ id, name: p.name, e: p.idExpansion, foil, from: l2, to: l0, riseEur: round2(l0 - l2), risePct: Math.round(((l0 - l2) / l2) * 100), trend: foil ? r.trendF : r.trend, kind: 'drop-low' });
      }
    }
  }
}
// Pulizia: storico limitato a HIST_DAYS giorni
if (H.dates.length > HIST_DAYS) {
  const cut = H.dates.length - HIST_DAYS;
  H.dates = H.dates.slice(cut);
  for (const obj of [H.low, H.trend, H.lowF]) for (const k in obj) {
    obj[k] = obj[k].slice(cut);
    if (obj[k].every((v) => v == null)) delete obj[k];
  }
}
for (const obj of [H.low, H.trend, H.lowF]) for (const k in obj) while (obj[k].length < H.dates.length) obj[k].push(null);
H.guide = createdAt;

// ---------- Avvisi ----------
const oldAlerts = readJSON(path.join(DATA, 'alerts.json'), []);
const firstDay = prevIdx < 0;
candidates.sort((a, b) => (T.mode === 'eur' ? b.riseEur - a.riseEur : b.risePct - a.risePct));
const newAlerts = [];
for (const c of candidates) {
  if (newAlerts.length >= MAX_ALERTS) break;
  const key = `${c.id}${c.foil ? 'f' : ''}`;
  const prev = recentAlert(oldAlerts, key, 72);
  if (prev && !passes(prev.to, c.to, T)) continue; // già segnalata e non è salita ancora abbastanza
  const sf = await scryfallByCardmarketId(c.id);
  const ex = expInfo[c.e] || {};
  newAlerts.push({
    key, id: c.id, foil: c.foil, name: c.name, setName: sf?.setName || ex.name || null, set: sf?.set || ex.code || null,
    image: sf?.image || null, imageLarge: sf?.imageLarge || null, number: sf?.number || null, version: sf?.version || null,
    url: sf?.cmUrl || cardmarketUrl(c.id), from: c.from, to: c.to, riseEur: c.riseEur, risePct: c.risePct,
    trend: c.trend, source: 'daily', ts: new Date().toISOString(),
  });
}
// Ribassi: una sola segnalazione per carta (vince il calo della tendenza, più affidabile)
dropCandidates.sort((a, b) => (a.kind === b.kind ? a.risePct - b.risePct : a.kind === 'drop-trend' ? -1 : 1));
const dropAlerts = [];
const seenDrop = new Set();
for (const c of dropCandidates) {
  if (dropAlerts.length >= MAX_ALERTS) break;
  const key = `${c.id}${c.foil ? 'f' : ''}d`;
  if (seenDrop.has(key)) continue;
  seenDrop.add(key);
  const prev = recentAlert(oldAlerts, key, 7 * 24);
  if (prev && !passes(prev.to, c.to, D, -1)) continue;
  const sf = await scryfallByCardmarketId(c.id);
  const ex = expInfo[c.e] || {};
  dropAlerts.push({
    key, dir: 'down', kind: c.kind, id: c.id, foil: c.foil, name: c.name, setName: sf?.setName || ex.name || null, set: sf?.set || ex.code || null,
    image: sf?.image || null, imageLarge: sf?.imageLarge || null, number: sf?.number || null, version: sf?.version || null, url: sf?.cmUrl || cardmarketUrl(c.id), from: c.from, to: c.to, riseEur: c.riseEur, risePct: c.risePct,
    trend: c.trend, source: 'daily', ts: new Date().toISOString(),
  });
}
const wlIds = new Set(readJSON(path.join(DATA, 'watchlist.json'), []).map((w) => `${w.id}${w.foil ? 'f' : ''}`));
for (const a of [...newAlerts, ...dropAlerts]) if (wlIds.has(`${a.id}${a.foil ? 'f' : ''}`)) a.inWatchlist = true;
const allNew = [...newAlerts, ...dropAlerts];
if (allNew.length) {
  addAlerts(allNew);
  await notify(allNew.map((a) => a.dir === 'down' ? {
    title: `📉 ${a.name}${a.foil ? ' (foil)' : ''}`,
    body: `${fmtEur(a.from)} → ${fmtEur(a.to)} (${a.risePct}%) · ${a.kind === 'drop-trend' ? 'tendenza in calo da 7 giorni' : 'minimo basso da 2 giorni'}`,
    url: `./#card/${a.id}`, cardUrl: a.url, image: a.imageLarge || a.image,
  } : {
    title: `📈 ${a.inWatchlist ? '👀 ' : ''}${a.name}${a.foil ? ' (foil)' : ''}`,
    body: `${fmtEur(a.from)} → ${fmtEur(a.to)} (+${fmtEur(a.riseEur)}, +${a.risePct}%) · ${[a.setName, a.number ? '#' + a.number : '', a.version].filter(Boolean).join(' · ')}`,
    url: `./#card/${a.id}`, cardUrl: a.url, image: a.imageLarge || a.image,
  }));
}
console.log(firstDay ? 'Primo giorno: lo storico parte da oggi, gli avvisi arrivano da domani.' : `Nuove impennate: ${newAlerts.length} · ribassi: ${dropAlerts.length}`);

// ---------- Dati per la web app ----------
const SITE = path.join(STORE, 'site', 'data');
fs.rmSync(SITE, { recursive: true, force: true });
fs.mkdirSync(path.join(SITE, 'exp'), { recursive: true });
fs.mkdirSync(path.join(SITE, 'p'), { recursive: true });

// Espansioni
const byExp = new Map();
for (const r of rows) { if (!byExp.has(r.e)) byExp.set(r.e, []); byExp.get(r.e).push(r); }
const EH = H.expHist;
let eIdx = EH.dates.length;
if (EH.dates[EH.dates.length - 1] === date) eIdx--; else EH.dates.push(date);
const expansions = [];
EH.l ||= {}; EH.a ||= {};
const setDay = (obj, e, v) => { const arr = obj[e] || (obj[e] = []); while (arr.length < eIdx) arr.push(null); arr[eIdx] = v; };
for (const [e, list] of byExp) {
  const ex = expInfo[e] || {};
  // Valore minimo = somma dei prezzi minimi in vendita (inserzioni troll escluse); valore medio = somma dei prezzi medi di vendita
  let sumLow = 0, sumAvg = 0, top = null;
  for (const r of list) {
    if (r.low && !isTroll(r.trend || r.avg, r.low)) sumLow += r.low;
    if (r.avg) sumAvg += r.avg;
    if (r.low && r.prevLow != null) {
      const rise = r.low - r.prevLow;
      if (!top || rise > top.riseEur) top = { id: r.id, name: r.name, riseEur: round2(rise) };
    }
  }
  setDay(EH.l, e, round2(sumLow)); setDay(EH.a, e, round2(sumAvg));
  const prevAvg = eIdx > 0 ? EH.a[e]?.[eIdx - 1] : null;
  expansions.push({
    id: e, name: ex.name || `Espansione #${e}`, code: ex.code || null, release: ex.release || null, cards: list.length,
    valueLow: round2(sumLow), valueAvg: round2(sumAvg), value: round2(sumAvg),
    ch1: prevAvg ? Math.round(((sumAvg - prevAvg) / prevAvg) * 1000) / 10 : null,
    top: top && top.riseEur > 0 ? top : null,
  });
  writeJSON(path.join(SITE, 'exp', `${e}.json`), {
    id: e, name: ex.name || `Espansione #${e}`, code: ex.code || null, date,
    // [id, nome, minimo, tendenza, media1g, media7g, media30g, minimoFoil, tendenzaFoil, variazione€ del minimo, variazione%, prezzo medio]
    cards: list.map((r) => [r.id, r.name, r.low, r.trend, r.a1, r.a7, r.a30, r.lowF, r.trendF,
      r.low != null && r.prevLow != null ? round2(r.low - r.prevLow) : null,
      r.low != null && r.prevLow ? Math.round(((r.low - r.prevLow) / r.prevLow) * 100) : null, r.avg]),
  });
}
if (EH.dates.length > EXP_HIST_DAYS) {
  const cut = EH.dates.length - EXP_HIST_DAYS;
  EH.dates = EH.dates.slice(cut);
  for (const o of [EH.v, EH.l, EH.a]) for (const k in o) o[k] = o[k].slice(cut);
}
for (const x of expansions) {
  x.histLow = EH.dates.map((_, i) => EH.l[x.id]?.[i] ?? null);
  x.histAvg = EH.dates.map((_, i) => EH.a[x.id]?.[i] ?? null);
  x.hist = x.histAvg;
}
expansions.sort((a, b) => (b.release || '').localeCompare(a.release || ''));
writeJSON(path.join(SITE, 'expansions.json'), { dates: EH.dates, list: expansions });

// Prezzi per singola carta (divisi in 256 file per caricare poco dal telefono)
const shards = Array.from({ length: 256 }, () => ({}));
for (const r of rows) {
  shards[r.id % 256][r.id] = {
    n: r.name, e: r.e,
    v: [r.low, r.trend, r.avg, r.a1, r.a7, r.a30, r.lowF, r.trendF, r.a1F, r.a7F],
    hl: H.low[r.id] || [], ht: H.trend[r.id] || [], hf: H.lowF[r.id] || [],
  };
}
shards.forEach((s, i) => writeJSON(path.join(SITE, 'p', `${i}.json`), s));

// Movimenti del giorno (anche sotto soglia) + "sospetti": minimo molto sopra la tendenza
const expName = (e) => (expInfo[e] || {}).name || null;
const topMovers = [...movers].sort((a, b) => b.riseEur - a.riseEur).slice(0, 80).map((m) => ({ ...m, setName: expName(m.e) }));
const gaps = rows
  .filter((r) => r.low && r.trend && r.low >= r.trend * 2 && !isTroll(r.trend, r.low, { confirmed: salesOk(r.low, r.a1) }) && passes(r.trend, r.low, T))
  .map((r) => ({ id: r.id, name: r.name, e: r.e, setName: expName(r.e), low: r.low, trend: r.trend, a1: r.a1, gapEur: round2(r.low - r.trend) }))
  .sort((a, b) => b.gapEur - a.gapEur).slice(0, 300);
const drops = trendDrops.sort((a, b) => a.risePct - b.risePct).slice(0, 60).map((m) => ({ ...m, setName: expName(m.e) }));
// foto e versione esatta per le carte mostrate in Home
const enrich = async (arr, n) => { for (let i = 0; i < Math.min(n, arr.length); i++) arr[i] = await withCard(arr[i]); };
const week = weekly.sort((a, b) => b.risePct - a.risePct).slice(0, 100).map((m) => ({ ...m, setName: expName(m.e) }));
await enrich(topMovers, 20); await enrich(gaps, 40); await enrich(drops, 15); await enrich(week, 25);
writeJSON(path.join(SITE, 'weekly.json'), { date, top: week });
writeJSON(path.join(SITE, 'movers.json'), { date, movers: topMovers, gaps, drops });
writeJSON(path.join(SITE, 'meta.json'), { date, createdAt, dates: H.dates, cards: rows.length, generatedAt: new Date().toISOString() });

writeJSON(histFile, H);
// indice compatto per altri script (classifica più vendute)
writeJSON(path.join(STORE, 'index.json'), { exp: Object.fromEntries(Object.entries(expInfo).map(([k, v]) => [k, v.name])), cards: rows.map((r) => [r.id, r.name, r.e, r.low, r.trend]) });

const status = readJSON(path.join(DATA, 'status.json'), {});
status.daily = { ts: new Date().toISOString(), guideDate: createdAt, cards: rows.length, alerts: newAlerts.length, drops: dropAlerts.length, firstDay };
writeJSON(path.join(DATA, 'status.json'), status, true);
console.log(`Fatto: ${rows.length} carte analizzate.`);
