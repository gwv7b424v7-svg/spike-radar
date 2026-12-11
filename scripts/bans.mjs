// Controllo giornaliero di ban e sban nei formati di Magic (dati di Scryfall).
// Confronta l'elenco di oggi con quello salvato e segnala le carte che entrano o escono.
import path from 'node:path';
import { DATA, readJSON, writeJSON, config, getJSON, sleep, cardmarketUrl, notify, addAlerts } from './lib.mjs';

const cfg = config().bans || {};
if (cfg.enabled === false) { console.log('Controllo ban disattivato.'); process.exit(0); }
const FORMATS = cfg.formats || ['standard', 'pioneer', 'modern', 'legacy', 'vintage', 'pauper', 'commander'];
export const FORMAT_NAMES = { standard: 'Standard', pioneer: 'Pioneer', modern: 'Modern', legacy: 'Legacy', vintage: 'Vintage', pauper: 'Pauper', commander: 'Commander' };

async function search(q) {
  if (process.env.LOCAL_BANS) return readJSON(process.env.LOCAL_BANS)[q] || [];
  const out = [];
  let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&unique=cards&order=name`;
  while (url) {
    let page;
    try { page = await getJSON(url); } catch (e) { if (/404/.test(e.message)) return []; throw e; } // 404 = nessuna carta
    for (const c of page.data || []) {
      const img = c.image_uris || c.card_faces?.[0]?.image_uris || {};
      out.push({ name: c.name, id: c.cardmarket_id || null, image: img.small || null, imageLarge: img.large || img.normal || null, setName: c.set_name, number: c.collector_number, cmUrl: c.purchase_uris?.cardmarket || null, eur: c.prices?.eur ? +c.prices.eur : null });
    }
    url = page.has_more ? page.next_page : null;
    await sleep(150);
  }
  return out;
}

const file = path.join(DATA, 'bans.json');
const old = readJSON(file, null);
const now = { date: new Date().toISOString(), lists: {} };
for (const f of FORMATS) {
  now.lists[`banned:${f}`] = await search(`banned:${f}`);
  if (f === 'vintage') now.lists['restricted:vintage'] = await search('restricted:vintage');
}

const alerts = [];
if (old) {
  for (const [list, cards] of Object.entries(now.lists)) {
    const before = old.lists?.[list];
    if (!before) continue; // formato appena aggiunto: nessun confronto
    const [type, fmt] = list.split(':');
    const was = new Set(before.map((c) => c.name));
    const is = new Set(cards.map((c) => c.name));
    const add = (c, action) => alerts.push({
      key: `ban:${list}:${c.name}`, dir: action === 'in' ? 'down' : 'up', kind: action === 'in' ? 'ban' : 'unban',
      banType: type, format: fmt, id: c.id, foil: false, name: c.name, setName: FORMAT_NAMES[fmt] || fmt,
      image: c.image, imageLarge: c.imageLarge || null, number: c.number || null, url: c.cmUrl || (c.id ? cardmarketUrl(c.id) : null), from: null, to: c.eur, riseEur: null, risePct: null,
      source: 'ban', ts: now.date,
    });
    for (const c of cards) if (!was.has(c.name)) add(c, 'in');
    for (const c of before) if (!is.has(c.name)) add(c, 'out');
  }
}
writeJSON(file, now, false);

if (alerts.length) {
  addAlerts(alerts);
  const verb = (a) => a.kind === 'ban' ? (a.banType === 'restricted' ? 'ristretta' : 'bannata') : (a.banType === 'restricted' ? 'non più ristretta' : 'sbannata');
  await notify(alerts.map((a) => ({
    title: `${a.kind === 'ban' ? '🚫' : '✅'} ${a.name} ${verb(a)} in ${FORMAT_NAMES[a.format] || a.format}`,
    body: `${a.kind === 'ban' ? 'Il prezzo potrebbe scendere' : 'Il prezzo potrebbe salire'}${a.to ? ` · ora ${a.to.toFixed(2).replace('.', ',')} €` : ''}`,
    url: a.id ? `./#card/${a.id}` : './#home', cardUrl: a.url, image: a.imageLarge || a.image,
  })));
}
console.log(old ? `Ban/sban nuovi: ${alerts.length}` : 'Primo controllo ban: elenco salvato, i confronti partono dal prossimo.');
