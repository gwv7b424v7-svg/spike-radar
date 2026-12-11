// Controllo della watchlist più volte al giorno: legge le inserzioni reali sulla pagina della carta
// (solo le carte in watchlist, con pause lunghe tra una pagina e l'altra).
import path from 'node:path';
import { DATA, readJSON, writeJSON, config, sleep, round2, cardmarketUrl, notify, addAlerts, recentAlert, fmtEur, thresholds, passes, isTroll } from './lib.mjs';

const cfg = config().watchlist || {};
const MAX = cfg.maxCards ?? 30;
const T = thresholds('alerts');
const D = thresholds('drops');
const LANGS = cfg.languages ?? [1, 5]; // 1 inglese, 5 italiano
const MIN_COND = cfg.minCondition ?? 2; // 1 MT, 2 NM, 3 EX…
const DMIN = (cfg.delayMinSec ?? 6) * 1000;
const DMAX = (cfg.delayMaxSec ?? 14) * 1000;

const watchlist = readJSON(path.join(DATA, 'watchlist.json'), []).slice(0, MAX);
const stateFile = path.join(DATA, 'watch_state.json');
const state = readJSON(stateFile, {});
const alerts = readJSON(path.join(DATA, 'alerts.json'), []);

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

// Quantità disponibile mostrata nel riquadro informazioni della carta ("Available items")
export function parseAvailable(html) {
  const m = html.match(/>\s*(?:Available items|Articoli disponibili|Artículos disponibles|Verfügbare Artikel|Articles disponibles)\s*<\/dt>\s*<dd[^>]*>\s*(?:<[^>]+>\s*)*([\d.,]+)/i);
  return m ? parseInt(m[1].replace(/[.,]/g, ''), 10) : null;
}

export function parseOffers(html) {
  // Ogni inserzione è una riga "article-row": prendiamo il primo prezzo in € di ogni riga.
  const prices = [];
  const parts = html.split(/class="[^"]*\barticle-row\b/).slice(1);
  for (const part of parts) {
    const m = part.match(/(\d{1,3}(?:\.\d{3})*,\d{2})\s*(?:&nbsp;)?€/);
    if (m) prices.push(parseFloat(m[1].replace(/\./g, '').replace(',', '.')));
  }
  if (prices.length) {
    prices.sort((a, b) => a - b);
    // "robusto" = 3° prezzo più basso: una singola copia svenduta non conta
    return { low: prices[0], robust: prices[Math.min(2, prices.length - 1)], offers: prices.length, approx: false };
  }
  // Ripiego: riquadro informazioni ("From" / "Available from")
  const f = html.match(/>\s*(?:From|Available from)\s*<\/dt>\s*<dd[^>]*>\s*(?:<[^>]+>\s*)*(\d{1,3}(?:\.\d{3})*,\d{2})/i);
  if (f) { const v = parseFloat(f[1].replace(/\./g, '').replace(',', '.')); return { low: v, robust: null, offers: null, approx: true }; }
  return null;
}

function isBlocked(status, html) {
  return status === 403 || status === 429 || status === 503 || /cf-chl|challenge-platform|Just a moment|Attention Required/i.test(html.slice(0, 5000));
}

async function check(item) {
  const base = item.url || state[`${item.id}${item.foil ? 'f' : ''}`]?.url || cardmarketUrl(item.id);
  const u = new URL(base);
  u.searchParams.set('language', LANGS.join(','));
  u.searchParams.set('minCondition', String(MIN_COND));
  u.searchParams.set('isFoil', item.foil ? 'Y' : 'N');
  const res = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-GB,en;q=0.9,it;q=0.8', Accept: 'text/html' }, redirect: 'follow' });
  const html = await res.text();
  if (isBlocked(res.status, html)) return { blocked: true, status: res.status };
  if (!res.ok) return { error: `HTTP ${res.status}` };
  if (/\/Products\/Search/i.test(res.url)) return { error: 'Il link porta a una ricerca, non alla pagina della carta' };
  const parsed = parseOffers(html);
  if (parsed) parsed.available = parseAvailable(html);
  if (!parsed) return { error: 'Nessuna inserzione trovata con i filtri impostati' };
  return { ...parsed, finalUrl: res.url.split('?')[0] };
}

async function main() {
  // Cardmarket blocca le letture dai server di GitHub: i controlli dal vivo sono spenti finché liveChecks non è true
  if (!(cfg.liveChecks ?? false)) { console.log('Controlli dal vivo disattivati: la watchlist usa i dati giornalieri ufficiali.'); return; }
  if (!watchlist.length) { console.log('Watchlist vuota.'); return; }
  const now = new Date().toISOString();
  const newAlerts = [];
  let ok = 0, blocked = false;

  for (const [i, item] of watchlist.entries()) {
    const key = `${item.id}${item.foil ? 'f' : ''}`;
    const st = state[key] || (state[key] = { checks: [] });
    let r;
    try { r = await check(item); } catch (e) { r = { error: e.message }; }
    if (r.blocked) {
      st.status = 'bloccato'; st.lastError = `Cardmarket ha bloccato il controllo (HTTP ${r.status})`;
      blocked = true; console.log('Bloccato da Cardmarket: interrompo per questa volta.');
      break;
    }
    if (r.error) { st.status = 'errore'; st.lastError = r.error; console.log(item.name, r.error); }
    else {
      ok++;
      st.status = 'ok'; st.lastError = null; st.offers = r.offers; st.approx = r.approx; st.available = r.available ?? null;
      if (r.finalUrl) st.url = r.finalUrl;
      // Confronto con il prezzo più basso visto nelle ultime 24 ore
      const dayAgo = Date.now() - 24 * 3600e3;
      const recent = st.checks.filter((c) => Date.parse(c[0]) > dayAgo && c[1] != null);
      // riferimento per i rialzi: il 3° prezzo più basso (se c'è) così una copia svenduta poi venduta non sembra un'impennata
      const ref = recent.length ? Math.min(...recent.map((c) => c[3] ?? c[1])) : null;
      // Ribasso: il 3° prezzo più basso è sceso rispetto al massimo delle 24 ore precedenti, e lo conferma anche il controllo prima
      const withRobust = recent.filter((c) => c[3] != null);
      const prevC = withRobust[withRobust.length - 1];
      const older = withRobust.slice(0, -1).map((c) => c[3]);
      const refD = older.length ? Math.max(...older) : null;
      if (D.enabled && r.robust != null && prevC && refD != null && passes(refD, prevC[3], D, -1) && passes(refD, r.robust, D, -1)) {
        const dkey = key + 'd';
        const prevA = recentAlert(alerts, dkey, 24);
        if (!prevA || passes(prevA.to, r.robust, D, -1)) {
          newAlerts.push({
            key: dkey, dir: 'down', kind: 'drop-watch', id: item.id, foil: !!item.foil, name: item.name, setName: item.setName || null, set: item.set || null,
            image: item.image || null, imageLarge: item.imageLarge || null, number: item.number || null, version: item.version || null, url: item.url || st.url || cardmarketUrl(item.id), from: refD, to: r.robust,
            riseEur: round2(r.robust - refD), risePct: Math.round(((r.robust - refD) / refD) * 100), trend: null, source: 'watchlist', ts: now,
          });
        }
      }
      // Stock: la quantità disponibile è crollata rispetto al massimo delle ultime 24 ore
      const S = config().stock || {};
      if ((S.enabled ?? true) && r.available != null) {
        const prevStock = recent.map((c) => c[4]).filter((x) => x != null);
        const maxStock = prevStock.length ? Math.max(...prevStock) : null;
        const minStart = S.minStart ?? 10, minPct = S.minDropPct ?? 40;
        if (maxStock != null && maxStock >= minStart) {
          const dropPct = Math.round(((maxStock - r.available) / maxStock) * 100);
          const skey = key + 's';
          const prevS = recentAlert(alerts, skey, 24);
          if (dropPct >= minPct && (!prevS || r.available <= prevS.stockTo * (1 - minPct / 100))) {
            newAlerts.push({
              key: skey, dir: 'down', kind: 'stock', id: item.id, foil: !!item.foil, name: item.name, setName: item.setName || null, set: item.set || null,
              image: item.image || null, imageLarge: item.imageLarge || null, number: item.number || null, version: item.version || null,
              url: item.cmLink || st.url || cardmarketUrl(item.id), stockFrom: maxStock, stockTo: r.available, stockPct: -dropPct,
              from: null, to: r.low, riseEur: null, risePct: null, source: 'watchlist', ts: now,
            });
          }
        }
      }
      st.checks.push([now, r.low, r.offers, r.robust ?? null, r.available ?? null]);
      st.checks = st.checks.slice(-90); // circa 15 giorni a 6 controlli al giorno
      st.last = r.low; st.lastTs = now;
      // anti-troll: confermata solo se anche il 3° prezzo più basso è salito (più venditori a quel prezzo)
      const confirmed = r.offers >= 3 && r.robust != null && r.robust >= r.low * 0.8;
      if (ref != null && !isTroll(ref, r.low, { confirmed }) && passes(ref, r.low, T)) {
        const prev = recentAlert(alerts, key, 24);
        if (!prev || passes(prev.to, r.low, T)) {
          newAlerts.push({
            key, id: item.id, foil: !!item.foil, name: item.name, setName: item.setName || null, set: item.set || null,
            image: item.image || null, imageLarge: item.imageLarge || null, number: item.number || null, version: item.version || null, url: item.url || st.url || cardmarketUrl(item.id), from: ref, to: r.low,
            riseEur: round2(r.low - ref), risePct: Math.round(((r.low - ref) / ref) * 100), trend: null,
            source: 'watchlist', ts: now,
          });
        }
      }
    }
    if (i < watchlist.length - 1) await sleep(DMIN + Math.random() * (DMAX - DMIN));
  }

  writeJSON(stateFile, state);
  if (newAlerts.length) {
    addAlerts(newAlerts);
    await notify(newAlerts.map((a) => a.kind === 'stock' ? {
      title: `📦 Watchlist: ${a.name}${a.foil ? ' (foil)' : ''} in esaurimento`,
      body: `Copie disponibili: ${a.stockFrom} → ${a.stockTo} (${a.stockPct}%) nelle ultime 24 ore · minimo ${fmtEur(a.to)}`,
      url: `./#card/${a.id}`, cardUrl: a.url, image: a.imageLarge || a.image,
    } : a.dir === 'down' ? {
      title: `📉 Watchlist: ${a.name}${a.foil ? ' (foil)' : ''}`,
      body: `${fmtEur(a.from)} → ${fmtEur(a.to)} (${a.risePct}%) · calo confermato da 2 controlli`,
      url: `./#card/${a.id}`, cardUrl: a.url, image: a.imageLarge || a.image,
    } : ({
      title: `👀 Watchlist: ${a.name}${a.foil ? ' (foil)' : ''}`,
      body: `${fmtEur(a.from)} → ${fmtEur(a.to)} (+${fmtEur(a.riseEur)}, +${a.risePct}%) nelle ultime 24 ore`,
      url: `./#card/${a.id}`, cardUrl: a.url, image: a.imageLarge || a.image,
    })));
  }
  const status = readJSON(path.join(DATA, 'status.json'), {});
  status.watchlist = { ts: now, checked: ok, total: watchlist.length, blocked, alerts: newAlerts.length };
  writeJSON(path.join(DATA, 'status.json'), status, true);
  console.log(`Watchlist: ${ok}/${watchlist.length} controllate, ${newAlerts.length} avvisi.`);
}

if (process.argv[1] && process.argv[1].endsWith('watchlist-scan.mjs')) await main();
