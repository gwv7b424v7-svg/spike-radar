// Spike Radar — web app (nessuna libreria esterna)
const $ = (s, el = document) => el.querySelector(s);
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = (n) => (n == null ? '–' : new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(n));
const pct = (n) => (n == null ? '' : `${n > 0 ? '+' : ''}${n}%`);
const signEur = (n) => (n == null ? '–' : `${n > 0 ? '+' : ''}${eur(n)}`);
const timeAgo = (iso) => {
  if (!iso) return 'mai';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'adesso'; if (m < 60) return `${m} min fa`;
  const h = Math.round(m / 60); if (h < 24) return `${h} h fa`;
  const d = Math.round(h / 24); return d === 1 ? 'ieri' : `${d} giorni fa`;
};
const fmtDate = (iso) => new Date(iso).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const toast = (msg, ms = 2600) => { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms); };
const LANGS = { 1: 'Inglese', 5: 'Italiano', 3: 'Tedesco', 2: 'Francese', 4: 'Spagnolo', 7: 'Giapponese' };
const CONDS = { 1: 'Mint', 2: 'Near Mint', 3: 'Excellent', 4: 'Good', 5: 'Light Played' };
const DEF_BANDS = { alerts: [{ min: 0.1, max: 60, type: 'eur', value: 5 }, { min: 60, max: null, type: 'pct', value: 50 }], drops: [{ min: 0.5, max: 60, type: 'eur', value: 5 }, { min: 60, max: null, type: 'pct', value: 30 }] };
const thr = (cfg, key = 'alerts') => { const a = cfg?.[key] || {}; const drop = key === 'drops'; return { enabled: a.enabled ?? true, mode: a.mode || 'bands', pct: a.minPct ?? a.minRisePct ?? (drop ? 40 : 100), eur: a.minEur ?? a.minRiseEur ?? 5, floor: a.pctFloorEur ?? 1, bands: a.bands || DEF_BANDS[key] }; };
const bandOf = (from, bands) => (bands || []).find((x) => from >= (x.min ?? 0) && (x.max == null || from < x.max));
// dir = 1 rialzo, -1 ribasso
const passes = (from, to, t, dir = 1) => { if (!(from > 0) || to == null) return false; const r = (to - from) * dir, p = (r / from) * 100;
  if (t.mode === 'bands') { const b = bandOf(from, t.bands); return !!b && (b.type === 'pct' ? p >= b.value : r >= b.value); }
  const okP = p >= t.pct && r >= t.floor, okE = r >= t.eur; return t.mode === 'eur' ? okE : t.mode === 'both' ? okP && okE : okP; };
const thrLabel = (t, sign = '+') => t.mode === 'bands' ? t.bands.map((b) => `${eur(b.min)}–${b.max == null ? '∞' : eur(b.max)}: ${sign}${b.type === 'pct' ? b.value + '%' : eur(b.value)}`).join(' · ') : t.mode === 'eur' ? `${sign}${eur(t.eur)}` : t.mode === 'both' ? `${sign}${t.pct}% e ${sign}${eur(t.eur)}` : `${sign}${t.pct}%${t.floor ? ` (min. ${sign}${eur(t.floor)})` : ''}`;
const FORMATS = { standard: 'Standard', pioneer: 'Pioneer', modern: 'Modern', legacy: 'Legacy', vintage: 'Vintage', pauper: 'Pauper', commander: 'Commander' };
const APP_VERSION = '22';
const cmUrl = (id) => `https://www.cardmarket.com/en/Magic/Products?idProduct=${id}`;
// Pulsante rapido: apre la pagina Cardmarket della stampa esatta nel browser
const GLOBE = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/></svg>';
const cmBtn = (url, compact) => (url ? `<button class="cm-btn${compact ? ' icon' : ''}" data-open="${esc(url)}" aria-label="Apri su Cardmarket" title="Apri su Cardmarket">${GLOBE}${compact ? '' : ' Cardmarket'}</button>` : '');

// ---------------- Impostazioni locali ----------------
const S = {
  get gh() {
    const def = (() => {
      const m = location.hostname.match(/^([^.]+)\.github\.io$/);
      return m ? { owner: m[1], repo: location.pathname.split('/').filter(Boolean)[0] || `${m[1]}.github.io` } : { owner: '', repo: '' };
    })();
    try { return { ...def, token: '', ...JSON.parse(localStorage.getItem('gh') || '{}') }; } catch { return { ...def, token: '' }; }
  },
  set gh(v) { localStorage.setItem('gh', JSON.stringify(v)); },
  get seen() { return localStorage.getItem('seenAlerts') || ''; },
  set seen(v) { localStorage.setItem('seenAlerts', v); },
};
const hasToken = () => !!(S.gh.token && S.gh.owner && S.gh.repo);

// ---------------- GitHub (lettura e scrittura dello stato) ----------------
const b64enc = (str) => { const bytes = new TextEncoder().encode(str); let bin = ''; bytes.forEach((b) => (bin += String.fromCharCode(b))); return btoa(bin); };
const b64dec = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
async function gh(path, opts = {}) {
  const { owner, repo, token } = S.gh;
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}${path}`, {
    ...opts, headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
  });
  if (!res.ok && res.status !== 404) throw new Error(`GitHub: errore ${res.status}`);
  return res;
}
async function readState(file) {
  // file: 'data/alerts.json' oppure 'config.json'
  if (hasToken()) {
    try {
      const r = await gh(`/contents/${file}?t=${Date.now()}`, { cache: 'no-store' });
      if (r.status === 404) return { json: null, sha: null };
      const j = await r.json();
      return { json: JSON.parse(b64dec(j.content)), sha: j.sha };
    } catch (e) { console.warn(e); }
  }
  try {
    const r = await fetch(`state/${file.split('/').pop()}?t=${Date.now()}`);
    return { json: r.ok ? await r.json() : null, sha: null };
  } catch { return { json: null, sha: null }; }
}
async function writeState(file, updater, message) {
  if (!hasToken()) { toast('Collega prima GitHub nelle impostazioni ⚙️'); throw new Error('no token'); }
  for (let attempt = 0; attempt < 3; attempt++) {
    const { json, sha } = await readState(file);
    const next = updater(json);
    const r = await gh(`/contents/${file}`, {
      method: 'PUT', body: JSON.stringify({ message, content: b64enc(JSON.stringify(next, null, 2) + '\n'), ...(sha ? { sha } : {}) }),
    });
    if (r.ok) { cache.delete(file); return next; }
    if (r.status !== 409) throw new Error(`Salvataggio non riuscito (${r.status})`);
  }
  throw new Error('Conflitto di salvataggio, riprova');
}
async function runWorkflow(file) {
  const r = await gh(`/actions/workflows/${file}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }) });
  if (!r.ok) throw new Error(`Avvio non riuscito (${r.status})`);
}

// ---------------- Dati ----------------
const cache = new Map();
async function cached(key, fn, ttl = 5 * 60e3) {
  const c = cache.get(key);
  if (c && Date.now() - c.t < ttl) return c.v;
  const v = await fn(); cache.set(key, { v, t: Date.now() }); return v;
}
const siteJSON = (p) => cached(p, async () => { const r = await fetch(`data/${p}`); if (!r.ok) throw new Error('missing'); return r.json(); }, 30 * 60e3);
const state = (file) => cached(file, async () => (await readState(file)).json, 60e3);
const meta = () => siteJSON('meta.json').catch(() => null);
const EXP_CODE = {};
const expansions = () => siteJSON('expansions.json').then((d) => { for (const e of d.list || []) if (e.code) EXP_CODE[e.id] = e.code; return d; }).catch(() => ({ dates: [], list: [] }));
// Simboli dei set: elenco di Scryfall, tenuto in memoria per 7 giorni
let SET_ICONS = {};
try { const c = JSON.parse(localStorage.getItem('setIcons') || 'null'); if (c && Date.now() - c.t < 7 * 864e5) SET_ICONS = c.icons; } catch {}
async function loadSetIcons() {
  if (Object.keys(SET_ICONS).length) return;
  try {
    const r = await fetch('https://api.scryfall.com/sets'); if (!r.ok) return;
    const j = await r.json();
    for (const x of j.data || []) SET_ICONS[x.code] = x.icon_svg_uri;
    try { localStorage.setItem('setIcons', JSON.stringify({ t: Date.now(), icons: SET_ICONS })); } catch {}
  } catch {}
}
const setIcon = (code) => { const u = code && SET_ICONS[String(code).toLowerCase()]; return u ? `<img class="seticon" src="${esc(u)}" alt="" loading="lazy">` : ''; };
const iconFor = (o) => setIcon(o?.set || EXP_CODE[o?.e] || o?.code);
const productData = async (id) => { try { return (await siteJSON(`p/${id % 256}.json`))[id] || null; } catch { return null; } };
const scry = (path) => cached(`sf:${path}`, async () => { const r = await fetch(`https://api.scryfall.com${path}`); if (!r.ok) return null; return r.json(); }, 3600e3);
const cardImg = (c) => (c?.image_uris || c?.card_faces?.[0]?.image_uris || {});
async function expName(id) { const e = (await expansions()).list.find((x) => x.id === id); return e ? e.name : null; }

// ---------------- Grafici ----------------
function sparkline(vals, color = 'var(--accent)', w = 72, h = 26) {
  const v = vals.map((x) => (x == null ? null : +x));
  const nums = v.filter((x) => x != null);
  if (nums.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}"></svg>`;
  const min = Math.min(...nums), max = Math.max(...nums), span = max - min || 1;
  let d = '', pen = false;
  v.forEach((x, i) => {
    if (x == null) { pen = false; return; }
    const px = (i / (v.length - 1)) * (w - 4) + 2, py = h - 3 - ((x - min) / span) * (h - 6);
    d += `${pen ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`; pen = true;
  });
  return `<svg class="spark" viewBox="0 0 ${w} ${h}"><path d="${d}" stroke="${color}" stroke-width="1.8"/></svg>`;
}
function lineChart(series, labels, { h = 170, money = true } = {}) {
  const W = 340, H = h, L = 46, R = 10, T = 10, B = 22;
  const all = series.flatMap((s) => s.values).filter((x) => x != null);
  if (all.length < 2) return '<p class="note" style="padding:10px">Lo storico si costruisce giorno per giorno: il grafico apparirà dopo qualche scansione.</p>';
  let min = Math.min(...all), max = Math.max(...all);
  if (min === max) { min *= 0.9; max *= 1.1 || 1; }
  const pad = (max - min) * 0.08; min = Math.max(0, min - pad); max += pad;
  const n = labels.length;
  const x = (i) => L + (n === 1 ? 0 : (i / (n - 1)) * (W - L - R));
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const fmt = (v) => (money ? (v >= 100 ? Math.round(v) + '€' : v.toFixed(v < 10 ? 2 : 1).replace('.', ',') + '€') : Math.round(v));
  let g = '';
  for (let k = 0; k <= 3; k++) {
    const v = min + ((max - min) * k) / 3, yy = y(v);
    g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#2a2f3a" stroke-width="1"/><text x="${L - 6}" y="${yy + 4}" fill="#8b93a3" font-size="10" text-anchor="end" stroke="none">${fmt(v)}</text>`;
  }
  const lab = (i) => { const s = labels[i]; return s && s.length >= 10 ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : s || ''; };
  g += `<text x="${x(0)}" y="${H - 5}" fill="#8b93a3" font-size="10" stroke="none">${lab(0)}</text><text x="${x(n - 1)}" y="${H - 5}" fill="#8b93a3" font-size="10" text-anchor="end" stroke="none">${lab(n - 1)}</text>`;
  for (const s of series) {
    let d = '', pen = false, last = null;
    s.values.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; pen = true; last = [x(i), y(v)]; });
    g += `<path d="${d}" stroke="${s.color}" stroke-width="2.2"/>`;
    if (last) g += `<circle cx="${last[0]}" cy="${last[1]}" r="3.5" fill="${s.color}" stroke="none"/>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}">${g}</svg><div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.name}</span>`).join('')}</div>`;
}

// ---------------- Testo delle carte (simboli di mana come su Scryfall) ----------------
const manaSyms = (txt) => esc(txt || '').replace(/\{([^}]+)\}/g, (m, c) => `<img class="ms" src="https://svgs.scryfall.io/card-symbols/${encodeURIComponent(c.replace(/\//g, ''))}.svg" alt="${esc(m)}" title="${esc(m)}">`);
const rulesText = (txt) => manaSyms(txt).split('\n').map((l) => `<p>${l.replace(/\(([^)]+)\)/g, '<i class="muted">($1)</i>')}</p>`).join('');
const ALL_FORMATS = { standard: 'Standard', pioneer: 'Pioneer', modern: 'Modern', legacy: 'Legacy', vintage: 'Vintage', pauper: 'Pauper', commander: 'Commander', oathbreaker: 'Oathbreaker', paupercommander: 'Pauper Commander', duel: 'Duel Commander', predh: 'PreDH', premodern: 'Premodern', oldschool: 'Old School', penny: 'Penny Dreadful', historic: 'Historic', timeless: 'Timeless', gladiator: 'Gladiator', brawl: 'Brawl', standardbrawl: 'Standard Brawl', alchemy: 'Alchemy', future: 'Future' };
const LEGAL_IT = { legal: 'legale', banned: 'bannata', restricted: 'ristretta', not_legal: 'non legale' };
function faceBlock(f, printed) {
  const name = printed ? (f.printed_name || f.name) : f.name;
  const type = printed ? (f.printed_type_line || f.type_line) : f.type_line;
  const text = printed ? (f.printed_text || f.oracle_text) : f.oracle_text;
  const pt = f.power != null ? `${f.power}/${f.toughness}` : f.loyalty != null ? `Fedeltà ${f.loyalty}` : f.defense != null ? `Difesa ${f.defense}` : '';
  return `<div class="face"><div class="face-h"><b>${esc(name)}</b><span>${manaSyms(f.mana_cost)}</span></div>
    <div class="face-t">${esc(type || '')}</div>
    ${text ? `<div class="face-x">${rulesText(text)}</div>` : ''}
    ${!printed && f.flavor_text ? `<div class="face-f">${esc(f.flavor_text)}</div>` : ''}
    ${pt ? `<div class="face-pt">${esc(pt)}</div>` : ''}</div>`;
}
function cardTextHtml(c, printed) {
  const faces = c.card_faces && c.card_faces[0].oracle_text != null ? c.card_faces : [c];
  return faces.map((f) => faceBlock(f, printed)).join('');
}

// ---------------- Componenti ----------------
// Etichetta della versione esatta di una stampa (da Scryfall)
function versionLabel(c) {
  if (!c) return '';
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
const zoomAttrs = (big, a) => `data-zoom="${esc(big)}" data-cap="${esc([a.name, a.setName, a.number ? '#' + a.number : '', a.version].filter(Boolean).join(' · '))}"`;
const KIND = {
  'drop-trend': 'tendenza in calo da 7 giorni', 'drop-low': 'minimo basso da 2 giorni', 'drop-watch': 'calo confermato da 2 controlli',
};
function spikeRow(a) {
  const isBan = a.source === 'ban';
  const down = a.dir === 'down' && !isBan;
  const href = a.id ? `#card/${a.id}` : `#cerca/${encodeURIComponent(a.name)}`;
  const big = a.imageLarge || a.image;
  const img = a.image ? `<img src="${esc(a.image)}" loading="lazy" alt="" ${zoomAttrs(big, a)}>` : '<div class="ph"></div>';
  const subline = [a.setName, a.number ? '#' + a.number : '', a.version].filter(Boolean).join(' · ');
  let priceLine;
  if (a.kind === 'stock') {
    priceLine = `<div style="margin-top:6px;font-size:14px">📦 Copie: <span class="from" style="font-size:13px">${a.stockFrom}</span> → <b class="down" style="font-size:18px">${a.stockTo}</b><span class="pct dn">${a.stockPct}%</span></div>`;
  } else if (isBan) {
    const verb = a.kind === 'ban' ? (a.banType === 'restricted' ? 'Ristretta' : 'Bannata') : (a.banType === 'restricted' ? 'Non più ristretta' : 'Sbannata');
    priceLine = `<div style="margin-top:6px"><span class="badge ${a.kind === 'ban' ? 'ban' : 'unban'}" style="margin-left:0;font-size:12.5px">${a.kind === 'ban' ? '🚫' : '✅'} ${verb} in ${esc(FORMATS[a.format] || a.format)}</span>${a.to ? ` <span class="muted" style="font-size:13px">ora ${eur(a.to)}</span>` : ''}</div>`;
  } else {
    priceLine = `<div style="margin-top:6px"><span class="from">${eur(a.from)}</span> → <span class="jump${down ? ' dn' : ''}">${eur(a.to)}</span><span class="pct${down ? ' dn' : ''}">${pct(a.risePct)}</span></div>`;
  }
  const wlBadge = a.inWatchlist ? '<span class="badge wl">Watchlist</span>' : '';
  const srcBadge = isBan ? '<span class="badge" style="margin-left:0">Formati</span>' : `<span class="badge ${a.source === 'watchlist' ? 'wl' : 'daily'}" style="margin-left:0">${a.source === 'watchlist' ? 'Watchlist' : 'Catalogo'}</span>`;
  const extra = a.kind === 'stock' ? ` minimo ${eur(a.to)} · in calo nelle ultime 24 ore ·` : down ? (KIND[a.kind] ? ` ${KIND[a.kind]} ·` : '') : !isBan && a.trend ? ` tendenza ancora a ${eur(a.trend)} ·` : '';
  return `<a class="spike" href="${href}">${img}
    <div class="grow" style="flex:1;min-width:0">
      <div class="name" style="font-weight:650">${esc(a.name)}${a.foil ? '<span class="badge foil">Foil</span>' : ''}</div>
      <div class="sub muted" style="font-size:12.5px">${iconFor(a)}${esc(subline)}</div>
      ${priceLine}
      <div class="sub muted" style="font-size:12px;margin-top:2px">${srcBadge}${wlBadge}${extra} ${timeAgo(a.ts)}</div>
    </div>${cmBtn(a.url || (a.id ? cmUrl(a.id) : null), 'short')}</a>`;
}
function moverRow(m) {
  const down = m.riseEur < 0;
  const big = m.imageLarge || m.image;
  return `<a class="row" href="#card/${m.id}">${m.image ? `<img class="thumb" src="${esc(m.image)}" loading="lazy" alt="" ${zoomAttrs(big, m)}>` : ''}<div class="grow"><div class="name">${esc(m.name)}${m.foil ? '<span class="badge foil">Foil</span>' : ''}</div>
    <div class="sub">${iconFor(m)}${esc([m.setName, m.number ? '#' + m.number : '', m.version].filter(Boolean).join(' · '))}</div></div>
    <div class="end"><div class="price ${down ? 'down' : 'up'}">${signEur(m.riseEur)}</div><div class="sub">${eur(m.from)} → ${eur(m.to)}</div></div>${cmBtn(m.url || cmUrl(m.id), true)}</a>`;
}
function gapRow(g) {
  const x = g.trend ? Math.round((g.low / g.trend) * 10) / 10 : null;
  return `<a class="row" href="#card/${g.id}">${g.image ? `<img class="thumb" src="${esc(g.image)}" loading="lazy" alt="" ${zoomAttrs(g.imageLarge || g.image, g)}>` : ''}<div class="grow"><div class="name">${esc(g.name)}</div><div class="sub">${iconFor(g)}${esc([g.setName, g.number ? '#' + g.number : '', g.version].filter(Boolean).join(' · '))}</div></div>
    <div class="end"><div class="price">${eur(g.low)}</div><div class="sub">tendenza ${eur(g.trend)}${x ? ` · ×${String(x).replace('.', ',')}` : ''}</div></div>${cmBtn(g.url || cmUrl(g.id), true)}</a>`;
}
function weekRow(t, i) {
  return `<a class="row" href="#card/${t.id}"><span class="rank${i < 3 ? ' top' : ''}">${i + 1}</span>${t.image ? `<img class="thumb" src="${esc(t.image)}" loading="lazy" alt="" ${zoomAttrs(t.imageLarge || t.image, t)}>` : ''}
    <div class="grow"><div class="name">${esc(t.name)}</div><div class="sub">${iconFor(t)}${esc([t.setName, t.number ? '#' + t.number : '', t.version].filter(Boolean).join(' · '))}</div></div>
    <div class="end"><div class="price up">+${t.risePct}%</div><div class="sub">${eur(t.from)} → ${eur(t.to)}</div></div>${cmBtn(t.url || cmUrl(t.id), true)}</a>`;
}
function topRow(t) {
  const href = t.id ? `#card/${t.id}` : null;
  const inner = `<span class="rank${t.rank <= 3 ? ' top' : ''}">${t.rank}</span>${t.image ? `<img class="thumb" src="${esc(t.image)}" loading="lazy" alt="" ${zoomAttrs(t.imageLarge || t.image, t)}>` : ''}
    <div class="grow"><div class="name">${esc(t.name)}</div><div class="sub">${iconFor(t)}${esc([t.setName, t.number ? '#' + t.number : '', t.version].filter(Boolean).join(' · '))}</div></div>
    <div class="end"><div class="price">${eur(t.price ?? t.low)}</div>${t.trend ? `<div class="sub">tendenza ${eur(t.trend)}</div>` : ''}</div>${cmBtn(t.url, true)}`;
  return href ? `<a class="row" href="${href}">${inner}</a>` : `<div class="row" data-open="${esc(t.url)}">${inner}</div>`;
}
// Filtro per tipo di avviso
const FILTERS = [['all', 'Tutti'], ['up', 'Rialzi'], ['down', 'Ribassi'], ['ban', 'Ban']];
const filterAlert = (f) => (a) => f === 'all' || (f === 'ban' ? a.source === 'ban' : f === 'stock' ? a.kind === 'stock' : f === 'down' ? a.dir === 'down' && a.source !== 'ban' && a.kind !== 'stock' : a.dir !== 'down' && a.source !== 'ban');
const filterChips = (cur) => `<div class="seg" id="aFilter" style="margin-top:12px">${FILTERS.map(([k, l]) => `<button data-k="${k}" class="${cur === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;

// Apertura rapida di Cardmarket nel browser vero del telefono (non nel browser interno dell'app)
const BROWSERS = {
  ios: [['chrome', 'Chrome'], ['safari', 'Safari'], ['edge', 'Edge'], ['firefox', 'Firefox'], ['inapp', 'Dentro l\'app']],
  android: [['chrome', 'Chrome'], ['default', 'Browser predefinito'], ['inapp', 'Dentro l\'app']],
};
const browserUrl = (url, b) => {
  const rest = url.replace(/^https?:\/\//, '');
  if (isIOS()) {
    if (b === 'chrome') return 'googlechromes://' + rest;
    if (b === 'safari') return 'x-safari-https://' + rest;
    if (b === 'edge') return 'microsoft-edge-https://' + rest;
    if (b === 'firefox') return 'firefox://open-url?url=' + encodeURIComponent(url);
  }
  if (isAndroid()) {
    const fb = `S.browser_fallback_url=${encodeURIComponent(url)};`;
    if (b === 'chrome') return `intent://${rest}#Intent;scheme=https;package=com.android.chrome;${fb}end`;
    if (b === 'default') return `intent://${rest}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;${fb}end`;
  }
  return null;
};
function openExternal(url) {
  const pref = localStorage.getItem('browser');
  const custom = pref && pref !== 'inapp' ? browserUrl(url, pref) : null;
  if (custom) location.href = custom; else window.open(url, '_blank', 'noopener');
}
function askBrowser(url) {
  const list = isIOS() ? BROWSERS.ios : BROWSERS.android;
  const box = document.createElement('div');
  box.className = 'sheet-bg';
  box.innerHTML = `<div class="sheet"><b style="font-size:17px">Con quale browser apro Cardmarket?</b>
    <p class="note" style="margin:6px 0 12px">Lo ricordo per le prossime volte. Puoi cambiarlo da ⚙️ Impostazioni.</p>
    <div style="display:grid;gap:8px">${list.map(([k, l]) => `<button class="btn${k === 'chrome' ? ' primary' : ''}" data-b="${k}">${l}</button>`).join('')}</div>
    <button class="btn block" data-b="" style="margin-top:8px;background:none;border:0;color:var(--muted)">Annulla</button></div>`;
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-b]');
    if (!b && ev.target !== box) return;
    box.remove();
    if (b && b.dataset.b) { localStorage.setItem('browser', b.dataset.b); openExternal(url); }
  });
  document.body.appendChild(box);
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-open]');
  if (!b) return;
  ev.preventDefault(); ev.stopPropagation();
  const url = b.dataset.open;
  if (isMobile() && !localStorage.getItem('browser')) return askBrowser(url);
  openExternal(url);
}, true);
// anche i link "Apri su Cardmarket" della scheda carta
document.addEventListener('click', (ev) => {
  const a = ev.target.closest('a[href*="cardmarket.com"]');
  if (!a) return;
  ev.preventDefault();
  if (isMobile() && !localStorage.getItem('browser')) return askBrowser(a.href);
  openExternal(a.href);
}, true);

// Ingrandimento della foto della carta (tocca la foto, tocca di nuovo per chiudere)
document.addEventListener('click', (ev) => {
  const img = ev.target.closest('[data-zoom]');
  if (!img) return;
  ev.preventDefault(); ev.stopPropagation();
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.innerHTML = `<img src="${esc(img.dataset.zoom)}" alt=""><div class="cap">${esc(img.dataset.cap || '')}</div><div class="hint">Tocca per chiudere</div>`;
  box.addEventListener('click', () => box.remove());
  document.body.appendChild(box);
}, true);

// ---------------- Pagine ----------------
const routes = {};
let currentToken = 0;
async function render() {
  const token = ++currentToken;
  const [name, ...rest] = (location.hash.slice(1) || 'home').split('/');
  const fn = routes[name] || routes.home;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === (fn.tab || name)));
  $('#backBtn').hidden = !fn.back;
  $('#title').textContent = fn.title || 'Spike Radar';
  view.innerHTML = '<div class="loader">Caricamento…</div>';
  try {
    const html = await fn(...rest.map(decodeURIComponent));
    if (token !== currentToken) return;
    if (typeof html === 'string') view.innerHTML = html;
    fn.after && fn.after(...rest.map(decodeURIComponent));
  } catch (e) {
    console.error(e);
    if (token === currentToken) view.innerHTML = `<div class="empty"><b>Qualcosa non ha funzionato</b>${esc(e.message)}</div>`;
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);
$('#backBtn').onclick = () => (history.length > 1 ? history.back() : (location.hash = '#home'));
$('#settingsBtn').onclick = () => (location.hash = '#impostazioni');

// ---- Home: impennate ----
let homeFilter = 'all';
routes.home = async () => {
  const [alerts, status, mv0, m, cfgH, ts] = await Promise.all([state('data/alerts.json'), state('data/status.json'), siteJSON('movers.json').catch(() => null), meta(), state('config.json'), siteJSON('weekly.json').catch(() => null)]);
  // Filtro anti-troll (anche sui dati già scaricati): prezzi esplosi senza vendite che li confermino
  const R = { enabled: cfgH?.troll?.enabled ?? true, ratio: cfgH?.troll?.maxRatio ?? 20, diff: cfgH?.troll?.maxDiffEur ?? 1000 };
  const troll = (from, to, a1) => { if (!R.enabled || !(from > 0) || to == null || (a1 != null && a1 >= to * 0.5)) return false; const up = to > from ? to / from : from / to; return (R.ratio && up >= R.ratio) || (R.diff && Math.abs(to - from) > R.diff); };
  const mv = mv0 && { ...mv0, movers: (mv0.movers || []).filter((x) => !troll(x.from, x.to)), drops: (mv0.drops || []).filter((x) => !troll(x.from, x.to)), gaps: (mv0.gaps || []).filter((g) => !troll(g.trend, g.low, g.a1)) };
  const recent = (alerts || []).filter((a) => Date.now() - Date.parse(a.ts) < 7 * 864e5 && (a.source === 'ban' || a.kind === 'stock' || !troll(a.from, a.to)));
  if (alerts?.[0]) { S.seen = alerts[0].ts; $('#alertDot').hidden = true; }
  const st = status || {};
  const wlCount = ((await state('data/watchlist.json')) || []).length;
  const chips = [
    `<span class="chip">Catalogo: <b>${st.daily ? timeAgo(st.daily.ts) : m?.generatedAt ? timeAgo(m.generatedAt) : 'in attesa'}</b></span>`,
    `<a class="chip" href="#watchlist">Watchlist: <b>${wlCount ? wlCount + ' carte' : 'vuota'}</b></a>`,
    m ? `<span class="chip"><b>${m.cards.toLocaleString('it-IT')}</b> carte monitorate</span>` : '',
  ].join('');
  let html = `<div class="status">${chips}</div>` + installBanner();
  if (!hasToken()) html += `<button class="panel" id="openSetup" style="display:block;width:100%;text-align:left;padding:12px 14px;margin-top:12px;border-color:#ff8a3d55"><b style="color:var(--accent)">Configura l'app in 10 minuti →</b><div class="muted" style="font-size:13px">Ti guido passo per passo: account GitHub gratuito, token e notifiche.</div></button>`;
  html += filterChips(homeFilter);
  const list = recent.filter(filterAlert(homeFilter));
  const label = { all: 'Avvisi', up: 'Impennate', down: 'Ribassi', stock: 'Copie in esaurimento', ban: 'Ban e sban' }[homeFilter];
  html += `<h2>${label} · ultimi 7 giorni <small>${list.length}</small></h2>`;
  html += list.length ? `<div class="list">${list.slice(0, 60).map(spikeRow).join('')}</div>`
    : `<div class="panel empty"><b>Niente sopra soglia</b>${st.daily?.firstDay ? 'Primo giorno di scansione: i confronti partono da domani.' : 'Quando succede qualcosa lo trovi qui e ricevi una notifica.'}</div>`;
  if (homeFilter === 'all') {
    html += `<h2>I maggiori rialzi della settimana <small>tendenza delle vendite</small></h2>`;
    html += ts?.top?.length ? `<div class="list">${ts.top.slice(0, 10).map(weekRow).join('')}<a class="more" href="#rialzisettimana">Classifica completa (${ts.top.length}) →</a></div>`
      : '<div class="panel empty" style="padding:20px"><b>Classifica in arrivo</b>Compare dopo la prossima scansione notturna.</div>';
  }
  if (mv?.movers?.length && (homeFilter === 'all' || homeFilter === 'up')) {
    html += `<h2>Altri rialzi di oggi <small>sotto soglia</small></h2><div class="list">${mv.movers.filter((x) => !recent.some((a) => a.id === x.id && a.foil === x.foil)).slice(0, 15).map(moverRow).join('')}</div>`;
  }
  if (mv?.drops?.length && (homeFilter === 'all' || homeFilter === 'down')) {
    html += `<h2>Tendenze in calo <small>ultimi 7 giorni</small></h2><div class="list">${mv.drops.slice(0, 15).map(moverRow).join('')}</div>`;
  }
  return html;
};
routes.home.title = 'Avvisi di prezzo';
routes.home.after = () => {
  $('#openSetup')?.addEventListener('click', () => showSetup(hasToken() ? 4 : undefined));
  $('#aFilter').addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (!k) return; homeFilter = k; render(); });
};

// ---- Carte sospette: elenco completo ----
let gapState = { sort: 'eur', q: '', limit: 60 };
routes.sospette = async () => {
  const [mv0, cfgH] = await Promise.all([siteJSON('movers.json').catch(() => null), state('config.json')]);
  const R = { enabled: cfgH?.troll?.enabled ?? true, ratio: cfgH?.troll?.maxRatio ?? 20, diff: cfgH?.troll?.maxDiffEur ?? 1000 };
  const troll = (from, to, a1) => { if (!R.enabled || !(from > 0) || (a1 != null && a1 >= to * 0.5)) return false; const up = to / from; return (R.ratio && up >= R.ratio) || (R.diff && to - from > R.diff); };
  routes.sospette.data = (mv0?.gaps || []).filter((g) => !troll(g.trend, g.low, g.a1));
  return `<div class="panel" style="padding:12px 14px;font-size:14px;color:#c9cdd6">
      <b style="color:var(--text)">Come vengono scelte</b><br>
      Ogni notte, tra tutte le carte Magic, l'app cerca quelle il cui <b>prezzo minimo in vendita</b> è <b>almeno il doppio della tendenza</b> e supera anche la tua soglia di rialzo. Di solito è un riprezzo appena fatto che la tendenza (basata sulle vendite) non ha ancora registrato. Le inserzioni troll sono escluse.
    </div>
    <div class="searchbar" style="margin-top:10px"><input type="search" id="gq" placeholder="Filtra per nome o espansione…" value="${esc(gapState.q)}">
      <div class="seg" style="margin-top:8px" id="gsort">${[['eur', 'Differenza €'], ['x', 'Volte (×)'], ['price', 'Prezzo'], ['name', 'Nome']].map(([k, l]) => `<button data-k="${k}" class="${gapState.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <p class="note" id="gcount"></p><div class="list" id="glist"></div>`;
};
routes.sospette.title = 'Carte sospette'; routes.sospette.back = true; routes.sospette.tab = 'home';
routes.sospette.after = () => {
  const all = routes.sospette.data;
  const draw = () => {
    const q = gapState.q.toLowerCase();
    let l = all.filter((g) => !q || g.name.toLowerCase().includes(q) || (g.setName || '').toLowerCase().includes(q));
    const key = { eur: (g) => g.low - g.trend, x: (g) => g.low / g.trend, price: (g) => g.low }[gapState.sort];
    l = gapState.sort === 'name' ? [...l].sort((a, b) => a.name.localeCompare(b.name)) : [...l].sort((a, b) => key(b) - key(a));
    $('#gcount').textContent = `${l.length} carte sospette oggi`;
    $('#glist').innerHTML = l.slice(0, gapState.limit).map(gapRow).join('') + (l.length > gapState.limit ? '<a class="more" id="gmore">Mostra altre</a>' : '') || '<div class="empty">Nessuna carta sospetta oggi.</div>';
    const more = $('#gmore'); if (more) more.onclick = () => { gapState.limit += 60; draw(); };
  };
  $('#gq').addEventListener('input', (ev) => { gapState.q = ev.target.value; gapState.limit = 60; draw(); });
  $('#gsort').addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (!k) return; gapState.sort = k; ev.currentTarget.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); draw(); });
  draw();
};

// ---- Maggiori rialzi della settimana ----
let weekState = { sort: 'pct', q: '' };
routes.rialzisettimana = async () => {
  const w = await siteJSON('weekly.json').catch(() => null);
  routes.rialzisettimana.data = w?.top || [];
  if (!w?.top?.length) return '<div class="empty"><b>Classifica in arrivo</b>Compare dopo la prossima scansione notturna.</div>';
  const byMonth = w.top.some((t) => t.refKind === '30g');
  return `<p class="note">Le carte la cui <b>tendenza</b> (calcolata sulle vendite reali) è salita di più ${byMonth ? 'rispetto alla media del mese (finché lo storico non arriva a 7 giorni)' : 'negli ultimi 7 giorni'}. Prezzi da 0,50 € in su, inserzioni troll escluse. Aggiornata ${timeAgo(w.date)}.</p>
    <div class="searchbar"><input type="search" id="wq" placeholder="Filtra per nome o espansione…">
      <div class="seg" style="margin-top:8px" id="wsort">${[['pct', 'Rialzo %'], ['eur', 'Rialzo €'], ['price', 'Prezzo']].map(([k, l]) => `<button data-k="${k}" class="${weekState.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="list" id="wlist2"></div>`;
};
routes.rialzisettimana.title = 'Rialzi della settimana'; routes.rialzisettimana.back = true; routes.rialzisettimana.tab = 'home';
routes.rialzisettimana.after = () => {
  const all = routes.rialzisettimana.data; if (!all.length) return;
  const draw = () => {
    const q = weekState.q.toLowerCase();
    const key = { pct: (t) => t.risePct, eur: (t) => t.riseEur, price: (t) => t.to }[weekState.sort];
    const l = all.filter((t) => !q || t.name.toLowerCase().includes(q) || (t.setName || '').toLowerCase().includes(q)).sort((a, b) => key(b) - key(a));
    $('#wlist2').innerHTML = l.map(weekRow).join('') || '<div class="empty">Nessuna carta.</div>';
  };
  $('#wq').addEventListener('input', (ev) => { weekState.q = ev.target.value; draw(); });
  $('#wsort').addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (!k) return; weekState.sort = k; ev.currentTarget.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); draw(); });
  draw();
};

// ---- Ricerca ----
let searchState = { q: '', set: '', rarity: '', min: '', max: '', order: 'released', foil: false };
routes.cerca = async (q) => {
  if (q != null) searchState = { ...searchState, q, set: '', rarity: '', min: '', max: '' };
  const exps = (await expansions()).list.filter((e) => e.code).sort((a, b) => (b.release || '').localeCompare(a.release || ''));
  return `<div class="searchbar"><input type="search" id="q" placeholder="Cerca una carta (in italiano o in inglese)…" value="${esc(searchState.q)}" autocomplete="off" autocapitalize="off" enterkeyhint="search"></div>
  <details ${searchState.set || searchState.rarity || searchState.min || searchState.max ? 'open' : ''}><summary>Filtri</summary>
    <div class="filters">
      <div class="full"><label class="lbl">Espansione</label><select id="fSet"><option value="">Tutte</option>${exps.map((e) => `<option value="${esc(e.code)}" ${searchState.set === e.code ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select></div>
      <div><label class="lbl">Rarità</label><select id="fRar"><option value="">Tutte</option>${['mythic', 'rare', 'uncommon', 'common'].map((r) => `<option ${searchState.rarity === r ? 'selected' : ''} value="${r}">${{ mythic: 'Mitica', rare: 'Rara', uncommon: 'Non comune', common: 'Comune' }[r]}</option>`).join('')}</select></div>
      <div><label class="lbl">Ordina per</label><select id="fOrd">${[['released', 'Più recenti'], ['eur', 'Prezzo'], ['name', 'Nome']].map(([v, l]) => `<option value="${v}" ${searchState.order === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div><label class="lbl">Prezzo min €</label><input type="number" id="fMin" inputmode="decimal" value="${esc(searchState.min)}"></div>
      <div><label class="lbl">Prezzo max €</label><input type="number" id="fMax" inputmode="decimal" value="${esc(searchState.max)}"></div>
    </div></details>
  <div id="results" style="margin-top:10px"></div>`;
};
routes.cerca.title = 'Cerca';
routes.cerca.after = () => {
  const run = async () => {
    searchState = { ...searchState, q: $('#q').value.trim(), set: $('#fSet').value, rarity: $('#fRar').value, min: $('#fMin').value, max: $('#fMax').value, order: $('#fOrd').value };
    const parts = [];
    if (searchState.q) parts.push(searchState.q);
    if (searchState.set) parts.push(`e:${searchState.set}`);
    if (searchState.rarity) parts.push(`r:${searchState.rarity}`);
    if (searchState.min) parts.push(`eur>=${searchState.min}`);
    if (searchState.max) parts.push(`eur<=${searchState.max}`);
    const out = $('#results');
    if (!parts.length) { out.innerHTML = '<div class="empty"><b>Cerca come su Cardmarket</b>Scrivi il nome di una carta oppure scegli un\'espansione nei filtri.</div>'; return; }
    out.innerHTML = '<div class="loader">Cerco…</div>';
    const dir = searchState.order === 'eur' ? 'desc' : searchState.order === 'name' ? 'asc' : 'desc';
    const filters = parts.slice(searchState.q ? 1 : 0).join(' ');
    const query = (q) => scry(`/cards/search?q=${encodeURIComponent(q + ' game:paper')}&unique=prints&order=${searchState.order}&dir=${dir}`);
    let res = await query(parts.join(' '));
    let itNote = '';
    // Nessun risultato con il nome inglese: provo con il nome stampato in italiano
    if (!res?.data?.length && searchState.q) {
      const it = await scry(`/cards/search?q=${encodeURIComponent(searchState.q + ' lang:it')}&include_multilingual=true&unique=cards`);
      const found = [];
      for (const c of it?.data || []) if (c.oracle_id && !found.some((f) => f.oracle_id === c.oracle_id)) found.push(c);
      if (found.length) {
        const ids = found.slice(0, 15).map((c) => `oracleid:${c.oracle_id}`).join(' or ');
        res = await query(`(${ids}) ${filters}`);
        itNote = found.slice(0, 4).map((c) => `«${esc(c.printed_name || c.name)}» = ${esc(c.name)}`).join(' · ');
      }
    }
    if (!res?.data?.length) { out.innerHTML = '<div class="empty"><b>Nessun risultato</b>Controlla il nome: in italiano a volte serve scriverlo per intero (es. «Fulmine»).</div>'; return; }
    out.innerHTML = `${itNote ? `<p class="note">🇮🇹 ${itNote}</p>` : ''}<p class="note">${res.total_cards} risultati${res.total_cards > res.data.length ? ` · mostro i primi ${res.data.length}` : ''}</p><div class="list">${res.data.map((c) => {
      const img = cardImg(c);
      const target = c.cardmarket_id ? `#card/${c.cardmarket_id}` : `#sf/${c.id}`;
      return `<a class="row" href="${target}">${img.small ? `<img class="thumb" loading="lazy" src="${esc(img.small)}" alt="" ${zoomAttrs(img.large || img.normal || img.small, { name: c.name, setName: c.set_name, number: c.collector_number, version: versionLabel(c) })}>` : '<div class="thumb"></div>'}
        <div class="grow"><div class="name">${esc(c.name)}</div><div class="sub">${setIcon(c.set)}${esc([c.set_name, '#' + c.collector_number, versionLabel(c)].filter(Boolean).join(' · '))}</div></div>
        <div class="end"><div class="price">${c.prices?.eur ? eur(+c.prices.eur) : '–'}</div><div class="sub">${c.prices?.eur_foil ? 'foil ' + eur(+c.prices.eur_foil) : ''}</div></div>${cmBtn(c.purchase_uris?.cardmarket || (c.cardmarket_id ? cmUrl(c.cardmarket_id) : null), true)}</a>`;
    }).join('')}</div>`;
  };
  let t;
  $('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 450); });
  ['#fSet', '#fRar', '#fOrd', '#fMin', '#fMax'].forEach((s) => $(s).addEventListener('change', run));
  run();
};

// Carta trovata su Scryfall senza id Cardmarket
routes.sf = async (id) => {
  const c = await scry(`/cards/${id}`);
  if (c?.cardmarket_id) { location.replace(`#card/${c.cardmarket_id}`); return ''; }
  return `<div class="empty"><b>${esc(c?.name || 'Carta')}</b>Questa stampa non è collegata a Cardmarket.</div>`;
};
routes.sf.back = true; routes.sf.tab = 'cerca';

// ---- Scheda carta ----
routes.card = async (idStr) => {
  const id = +idStr;
  const [p, m, sf, wl, ws] = await Promise.all([productData(id), meta(), scry(`/cards/cardmarket/${id}`), state('data/watchlist.json'), state('data/watch_state.json')]);
  const name = sf?.name || p?.n || `Carta ${id}`;
  $('#title').textContent = name;
  const img = cardImg(sf);
  const setName = sf?.set_name || (p ? await expName(p.e) : null);
  const [low, trend, avg, a1, a7, a30, lowF, trendF, a1F, a7F] = p?.v || [];
  const dates = m?.dates || [];
  const inWl = (wl || []).filter((w) => w.id === id);
  const watchRows = inWl.map((w) => {
    const s = (ws || {})[`${id}${w.foil ? 'f' : ''}`];
    if (!s?.checks?.length) return ''; // i controlli dal vivo sono spenti: la carta è già seguita con i dati giornalieri
    return `<h2>Watchlist${w.foil ? ' · foil' : ''} <small>${s?.lastTs ? 'ultimo controllo ' + timeAgo(s.lastTs) : 'in attesa del primo controllo'}</small></h2>
      <div class="panel chart">${s?.checks?.length ? lineChart([{ name: 'Minimo inserzioni (filtri watchlist)', color: '#ff8a3d', values: s.checks.map((c) => c[1]) }], s.checks.map((c) => c[0].slice(0, 10))) : '<p class="note">Nessun dato ancora.</p>'}</div>
      ${s?.checks?.some((c) => c[4] != null) ? `<div class="panel chart" style="margin-top:8px">${lineChart([{ name: 'Copie disponibili', color: '#7aa7ff', values: s.checks.map((c) => c[4] ?? null) }], s.checks.map((c) => c[0].slice(0, 10)), { money: false })}</div>` : ''}`;
  }).join('');
  const recent = (await state('data/alerts.json') || []).filter((a) => a.id === id).slice(0, 5);
  routes.card.sf = sf;
  routes.card.chart = p ? { p, dates, ref: (m?.createdAt || new Date().toISOString()).slice(0, 10) } : null;
  return `<div class="card-hero">
      ${img.normal ? `<img src="${esc(img.normal)}" alt="" ${zoomAttrs(img.large || img.normal, { name, setName, number: sf?.collector_number, version: versionLabel(sf) })}>` : ''}
      <div class="meta">
        <h3>${esc(name)}</h3>
        <div class="muted">${sf?.set ? setIcon(sf.set) : p ? iconFor(p) : ''}${esc(setName || '')}${sf?.collector_number ? ' · #' + esc(sf.collector_number) : ''}</div>
        ${sf?.rarity ? `<div class="muted" style="font-size:13px;text-transform:capitalize">${esc(sf.rarity)}</div>` : ''}
        ${versionLabel(sf) ? `<div style="margin-top:4px"><span class="badge" style="margin-left:0">${esc(versionLabel(sf))}</span></div>` : ''}
        <div class="big-price">${eur(low)}</div>
        <div style="margin:6px 0">${cmBtn(sf?.purchase_uris?.cardmarket || cmUrl(id))}</div>
        <div class="muted" style="font-size:12.5px">prezzo minimo in vendita${m ? ' · ' + new Date(m.createdAt).toLocaleDateString('it-IT') : ''}</div>
      </div></div>
    ${p ? `<h2>Andamento del prezzo</h2>
    <div class="panel pchart">
      <div class="pc-top"><div class="seg" id="pcPeriod">${[[7, '7 giorni'], [30, '30 giorni'], [0, 'Tutto']].map(([k, l]) => `<button data-k="${k}" class="${k === 30 ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${(p.v[6] || (p.hf || []).some((x) => x != null)) ? '<label class="check" style="font-size:13px;white-space:nowrap"><input type="checkbox" id="pcFoil"> Foil</label>' : ''}</div>
      <div class="pc-wrap" id="pcWrap"></div>
      <div class="legend" id="pcLegend"></div>
    </div>` : ''}
    ${recent.length ? `<h2>Avvisi su questa carta</h2><div class="list">${recent.map(spikeRow).join('')}</div>` : ''}
    ${sf ? `<h2>Testo della carta</h2>
    <div class="panel cardtext">
      <div class="seg" id="ctLang" style="margin-bottom:10px" hidden><button data-k="en" class="on">Inglese (Oracle)</button><button data-k="it">Italiano</button></div>
      <div id="ctBody">${cardTextHtml(sf, false)}</div>
      <div class="face-meta">${[sf.artist ? `Illustrazione di ${esc(sf.artist)}` : '', sf.rarity ? esc({ common: 'Comune', uncommon: 'Non comune', rare: 'Rara', mythic: 'Mitica', special: 'Speciale', bonus: 'Bonus' }[sf.rarity] || sf.rarity) : '', sf.released_at ? 'uscita ' + new Date(sf.released_at).toLocaleDateString('it-IT') : '', sf.reserved ? '<b>Reserved List</b>' : '', sf.edhrec_rank ? `EDHREC #${sf.edhrec_rank}` : ''].filter(Boolean).join(' · ')}</div>
    </div>` : ''}
    ${sf?.legalities ? `<h2>Formati</h2><div class="legal-grid">${Object.entries(ALL_FORMATS).filter(([k]) => sf.legalities[k]).map(([k, l]) => { const v = sf.legalities[k]; return `<div class="lg ${v}"><span class="lg-s">${LEGAL_IT[v] || v}</span><span>${l}</span></div>`; }).join('')}</div>` : ''}
    <h2>Prezzi Cardmarket</h2>
    ${p ? `<div class="grid">
      <div class="stat"><div class="k">Prezzo minimo</div><div class="v">${eur(low)}</div></div>
      <div class="stat"><div class="k">Tendenza</div><div class="v">${eur(trend)}</div></div>
      <div class="stat"><div class="k">Media vendite 1 giorno</div><div class="v">${eur(a1)}</div></div>
      <div class="stat"><div class="k">Media vendite 7 giorni</div><div class="v">${eur(a7)}</div></div>
      <div class="stat"><div class="k">Media vendite 30 giorni</div><div class="v">${eur(a30)}</div></div>
      <div class="stat"><div class="k">Prezzo medio vendita</div><div class="v">${eur(avg)}</div></div>
      <div class="stat"><div class="k">Foil · minimo</div><div class="v">${eur(lowF)}</div></div>
      <div class="stat"><div class="k">Foil · tendenza</div><div class="v">${eur(trendF)}</div></div>
    </div>
    <p class="note">Le singole vendite non sono pubbliche: Cardmarket pubblica solo le medie (1, 7 e 30 giorni). Il "minimo" è l'inserzione più economica di qualsiasi lingua e condizione.</p>`
    : '<div class="panel empty">Prezzi non ancora disponibili per questa carta (arrivano con la prossima scansione).</div>'}
    ${watchRows}
    <h2>Azioni</h2>
    <div class="btn-row">
      <a class="btn primary" href="${esc(sf?.purchase_uris?.cardmarket || cmUrl(id))}" target="_blank" rel="noopener">Apri su Cardmarket ↗</a>
    </div>
    <div class="btn-row" style="margin-top:8px">
      ${[false, true].map((foil) => {
        const on = inWl.some((w) => !!w.foil === foil);
        return `<button class="btn ${on ? '' : 'primary'}" data-wl="${foil ? 1 : 0}" data-on="${on ? 1 : 0}">${on ? '✓ In watchlist' : '+ Watchlist'}${foil ? ' (foil)' : ''}</button>`;
      }).join('')}
    </div>
    ${sf ? '<h2>FAQ del regolamento <small>da Scryfall, in inglese</small></h2><div id="rulings" class="panel" style="padding:12px 14px"><span class="muted">Caricamento…</span></div>' : ''}`;
};
routes.card.back = true; routes.card.tab = 'cerca';
routes.card.after = (idStr) => {
  const sf = routes.card.sf;
  if (sf) {
    scry(`/cards/${sf.id}/rulings`).then((r) => {
      const box = $('#rulings'); if (!box) return;
      const list = r?.data || [];
      box.innerHTML = list.length ? list.map((x) => `<div class="ruling"><div class="muted" style="font-size:12px">${new Date(x.published_at).toLocaleDateString('it-IT')}</div><div>${manaSyms(x.comment)}</div></div>`).join('')
        : '<span class="muted">Nessuna FAQ per questa carta.</span>';
    });
    if (sf.oracle_id) scry(`/cards/search?q=${encodeURIComponent(`oracleid:${sf.oracle_id} lang:it`)}&include_multilingual=true&unique=prints`).then((r) => {
      const it = (r?.data || []).find((c) => c.lang === 'it' && (c.printed_text || c.card_faces?.[0]?.printed_text));
      const seg = $('#ctLang'); if (!it || !seg) return;
      seg.hidden = false;
      seg.addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (!k) return; seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); $('#ctBody').innerHTML = cardTextHtml(k === 'it' ? it : sf, k === 'it'); });
    });
  }
  if (routes.card.chart) initPriceChart(routes.card.chart);
  view.querySelectorAll('[data-wl]').forEach((b) => b.addEventListener('click', async () => {
    const id = +idStr, foil = b.dataset.wl === '1', on = b.dataset.on === '1';
    b.disabled = true;
    try {
      const cfg = (await state('config.json')) || {};
      const max = cfg.watchlist?.maxCards ?? 30;
      const sf = await scry(`/cards/cardmarket/${id}`);
      const p = await productData(id);
      await writeState('data/watchlist.json', (list) => {
        list = list || [];
        if (on) return list.filter((w) => !(w.id === id && !!w.foil === foil));
        if (list.length >= max) throw new Error(`La watchlist è piena (${max} carte). Togline una prima.`);
        return [...list, { id, foil, name: sf?.name || p?.n || `Carta ${id}`, set: sf?.set?.toUpperCase() || null, setName: sf?.set_name || null, image: cardImg(sf).small || null, imageLarge: cardImg(sf).large || cardImg(sf).normal || null, number: sf?.collector_number || null, version: versionLabel(sf) || null, cmLink: sf?.purchase_uris?.cardmarket || null, addedAt: new Date().toISOString() }];
      }, on ? `Watchlist: rimossa ${id}` : `Watchlist: aggiunta ${id}`);
      toast(on ? 'Rimossa dalla watchlist' : 'Aggiunta alla watchlist 👀');
      render();
    } catch (e) { if (e.message !== 'no token') toast(e.message); b.disabled = false; }
  }));
};

// ---------------- Grafico prezzi della carta (date sull'asse X, prezzo sull'asse Y) ----------------
const DAY = 864e5;
const isoAdd = (iso, d) => new Date(Date.parse(iso) + d * DAY).toISOString().slice(0, 10);
function buildPriceSeries({ p, dates, ref }, foil) {
  const [low, trend, , a1, a7, a30, lowF, trendF, a1F, a7F] = p.v;
  const hist = (arr) => dates.map((d, i) => [d, arr?.[i] ?? null]).filter((x) => x[1] != null);
  const series = [];
  const mainHist = hist(foil ? p.hf : p.hl);
  series.push({ name: foil ? 'Foil · minimo in vendita' : 'Minimo in vendita', color: foil ? '#b9a4ff' : '#ff8a3d', area: true, points: mainHist.length ? mainHist : [[ref, foil ? lowF : low]].filter((x) => x[1] != null) });
  if (!foil) { const th = hist(p.ht); if (th.length) series.push({ name: 'Tendenza', color: '#7aa7ff', points: th }); }
  // Finché lo storico è corto, l'andamento si ricava dalle medie di vendita di Cardmarket (30, 7, 1 giorno)
  if (mainHist.length < 7) {
    const est = (foil ? [[isoAdd(ref, -4), a7F], [isoAdd(ref, -1), a1F], [ref, trendF]] : [[isoAdd(ref, -15), a30], [isoAdd(ref, -4), a7], [isoAdd(ref, -1), a1], [ref, trend]]).filter((x) => x[1] != null);
    if (est.length >= 2) series.push({ name: 'Media vendite (stima)', color: '#34d399', dashed: true, points: est });
  }
  return series;
}
function drawPriceChart(wrap, legend, series, period, ref) {
  const from = period ? isoAdd(ref, -period) : null;
  const S = series.map((x) => ({ ...x, points: x.points.filter((pt) => !from || pt[0] >= from) })).filter((x) => x.points.length);
  const all = S.flatMap((x) => x.points);
  if (!all.length) { wrap.innerHTML = '<p class="note" style="padding:20px">Nessun prezzo disponibile per questo periodo.</p>'; legend.innerHTML = ''; return; }
  const W = 340, H = 210, L = 46, R = 14, T = 14, B = 28;
  const t = (d) => Date.parse(d);
  let x0 = Math.min(...all.map((pt) => t(pt[0]))), x1 = Math.max(...all.map((pt) => t(pt[0])));
  if (period) x0 = Math.min(x0, t(from)); if (x1 - x0 < 2 * DAY) x0 = x1 - 2 * DAY;
  let y0 = Math.min(...all.map((pt) => pt[1])), y1 = Math.max(...all.map((pt) => pt[1]));
  const pad = (y1 - y0) * 0.12 || y1 * 0.1 || 1; y0 = Math.max(0, y0 - pad); y1 += pad;
  const X = (d) => L + ((t(d) - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const money = (v) => (v >= 100 ? Math.round(v) + ' €' : v.toFixed(2).replace('.', ',') + ' €');
  let g = '<defs>' + S.map((x, i) => `<linearGradient id="pcg${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${x.color}" stop-opacity=".35"/><stop offset="1" stop-color="${x.color}" stop-opacity="0"/></linearGradient>`).join('') + '</defs>';
  for (let k = 0; k <= 4; k++) { const v = y0 + ((y1 - y0) * k) / 4, yy = Y(v); g += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#262b35" stroke-width="1"/><text x="${L - 6}" y="${yy + 3.5}" fill="#8b93a3" font-size="10" text-anchor="end" stroke="none">${money(v)}</text>`; }
  const ticks = 4;
  for (let k = 0; k <= ticks; k++) { const tt = x0 + ((x1 - x0) * k) / ticks, d = new Date(tt); const lab = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`; const xx = L + (k / ticks) * (W - L - R); g += `<text x="${xx}" y="${H - 8}" fill="#8b93a3" font-size="10" text-anchor="${k === 0 ? 'start' : k === ticks ? 'end' : 'middle'}" stroke="none">${lab}</text>`; }
  S.forEach((x, i) => {
    const pts = [...x.points].sort((a, b) => t(a[0]) - t(b[0]));
    const d = pts.map((pt, j) => `${j ? 'L' : 'M'}${X(pt[0]).toFixed(1)},${Y(pt[1]).toFixed(1)}`).join('');
    if (x.area && pts.length > 1) g += `<path d="${d}L${X(pts[pts.length - 1][0]).toFixed(1)},${H - B}L${X(pts[0][0]).toFixed(1)},${H - B}Z" fill="url(#pcg${i})" stroke="none"/>`;
    g += `<path d="${d}" stroke="${x.color}" stroke-width="${x.area ? 2.6 : 2}" fill="none" ${x.dashed ? 'stroke-dasharray="5 4"' : ''}/>`;
    if (pts.length <= 31) pts.forEach((pt) => { g += `<circle cx="${X(pt[0])}" cy="${Y(pt[1])}" r="${x.area ? 3.2 : 2.4}" fill="${x.color}" stroke="#171a21" stroke-width="1.5"/>`; });
  });
  g += `<line id="pcCross" x1="0" x2="0" y1="${T}" y2="${H - B}" stroke="#ffffff55" stroke-width="1" visibility="hidden"/>`;
  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" id="pcSvg">${g}</svg><div class="pc-tip" id="pcTip" hidden></div>`;
  legend.innerHTML = S.map((x) => `<span><i style="background:${x.color}${x.dashed ? ';opacity:.7' : ''}"></i>${x.name}</span>`).join('');
  // tocco / mouse: mostra data e prezzi del punto più vicino
  const svg = wrap.querySelector('#pcSvg'), tip = wrap.querySelector('#pcTip'), cross = wrap.querySelector('#pcCross');
  const dates = [...new Set(all.map((pt) => pt[0]))].sort();
  const show = (clientX) => {
    const r = svg.getBoundingClientRect(), vx = ((clientX - r.left) / r.width) * W;
    let best = dates[0]; for (const d of dates) if (Math.abs(X(d) - vx) < Math.abs(X(best) - vx)) best = d;
    const rows = S.map((x) => { const pt = x.points.find((q) => q[0] === best); return pt ? `<div><i style="background:${x.color}"></i>${x.name.replace(' (stima)', '')}: <b>${eur(pt[1])}</b></div>` : ''; }).join('');
    cross.setAttribute('x1', X(best)); cross.setAttribute('x2', X(best)); cross.setAttribute('visibility', 'visible');
    tip.innerHTML = `<div class="muted" style="font-size:11.5px">${new Date(best).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })}</div>${rows}`;
    tip.hidden = false;
    const px = (X(best) / W) * r.width; tip.style.left = Math.min(Math.max(px - tip.offsetWidth / 2, 0), r.width - tip.offsetWidth) + 'px';
  };
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', (e) => show(e.clientX));
  svg.addEventListener('pointerdown', (e) => show(e.clientX));
  svg.addEventListener('pointerleave', hide);
}
function initPriceChart(data) {
  const wrap = $('#pcWrap'), legend = $('#pcLegend'); if (!wrap) return;
  let period = 30, foil = false;
  const redraw = () => drawPriceChart(wrap, legend, buildPriceSeries(data, foil), period, data.ref);
  $('#pcPeriod').addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (k == null) return; period = +k; ev.currentTarget.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); redraw(); });
  $('#pcFoil')?.addEventListener('change', (ev) => { foil = ev.target.checked; redraw(); });
  redraw();
}

// ---- Espansioni ----
let expState = { q: '', sort: 'recent' };
const EXP_SORTS = [['recent', 'Data di uscita ↓ (più recenti prima)'], ['old', 'Data di uscita ↑ (meno recenti prima)'], ['avg', 'Valore medio ↓ (decrescente)'], ['avgAsc', 'Valore medio ↑ (crescente)'], ['low', 'Valore minimo ↓ (decrescente)'], ['lowAsc', 'Valore minimo ↑ (crescente)'], ['az', 'Nome A–Z'], ['up', 'In salita oggi'], ['down', 'In discesa oggi']];
routes.espansioni = async () => {
  const { list } = await expansions();
  if (!list.length) return '<div class="empty"><b>Nessun dato ancora</b>Le espansioni compaiono dopo la prima scansione giornaliera.</div>';
  return `<div class="searchbar"><input type="search" id="eq" placeholder="Filtra espansioni…" value="${esc(expState.q)}">
    <div class="seg" id="equick" style="margin-top:8px">${[['date', 'Uscita'], ['value', 'Valore']].map(([k, l]) => `<button data-k="${k}" class="${(k === 'date' ? ['recent', 'old'] : ['avg', 'avgAsc', 'low', 'lowAsc']).includes(expState.sort) ? 'on' : ''}">${l} <span class="dir">${(k === 'date' ? expState.sort === 'old' : ['avgAsc', 'lowAsc'].includes(expState.sort)) ? '↑' : '↓'}</span></button>`).join('')}</div>
    <div style="display:flex;gap:8px;align-items:center;margin-top:8px"><label class="lbl" style="margin:0;white-space:nowrap">Ordina per</label>
      <select id="esort">${EXP_SORTS.map(([k, l]) => `<option value="${k}" ${expState.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>
    <p class="note">Valore minimo = somma dei prezzi minimi in vendita di tutte le carte del set · valore medio = somma dei prezzi medi di vendita.</p>
    <div class="list" id="elist"></div>`;
};
routes.espansioni.title = 'Espansioni';
routes.espansioni.after = async () => {
  const { list } = await expansions();
  if (!list.length) return;
  const draw = () => {
    const q = expState.q.toLowerCase(), s = expState.sort;
    let l = list.filter((e) => !q || e.name.toLowerCase().includes(q) || (e.code || '').toLowerCase() === q);
    const rel = (e) => e.release || '';
    const avg = (e) => e.valueAvg ?? e.value ?? 0, low = (e) => e.valueLow ?? 0;
    l = [...l].sort((a, b) => s === 'old' ? (rel(a) || '9999').localeCompare(rel(b) || '9999') : s === 'az' ? a.name.localeCompare(b.name) : s === 'avg' ? avg(b) - avg(a) : s === 'avgAsc' ? avg(a) - avg(b) : s === 'low' ? low(b) - low(a) : s === 'lowAsc' ? low(a) - low(b)
      : s === 'up' ? (b.ch1 ?? -1e9) - (a.ch1 ?? -1e9) : s === 'down' ? (a.ch1 ?? 1e9) - (b.ch1 ?? 1e9) : rel(b).localeCompare(rel(a)));
    $('#elist').innerHTML = l.slice(0, 300).map((e) => `<a class="row" href="#exp/${e.id}">
      <span class="seticon-big">${setIcon(e.code)}</span>
      <div class="grow"><div class="name">${esc(e.name)}</div><div class="sub">${e.code ? esc(e.code) + ' · ' : ''}${e.release ? new Date(e.release).toLocaleDateString('it-IT', { month: 'short', year: 'numeric' }) + ' · ' : ''}${e.cards} carte</div></div>
      <div class="end" style="min-width:96px"><div class="sub">min <b class="price" style="color:var(--text)">${eur(e.valueLow)}</b></div><div class="sub">medio <b class="price" style="color:var(--text)">${eur(e.valueAvg ?? e.value)}</b></div>${e.ch1 ? `<div class="sub ${e.ch1 > 0 ? 'up' : 'down'}">${pct(e.ch1)}</div>` : ''}</div></a>`).join('') || '<div class="empty">Nessuna espansione</div>';
  };
  $('#eq').addEventListener('input', (ev) => { expState.q = ev.target.value; draw(); });
  const syncQuick = () => {
    $('#esort').value = expState.sort;
    view.querySelectorAll('#equick button').forEach((b) => {
      const isDate = b.dataset.k === 'date';
      const on = isDate ? ['recent', 'old'].includes(expState.sort) : ['avg', 'avgAsc', 'low', 'lowAsc'].includes(expState.sort);
      b.classList.toggle('on', on);
      b.querySelector('.dir').textContent = (isDate ? expState.sort === 'old' : ['avgAsc', 'lowAsc'].includes(expState.sort)) ? '↑' : '↓';
    });
  };
  $('#esort').addEventListener('change', (ev) => { expState.sort = ev.target.value; syncQuick(); draw(); });
  // tocco su "Uscita" o "Valore": la prima volta lo seleziona, la seconda inverte l'ordine (↓ / ↑)
  $('#equick').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    const cur = expState.sort;
    if (b.dataset.k === 'date') expState.sort = cur === 'recent' ? 'old' : 'recent';
    else expState.sort = cur === 'avg' ? 'avgAsc' : cur === 'avgAsc' ? 'avg' : cur === 'low' ? 'lowAsc' : cur === 'lowAsc' ? 'low' : 'avg';
    syncQuick(); draw();
  });
  draw();
};

let expCardState = { sort: 'low', q: '', foil: false, limit: 150 };
routes.exp = async (idStr) => {
  const id = +idStr;
  const [{ list, dates }, data] = await Promise.all([expansions(), siteJSON(`exp/${id}.json`)]);
  const e = list.find((x) => x.id === id) || { name: data.name, code: data.code, histLow: [], histAvg: [] };
  $('#title').innerHTML = `${setIcon(e.code)}${esc(e.name)}`;
  expCardState = { ...expCardState, q: '', limit: 150 };
  return `<div class="grid">
      <div class="stat"><div class="k">${setIcon(e.code)}Valore minimo</div><div class="v">${eur(e.valueLow)}</div></div>
      <div class="stat"><div class="k">${setIcon(e.code)}Valore medio</div><div class="v">${eur(e.valueAvg ?? e.value)}</div></div>
      <div class="stat"><div class="k">Uscita</div><div class="v" style="font-size:15px">${e.release ? new Date(e.release).toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' }) : '–'}</div></div>
      <div class="stat"><div class="k">Variazione oggi</div><div class="v ${e.ch1 > 0 ? 'up' : e.ch1 < 0 ? 'down' : ''}">${e.ch1 == null ? '–' : pct(e.ch1)}</div></div>
    </div>
    ${e.top ? `<a class="panel" href="#card/${e.top.id}" style="display:block;padding:10px 12px;margin-top:8px"><span class="muted" style="font-size:12px">Rialzo maggiore di oggi</span><div><b>${esc(e.top.name)}</b> <span class="up">${signEur(e.top.riseEur)}</span></div></a>` : ''}
    <h2><span>${setIcon(e.code)}Andamento del set</span></h2>
    <div class="panel chart">${lineChart([{ name: 'Valore medio', color: '#7aa7ff', values: e.histAvg || e.hist || [] }, { name: 'Valore minimo', color: '#ff8a3d', values: e.histLow || [] }], dates)}</div>
    <h2><span>${setIcon(e.code)}Carte</span> <small>${data.cards.length}</small></h2>
    <div class="searchbar"><input type="search" id="cq" placeholder="Filtra carte…">
    <div class="seg" style="margin-top:8px" id="csort">${[['low', 'Prezzo'], ['rise', 'Rialzo €'], ['pct', 'Rialzo %'], ['name', 'Nome']].map(([k, l]) => `<button data-k="${k}" class="${expCardState.sort === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <label class="check" style="margin-top:8px;font-size:13px"><input type="checkbox" id="cfoil" ${expCardState.foil ? 'checked' : ''}> Mostra prezzi foil</label></div>
    <div class="list" id="clist"></div>`;
};
routes.exp.back = true; routes.exp.tab = 'espansioni';
// Miniature delle carte di un set (Scryfall, per id Cardmarket)
async function setThumbs(code) {
  return cached(`thumbs:${code}`, async () => {
    const map = {};
    let url = `https://api.scryfall.com/cards/search?q=${encodeURIComponent(`e:${code} game:paper`)}&unique=prints&include_extras=true&include_variations=true`;
    for (let page = 0; url && page < 8; page++) {
      const r = await fetch(url); if (!r.ok) break;
      const j = await r.json();
      for (const c of j.data || []) if (c.cardmarket_id) { const im = cardImg(c); map[c.cardmarket_id] = { s: im.small, l: im.large || im.normal, n: c.collector_number, v: versionLabel(c) }; }
      url = j.has_more ? j.next_page : null;
    }
    return map;
  }, 3600e3);
}
routes.exp.after = async (idStr) => {
  const data = await siteJSON(`exp/${+idStr}.json`);
  let thumbs = {};
  const draw = () => {
    const q = expCardState.q.toLowerCase(), f = expCardState.foil;
    const key = { low: (r) => (f ? r[7] : r[2]) ?? -1, rise: (r) => r[9] ?? -1e9, pct: (r) => r[10] ?? -1e9 }[expCardState.sort];
    let l = data.cards.filter((r) => !q || r[1].toLowerCase().includes(q));
    l = expCardState.sort === 'name' ? [...l].sort((a, b) => a[1].localeCompare(b[1])) : [...l].sort((a, b) => key(b) - key(a));
    $('#clist').innerHTML = l.slice(0, expCardState.limit).map((r) => {
      const t = thumbs[r[0]];
      const img = t?.s ? `<img class="thumb" src="${esc(t.s)}" loading="lazy" alt="" ${zoomAttrs(t.l || t.s, { name: r[1], setName: data.name, number: t.n, version: t.v })}>` : '<div class="thumb"></div>';
      return `<a class="row" href="#card/${r[0]}">${img}
      <div class="grow"><div class="name">${esc(r[1])}</div><div class="sub">${t?.v ? esc(t.v) + ' · ' : ''}medio ${eur(f ? r[8] : (r[11] ?? r[3]))}</div></div>
      <div class="end"><div class="price">${eur(f ? r[7] : r[2])}</div><div class="sub ${r[9] > 0 ? 'up' : r[9] < 0 ? 'down' : ''}">${!f && r[9] ? signEur(r[9]) : 'minimo'}</div></div></a>`;
    }).join('') + (l.length > expCardState.limit ? `<a class="more" id="cmore">Mostra altre ${Math.min(150, l.length - expCardState.limit)}</a>` : '');
    const more = $('#cmore'); if (more) more.onclick = () => { expCardState.limit += 150; draw(); };
  };
  $('#cq').addEventListener('input', (ev) => { expCardState.q = ev.target.value; draw(); });
  $('#cfoil').addEventListener('change', (ev) => { expCardState.foil = ev.target.checked; draw(); });
  $('#csort').addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (!k) return; expCardState.sort = k; ev.currentTarget.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); draw(); });
  draw();
  if (data.code) { thumbs = await setThumbs(data.code); if (location.hash === `#exp/${idStr}`) draw(); }
};

// ---- Watchlist ----
routes.watchlist = async () => {
  const [wl, ws, cfg, status, m] = await Promise.all([state('data/watchlist.json'), state('data/watch_state.json'), state('config.json'), state('data/status.json'), meta()]);
  const list = wl || [], max = cfg?.watchlist?.maxCards ?? 30;
  const live = cfg?.watchlist?.liveChecks ?? false;
  const w = cfg?.watchlist || {};
  const st = status?.watchlist;
  let html = `<div class="panel" style="padding:12px 14px">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
      <div><b style="font-size:20px">${list.length}</b><span class="muted"> / ${max} carte</span>
      <div class="muted" style="font-size:12.5px">${live ? `Controllo automatico ogni 4 ore · ultimo ${st ? timeAgo(st.ts) : 'mai'}` : `Prezzi aggiornati ogni notte · ultimo ${m?.generatedAt ? timeAgo(m.generatedAt) : '–'}`}</div></div>
      ${live ? '<button class="btn small primary" id="runNow">Controlla ora</button>' : ''}
    </div>
    <div class="muted" style="font-size:12.5px;margin-top:8px">${live ? `Filtri: ${(w.languages || [1, 5]).map((l) => LANGS[l] || l).join(', ')} · da ${CONDS[w.minCondition ?? 2]} · ` : ''}Avviso da ${thrLabel(thr(cfg))}${live ? ' in 24 ore' : ' rispetto al giorno prima'}</div>
    ${live && st?.blocked ? '<div style="color:#fca5a5;font-size:13px;margin-top:8px">⚠️ L\'ultimo controllo è stato bloccato da Cardmarket.</div>' : ''}
  </div>`;
  if (!list.length) return html + '<div class="empty"><b>Watchlist vuota</b>Cerca una carta e tocca “+ Watchlist” per tenerla sotto controllo: la trovi qui con prezzo e andamento, e i suoi avvisi sono segnati con l\'etichetta Watchlist.<br><br><a class="btn primary" href="#cerca">Cerca una carta</a></div>';
  // dati giornalieri ufficiali di ogni carta
  const daily = {};
  await Promise.all(list.map(async (it) => { daily[it.id] = await productData(it.id); }));
  html += `<div class="list" style="margin-top:12px">${list.map((it) => {
    const key = `${it.id}${it.foil ? 'f' : ''}`, s = (ws || {})[key] || {};
    const p = daily[it.id];
    let price, delta = null, spark = [], sub;
    if (live && s.checks?.length) {
      const checks = s.checks, dayAgo = Date.now() - 864e5;
      const prior = checks.filter((c) => Date.parse(c[0]) > dayAgo && c[1] != null).slice(0, -1).map((c) => c[1]);
      price = s.last; delta = s.last != null && prior.length ? Math.round((s.last - Math.min(...prior)) * 100) / 100 : null;
      spark = checks.slice(-24).map((c) => c[1]);
      sub = `${fmtTime(s.lastTs)} · ${timeAgo(s.lastTs)}${s.available != null ? ` · ${s.available} copie` : ''}`;
    } else {
      const hist = (it.foil ? p?.hf : p?.hl) || [];
      price = it.foil ? p?.v?.[6] : p?.v?.[0];
      const vals = hist.filter((x) => x != null);
      if (vals.length >= 2) delta = Math.round((vals[vals.length - 1] - vals[vals.length - 2]) * 100) / 100;
      spark = hist.slice(-14);
      sub = p ? `tendenza ${eur(it.foil ? p.v[7] : p.v[1])}` : 'dati in arrivo con la prossima scansione';
    }
    return `<div class="row"><a href="#card/${it.id}" style="display:contents">
      ${it.image ? `<img class="thumb" src="${esc(it.image)}" loading="lazy" alt="" ${zoomAttrs(it.imageLarge || it.image, it)}>` : '<div class="thumb"></div>'}
      <div class="grow"><div class="name">${esc(it.name)}${it.foil ? '<span class="badge foil">Foil</span>' : ''}</div>
        <div class="sub">${setIcon(it.set) || (p ? iconFor(p) : '')}${sub}</div>${spark.filter((x) => x != null).length > 1 ? `<div style="margin-top:3px">${sparkline(spark, 'var(--accent)', 110, 22)}</div>` : ''}</div>
      <div class="end"><div class="price">${eur(price)}</div><div class="sub ${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${delta ? signEur(delta) + (live ? ' 24h' : ' ieri') : ''}</div></div></a>
      ${cmBtn(it.cmLink || s.url || cmUrl(it.id), true)}<button class="xbtn" data-rm="${key}" aria-label="Rimuovi">✕</button></div>`;
  }).join('')}</div>
  <p class="note">${live ? 'Il controllo legge le inserzioni vere sulla pagina della carta, con i filtri sopra.' : 'Prezzo minimo in vendita dal file ufficiale di Cardmarket, aggiornato ogni notte. Gli avvisi di queste carte sono segnati con l\'etichetta Watchlist.'}</p>`;
  return html;
};
routes.watchlist.title = 'Watchlist';
routes.watchlist.after = () => {
  $('#runNow')?.addEventListener('click', async (ev) => {
    if (!hasToken()) return toast('Collega prima GitHub nelle impostazioni ⚙️');
    ev.target.disabled = true;
    try { await runWorkflow('watchlist.yml'); toast('Controllo avviato: risultati tra qualche minuto'); } catch (e) { toast(e.message); ev.target.disabled = false; }
  });
  view.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await writeState('data/watchlist.json', (l) => (l || []).filter((w) => `${w.id}${w.foil ? 'f' : ''}` !== b.dataset.rm), 'Watchlist: rimossa carta');
      toast('Rimossa'); render();
    } catch (e) { if (e.message !== 'no token') toast(e.message); b.disabled = false; }
  }));
};

// ---- Notifiche / Avvisi ----
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const urlB64ToUint8 = (b64) => { const p = '='.repeat((4 - (b64.length % 4)) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
const toB64Url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

routes.notifiche = async () => {
  const [alerts, cfg] = await Promise.all([state('data/alerts.json'), state('config.json')]);
  if (alerts?.[0]) { S.seen = alerts[0].ts; $('#alertDot').hidden = true; }
  let sub = null;
  try { sub = await (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription(); } catch {}
  let push;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    push = /iPhone|iPad/.test(navigator.userAgent) && !isStandalone()
      ? 'Per ricevere le notifiche su iPhone: dal browser (Safari o Chrome) tocca <b>Condividi → Aggiungi alla schermata Home</b>, poi apri Spike Radar dall\'icona e torna qui.'
      : /Android/.test(navigator.userAgent) ? 'Apri l\'app con <b>Chrome</b> per ricevere le notifiche.' : 'Questo browser non supporta le notifiche push.';
  } else if (!cfg?.vapidPublicKey) {
    push = 'Prima genera le chiavi delle notifiche nelle <a href="#impostazioni" style="color:var(--accent)">impostazioni</a>.';
  } else if (sub) {
    push = `<span class="status-dot"></span>Notifiche attive su questo dispositivo. <div class="btn-row" style="margin-top:10px"><button class="btn small" id="testPush">Invia notifica di prova</button><button class="btn small" id="offPush">Disattiva</button></div>`;
  } else {
    push = 'Ricevi una notifica appena una carta schizza di prezzo.<div style="margin-top:10px"><button class="btn primary block" id="onPush">Attiva notifiche</button></div>';
  }
  const list = (alerts || []).filter(filterAlert(homeFilter));
  const groups = {};
  for (const a of list) (groups[a.ts.slice(0, 10)] ||= []).push(a);
  return `<div class="panel" style="padding:12px 14px">${push}</div>${filterChips(homeFilter)}
    ${list.length ? Object.entries(groups).map(([d, arr]) => `<h2>${fmtDate(d)} <small>${arr.length}</small></h2><div class="list">${arr.map(spikeRow).join('')}</div>`).join('')
      : '<div class="empty"><b>Ancora nessun avviso</b>Qui trovi lo storico di tutte le impennate notificate.</div>'}`;
};
routes.notifiche.title = 'Avvisi';
routes.notifiche.after = () => {
  $('#aFilter').addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (!k) return; homeFilter = k; render(); });
  $('#onPush')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try {
      if (!hasToken()) throw new Error('Collega prima GitHub nelle impostazioni ⚙️');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('Permesso notifiche negato');
      const cfg = await state('config.json');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(cfg.vapidPublicKey) });
      const j = sub.toJSON();
      await writeState('data/push.json', (l) => [...(l || []).filter((s) => s.endpoint !== j.endpoint), j], 'Notifiche: nuovo dispositivo');
      toast('Notifiche attivate ✅'); render();
    } catch (e) { toast(e.message, 4000); ev.target.disabled = false; }
  });
  $('#offPush')?.addEventListener('click', async () => {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { const ep = sub.endpoint; await sub.unsubscribe(); try { await writeState('data/push.json', (l) => (l || []).filter((s) => s.endpoint !== ep), 'Notifiche: dispositivo rimosso'); } catch {} }
    toast('Notifiche disattivate'); render();
  });
  $('#testPush')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try { await runWorkflow('test-push.yml'); toast('Notifica di prova in arrivo (1–2 minuti)'); } catch (e) { toast(e.message); ev.target.disabled = false; }
  });
};

// ---- Impostazioni ----
// Editor di soglia riutilizzabile (rialzi e ribassi)
function thresholdEditor(key, t) {
  const down = key === 'drops', v = down ? 'scende' : 'sale', w = down ? 'Calo' : 'Aumento';
  return `<div><label class="lbl">Avvisami quando una carta ${v} di…</label>
      <div class="seg" id="${key}-mode">${[['pct', 'Percentuale'], ['eur', 'Euro'], ['both', 'Entrambe'], ['bands', 'Per fascia']].map(([k, l]) => `<button data-k="${k}" class="${t.mode === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div data-show-${key}="pct both"><label class="lbl">${w} minimo in %</label>
      <div class="btn-row" style="margin-bottom:6px">${(down ? [20, 30, 40, 50] : [50, 100, 200, 300]).map((x) => `<button class="btn small" data-set="${key}-pct" data-v="${x}">${x}%</button>`).join('')}</div>
      <input type="number" id="${key}-pct" inputmode="numeric" value="${t.pct}"></div>
    <div data-show-${key}="eur both"><label class="lbl">${w} minimo in €</label>
      <div class="btn-row" style="margin-bottom:6px">${[2, 3, 5, 10, 15].map((x) => `<button class="btn small" data-set="${key}-eur" data-v="${x}">${x} €</button>`).join('')}</div>
      <input type="number" id="${key}-eur" inputmode="decimal" value="${t.eur}"></div>
    <div data-show-${key}="pct"><label class="lbl">…e comunque almeno (€) — evita gli avvisi su carte da pochi centesimi</label>
      <input type="number" id="${key}-floor" inputmode="decimal" value="${t.floor}"></div>
    <div data-show-${key}="bands"><label class="lbl">Fasce in base al prezzo di partenza della carta. Le carte fuori da tutte le fasce vengono ignorate.</label>
      <div id="${key}-bands" style="display:grid;gap:8px"></div>
      <button class="btn small" id="${key}-add" style="margin-top:8px">+ Aggiungi fascia</button></div>
    <div id="${key}-preview" class="panel" style="padding:10px 12px;background:var(--panel-2);font-size:13px"></div>`;
}
function bindThreshold(key, t0) {
  const down = key === 'drops', dir = down ? -1 : 1;
  let mode = t0.mode, bands = JSON.parse(JSON.stringify(t0.bands));
  const q = (id) => $(`#${key}-${id}`);
  const num = (v) => (v === '' || v == null ? null : Math.max(0, +String(v).replace(',', '.')));
  const read = () => ({ mode, minPct: Math.max(0, +q('pct').value || 0), minEur: Math.max(0, +q('eur').value || 0), pctFloorEur: Math.max(0, +q('floor').value || 0),
    bands: [...bands].filter((b) => b.value > 0).sort((a, b) => (a.min ?? 0) - (b.min ?? 0)) });
  const preview = () => {
    view.querySelectorAll(`[data-show-${key}]`).forEach((el) => (el.hidden = !el.getAttribute(`data-show-${key}`).split(' ').includes(mode)));
    const a = read(), t = { mode, pct: a.minPct, eur: a.minEur, floor: a.pctFloorEur, bands: a.bands };
    const ex = down ? [[0.8, 0.3], [6, 2], [12, 8], [40, 25], [120, 80], [300, 270]] : [[0.05, 0.2], [1.5, 15], [8, 14], [40, 70], [120, 190], [300, 305]];
    q('preview').innerHTML = '<b>Esempi con questa soglia</b>' + ex.map(([f, to]) => { const ok = passes(f, to, t, dir); const pc = Math.round(((to - f) / f) * 100);
      return `<div style="display:flex;justify-content:space-between;margin-top:4px"><span>${eur(f)} → ${eur(to)} <span class="muted">(${pc > 0 ? '+' : ''}${pc}%)</span></span><span class="${ok ? (down ? 'down' : 'up') : 'muted'}">${ok ? '🔔 avviso' : 'ignorata'}</span></div>`; }).join('');
  };
  const drawBands = () => {
    q('bands').innerHTML = bands.map((b, i) => `<div class="panel" style="padding:10px;background:var(--panel-2)">
      <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:8px;align-items:end">
        <div><label class="lbl">Da €</label><input type="number" inputmode="decimal" data-b="${i}" data-f="min" value="${b.min ?? 0}"></div>
        <div><label class="lbl">A € (vuoto = oltre)</label><input type="number" inputmode="decimal" data-b="${i}" data-f="max" value="${b.max ?? ''}"></div>
        <button class="xbtn" data-del="${i}" aria-label="Elimina fascia">✕</button></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
        <div><label class="lbl">Avviso se ${down ? 'scende' : 'sale'} di</label><select data-b="${i}" data-f="type"><option value="eur" ${b.type === 'eur' ? 'selected' : ''}>In euro</option><option value="pct" ${b.type === 'pct' ? 'selected' : ''}>In %</option></select></div>
        <div><label class="lbl">${down ? 'Calo' : 'Aumento'} ${b.type === 'pct' ? '%' : '€'}</label><input type="number" inputmode="decimal" data-b="${i}" data-f="value" value="${b.value}"></div></div></div>`).join('');
    q('bands').querySelectorAll('[data-b]').forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => {
      const b = bands[+el.dataset.b], f = el.dataset.f;
      b[f] = f === 'type' ? el.value : num(el.value) ?? (f === 'max' ? null : 0);
      if (f === 'type') drawBands();
      preview();
    }));
    q('bands').querySelectorAll('[data-del]').forEach((el) => el.addEventListener('click', () => { bands.splice(+el.dataset.del, 1); drawBands(); preview(); }));
  };
  q('add').addEventListener('click', () => { const last = bands[bands.length - 1]; bands.push({ min: last?.max ?? 0, max: null, type: 'pct', value: down ? 30 : 50 }); drawBands(); preview(); });
  q('mode').addEventListener('click', (ev) => { const k = ev.target.dataset.k; if (!k) return; mode = k; ev.currentTarget.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.k === k)); preview(); });
  view.querySelectorAll(`[data-set^="${key}-"]`).forEach((b) => b.addEventListener('click', () => { $('#' + b.dataset.set).value = b.dataset.v; preview(); }));
  ['pct', 'eur', 'floor'].forEach((id) => q(id).addEventListener('input', preview));
  drawBands(); preview();
  return read;
}

let cfgCache = null;
routes.impostazioni = async () => {
  const g = S.gh;
  const cfg = hasToken() ? (await readState('config.json')).json || {} : null;
  cfgCache = cfg;
  const d = cfg?.daily || {}, w = cfg?.watchlist || {}, b = cfg?.bans || {};
  const banFormats = b.formats || Object.keys(FORMATS);
  return `${!hasToken() ? '<button class="btn primary block" id="setupTop" style="margin-bottom:6px">Configurazione guidata passo per passo</button>' : ''}<h2>Collegamento GitHub</h2>
  <div class="panel form">
    <div><label class="lbl">Utente GitHub</label><input type="text" id="gOwner" value="${esc(g.owner)}" autocapitalize="off"></div>
    <div><label class="lbl">Nome repository</label><input type="text" id="gRepo" value="${esc(g.repo)}" autocapitalize="off"></div>
    <div><label class="lbl">Token di accesso</label><input type="password" id="gToken" value="${esc(g.token)}" placeholder="github_pat_…" autocapitalize="off"></div>
    <button class="btn primary" id="saveGh">Salva e verifica</button>
    <p class="note" style="margin:0">Il token resta solo su questo dispositivo. Serve per salvare watchlist, soglie e notifiche.</p>
  </div>
  ${cfg ? `<h2>🧹 Filtro anti-troll</h2>
  <div class="panel form">
    <label class="check"><input type="checkbox" id="trollOn" ${(cfg.troll?.enabled ?? true) ? 'checked' : ''}> Ignora le inserzioni a prezzi assurdi</label>
    <div id="trollBox" style="display:grid;gap:12px">
      <div><label class="lbl">Troll se il prezzo diventa più di … volte la tendenza</label>
        <div class="btn-row" style="margin-bottom:6px">${[10, 20, 50].map((x) => `<button class="btn small" data-tset="trollRatio" data-v="${x}">×${x}</button>`).join('')}</div>
        <input type="number" id="trollRatio" inputmode="numeric" value="${cfg.troll?.maxRatio ?? 20}"></div>
      <div><label class="lbl">…oppure se la differenza supera (€)</label>
        <div class="btn-row" style="margin-bottom:6px">${[500, 1000, 2000].map((x) => `<button class="btn small" data-tset="trollDiff" data-v="${x}">${x} €</button>`).join('')}</div>
        <input type="number" id="trollDiff" inputmode="numeric" value="${cfg.troll?.maxDiffEur ?? 1000}"></div>
    </div>
    <p class="note" style="margin:0">Esempio: tendenza 3 € e una sola copia a 15.000 € → ignorata. Se però anche le <b>vendite</b> salgono al nuovo prezzo (o in watchlist più venditori lo chiedono), è un'impennata vera e l'avviso arriva comunque. 0 = nessun limite.</p>
  </div>
  <h2>📈 Avvisi di rialzo</h2>
  <div class="panel form">
    ${thresholdEditor('alerts', thr(cfg, 'alerts'))}
    <p class="note" style="margin:0">Catalogo: rispetto ai 2 giorni precedenti. Watchlist: rispetto alle ultime 24 ore. In entrambi i casi una copia svenduta e poi venduta non conta come impennata.</p>
  </div>
  <h2>📉 Avvisi di ribasso</h2>
  <div class="panel form">
    <label class="check"><input type="checkbox" id="dropsOn" ${thr(cfg, 'drops').enabled ? 'checked' : ''}> Avvisami anche quando una carta scende</label>
    <div id="dropsBox">${thresholdEditor('drops', thr(cfg, 'drops'))}</div>
    <p class="note" style="margin:0">Per evitare falsi allarmi (una sola copia messa a prezzo stracciato) il calo deve essere confermato: nel catalogo dalla <b>tendenza delle vendite</b> rispetto a 7 giorni prima, oppure dal minimo rimasto basso <b>2 giorni di fila</b>; nella watchlist dal <b>3° prezzo più basso</b> sceso in <b>2 controlli consecutivi</b>.</p>
  </div>
  ${(cfg.watchlist?.liveChecks ?? false) ? `<h2>📦 Copie in esaurimento <small>solo watchlist</small></h2>
  <div class="panel form">
    <label class="check"><input type="checkbox" id="stockOn" ${(cfg.stock?.enabled ?? true) ? 'checked' : ''}> Avvisami quando le copie disponibili crollano</label>
    <div id="stockBox" style="display:grid;gap:12px">
      <div><label class="lbl">Calo minimo delle copie in 24 ore (%)</label>
        <div class="btn-row" style="margin-bottom:6px">${[30, 40, 50, 70].map((x) => `<button class="btn small" data-sset="stockPct" data-v="${x}">${x}%</button>`).join('')}</div>
        <input type="number" id="stockPct" inputmode="numeric" value="${cfg.stock?.minDropPct ?? 40}"></div>
      <div><label class="lbl">Solo se prima c'erano almeno (copie)</label><input type="number" id="stockMin" inputmode="numeric" value="${cfg.stock?.minStart ?? 10}"></div>
      <div id="stockPreview" class="panel" style="padding:10px 12px;background:var(--panel-2);font-size:13px"></div>
    </div>
    <p class="note" style="margin:0">Il file giornaliero di Cardmarket non contiene le quantità: le copie disponibili si leggono dalla pagina della carta, quindi solo per le carte in watchlist.</p>
  </div>` : '<input type="checkbox" id="stockOn" hidden><div id="stockBox" hidden><input id="stockPct" value="40"><input id="stockMin" value="10"><div id="stockPreview"></div></div>'}
  <h2>🚫 Ban e sban</h2>
  <div class="panel form">
    <label class="check"><input type="checkbox" id="bansOn" ${b.enabled ?? true ? 'checked' : ''}> Avvisami quando una carta viene bannata, ristretta o sbannata</label>
    <div id="bansBox"><label class="lbl">Formati da controllare</label>${Object.entries(FORMATS).map(([k, v]) => `<label class="check"><input type="checkbox" class="banF" value="${k}" ${banFormats.includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</div>
  </div>
  <h2>Filtri</h2>
  <div class="panel form">
    ${(cfg.watchlist?.liveChecks ?? false) ? '' : '<div hidden>'}<div><label class="lbl">Watchlist: condizione minima</label><select id="wCond">${Object.entries(CONDS).map(([k, v]) => `<option value="${k}" ${+k === (w.minCondition ?? 2) ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div><label class="lbl">Watchlist: lingue delle inserzioni</label>${Object.entries(LANGS).map(([k, v]) => `<label class="check"><input type="checkbox" class="wLang" value="${k}" ${(w.languages || [1, 5]).includes(+k) ? 'checked' : ''}> ${v}</label>`).join('')}</div>${(cfg.watchlist?.liveChecks ?? false) ? '' : '</div>'}
    <label class="check"><input type="checkbox" id="dFoil" ${d.includeFoil ?? true ? 'checked' : ''}> Controlla anche le versioni foil</label>
  </div>
  <button class="btn primary block" id="saveCfg" style="margin-top:12px">Salva impostazioni avvisi</button>
  <h2>Chiavi notifiche</h2>
  <div class="panel form">
    ${cfg.vapidPublicKey ? '<div><span class="status-dot"></span>Chiavi configurate.</div><details><summary>Rigenera chiavi</summary><p class="note">Se le rigeneri dovrai aggiornare il segreto su GitHub e riattivare le notifiche su ogni dispositivo.</p><button class="btn small" id="genKeys">Rigenera</button></details>'
      : '<p class="note" style="margin:0">Passaggio da fare una volta sola.</p><button class="btn primary" id="genKeys">Genera chiavi notifiche</button>'}
    <div id="keyOut"></div>
  </div>` : ''}
  ${isMobile() ? `<h2>Link a Cardmarket</h2>
  <div class="panel form"><div><label class="lbl">Apri Cardmarket con</label>
    <select id="browserSel"><option value="">Chiedimelo al primo tocco</option>${(isIOS() ? BROWSERS.ios : BROWSERS.android).map(([k, l]) => `<option value="${k}" ${localStorage.getItem('browser') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <p class="note" style="margin:0">"Dentro l'app" apre la pagina nel browser interno: alcuni siti lì possono bloccarsi.</p></div>` : ''}
  <h2>Aiuto</h2>
  <div class="btn-row" style="margin-bottom:10px"><button class="btn" id="setupAgain">Configurazione guidata</button><button class="btn" id="tutAgain">Rivedi il tutorial</button></div>
  <div class="panel" style="padding:12px 14px;font-size:14px">
    <p style="margin:0 0 8px"><b>Catalogo completo</b> — ogni notte vengono analizzate tutte le carte Magic dal file ufficiale di Cardmarket (aggiornato una volta al giorno).</p>
    <p style="margin:0 0 8px"><b>Watchlist</b> — fino a 30 carte da tenere d'occhio, con prezzo e andamento aggiornati ogni notte; i loro avvisi sono segnati con l'etichetta Watchlist.</p>
    <p class="muted" style="margin:0 0 8px;font-size:12px">Versione app: ${APP_VERSION}</p>
    <p style="margin:0"><b>Ban e sban</b> — ogni giorno si confronta l'elenco delle carte bannate e ristrette nei formati scelti.</p>
  </div>`;
};
routes.impostazioni.title = 'Impostazioni'; routes.impostazioni.back = true;
routes.impostazioni.after = () => {
  $('#tutAgain').onclick = showTutorial;
  $('#browserSel')?.addEventListener('change', (ev) => { if (ev.target.value) localStorage.setItem('browser', ev.target.value); else localStorage.removeItem('browser'); toast('Salvato ✅'); });
  $('#setupTop')?.addEventListener('click', () => showSetup(0));
  $('#setupAgain').onclick = () => { W.set({ autoDone: false, finished: false }); showSetup(0); };
  $('#saveGh').onclick = async () => {
    S.gh = { owner: $('#gOwner').value.trim(), repo: $('#gRepo').value.trim(), token: $('#gToken').value.trim() };
    cache.clear();
    try {
      const r = await gh('');
      if (!r.ok) throw new Error('Repository non trovato o token non valido');
      toast('Collegato ✅'); render();
    } catch (e) { toast(e.message, 4000); }
  };
  if (!cfgCache) return;
  const readUp = bindThreshold('alerts', thr(cfgCache, 'alerts'));
  const readDown = bindThreshold('drops', thr(cfgCache, 'drops'));
  const toggle = (chk, box) => { const f = () => ($(box).style.opacity = $(chk).checked ? 1 : 0.4); $(chk).addEventListener('change', f); f(); };
  view.querySelectorAll('[data-tset]').forEach((x) => x.addEventListener('click', () => { $('#' + x.dataset.tset).value = x.dataset.v; }));
  toggle('#trollOn', '#trollBox');
  toggle('#dropsOn', '#dropsBox'); toggle('#bansOn', '#bansBox'); toggle('#stockOn', '#stockBox');
  const stockPreview = () => {
    const pctv = +$('#stockPct').value || 0, min = +$('#stockMin').value || 0;
    const ex = [[8, 2], [40, 30], [40, 18], [250, 140], [250, 60]];
    $('#stockPreview').innerHTML = '<b>Esempi</b>' + ex.map(([f, t]) => { const d = Math.round(((f - t) / f) * 100); const ok = f >= min && d >= pctv;
      return `<div style="display:flex;justify-content:space-between;margin-top:4px"><span>${f} → ${t} copie <span class="muted">(-${d}%)</span></span><span class="${ok ? 'down' : 'muted'}">${ok ? '🔔 avviso' : 'ignorata'}</span></div>`; }).join('');
  };
  view.querySelectorAll('[data-sset]').forEach((b) => b.addEventListener('click', () => { $('#' + b.dataset.sset).value = b.dataset.v; stockPreview(); }));
  ['#stockPct', '#stockMin'].forEach((x) => $(x).addEventListener('input', stockPreview));
  stockPreview();
  $('#saveCfg').addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try {
      await writeState('config.json', (c) => ({
        ...c,
        alerts: readUp(),
        drops: { enabled: $('#dropsOn').checked, ...readDown() },
        troll: { enabled: $('#trollOn').checked, maxRatio: Math.max(0, +$('#trollRatio').value || 0), maxDiffEur: Math.max(0, +$('#trollDiff').value || 0) },
        stock: { enabled: (c.watchlist?.liveChecks ?? false) && $('#stockOn').checked, minDropPct: Math.max(1, +$('#stockPct').value || 40), minStart: Math.max(0, +$('#stockMin').value || 0) },
        bans: { ...(c.bans || {}), enabled: $('#bansOn').checked, formats: [...view.querySelectorAll('.banF:checked')].map((x) => x.value) },
        daily: { ...(c.daily || {}), includeFoil: $('#dFoil').checked },
        watchlist: { ...(c.watchlist || {}), minCondition: +$('#wCond').value, languages: [...view.querySelectorAll('.wLang:checked')].map((x) => +x.value) },
      }), 'Impostazioni avvisi aggiornate');
      toast('Impostazioni salvate ✅');
    } catch (e) { if (e.message !== 'no token') toast(e.message); }
    ev.target.disabled = false;
  });
  $('#genKeys')?.addEventListener('click', async (ev) => {
    ev.target.disabled = true;
    try {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const pub = toB64Url(await crypto.subtle.exportKey('raw', kp.publicKey));
      const priv = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;
      await writeState('config.json', (c) => ({ ...c, vapidPublicKey: pub }), 'Chiave pubblica notifiche');
      $('#keyOut').innerHTML = `<p style="margin:0 0 6px"><b>Ultimo passaggio:</b> copia questa chiave privata e salvala su GitHub in <i>Settings → Secrets and variables → Actions → New repository secret</i> con il nome <b>VAPID_PRIVATE_KEY</b>.</p>
        <code id="privKey">${priv}</code><div class="btn-row" style="margin-top:8px"><button class="btn small" id="copyKey">Copia chiave</button></div>
        <p class="note">Non viene salvata da nessun'altra parte: se la perdi, rigenera le chiavi.</p>`;
      $('#copyKey').onclick = () => navigator.clipboard.writeText(priv).then(() => toast('Copiata'));
    } catch (e) { if (e.message !== 'no token') toast(e.message); ev.target.disabled = false; }
  });
};

// ---------------- Installazione su Android ----------------
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; if (location.hash === '' || location.hash === '#home') render(); });
window.addEventListener('appinstalled', () => { installEvt = null; toast('App installata ✅'); });
const installBanner = () => (installEvt && !isStandalone() ? `<div class="panel" style="padding:12px 14px;margin-top:12px;display:flex;align-items:center;gap:12px">
  <img src="icons/icon-192.png" alt="" style="width:40px;height:40px;border-radius:10px"><div style="flex:1"><b>Installa Spike Radar</b><div class="muted" style="font-size:13px">Icona sulla schermata Home e notifiche</div></div>
  <button class="btn small primary" id="installBtn">Installa</button></div>` : '');
document.addEventListener('click', async (ev) => {
  if (!ev.target.closest('#installBtn') || !installEvt) return;
  installEvt.prompt(); await installEvt.userChoice; installEvt = null; render();
});

// ---------------- Tutorial (prima apertura) ----------------
const ICON = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
const TUT = [
  {
    art: `<img src="icons/icon-192.png" alt="" style="width:110px;height:110px;border-radius:26px;box-shadow:0 14px 40px #ff8a3d33">`,
    title: 'Benvenuto in Spike Radar',
    text: 'Tiene d\'occhio <b>tutte le carte Magic</b> in vendita su Cardmarket e ti avvisa quando il prezzo di una carta <b>schizza in alto</b>, crolla o quando una carta viene bannata.<br><br>Ti mostro come funziona in 2 minuti.',
  },
  {
    art: `<div class="tut-mock">${'<div class="spike" style="padding:10px"><div class="ph" style="width:44px;height:62px;background:linear-gradient(#b8945a,#e8e1d0)"></div><div style="flex:1;text-align:left"><b>Sol Ring</b><div class="muted" style="font-size:12px">Commander Masters · #410 · Borderless</div><div><span class="from">1,50 €</span> → <span class="jump">15,00 €</span><span class="pct">+900%</span></div></div></div>'}</div>`,
    title: 'Le impennate',
    text: 'Ogni notte l\'app controlla <b>il prezzo minimo in vendita</b> di ogni carta e lo confronta con i giorni prima. Se supera la tua soglia, la trovi nella schermata <b>Impennate</b> e ricevi una notifica.<br><br>La <b>tendenza</b> di Cardmarket arriva in ritardo: per questo l\'app guarda le inserzioni, non le vendite.<br><br>Al centro della Home trovi anche <b>i maggiori rialzi della settimana</b>, calcolati sulle vendite reali.',
  },
  {
    art: `<div class="seg" style="width:100%;max-width:330px;pointer-events:none"><button class="on">Tutti</button><button>Rialzi</button><button>Ribassi</button><button>Ban</button></div>`,
    title: 'Rialzi, ribassi e ban',
    text: '<b>Ribassi</b>: segnalati solo se confermati (tendenza in calo o prezzo basso per 2 giorni), così una copia svenduta non fa scattare falsi allarmi.<br><b>Ban</b>: una carta viene bannata o sbannata in un formato.<br><br>Usa i filtri in alto per vedere un tipo alla volta.',
  },
  {
    art: `<div style="display:flex;align-items:center;gap:18px"><div style="width:84px;height:118px;border-radius:7px;background:linear-gradient(#5b7fbf,#e8e1d0);box-shadow:0 10px 30px #000a"></div><span class="cm-btn icon" style="width:52px;height:52px">${GLOBE}</span></div>`,
    title: 'Foto e collegamento rapido',
    text: 'Ogni avviso mostra la <b>foto della stampa esatta</b>, con set, numero e versione (Borderless, Showcase, Etched…). <b>Tocca la foto</b> per ingrandirla.<br><br>Il tasto con il <b>mappamondo</b> apre subito la pagina della carta su Cardmarket. La prima volta ti chiede <b>con quale browser</b> aprirla (Chrome, Safari…): lo ricorda, e puoi cambiarlo da ⚙️ Impostazioni.',
  },
  {
    art: `<div style="display:flex;gap:14px">${[ICON('<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>'), ICON('<rect x="4" y="3" width="12" height="16" rx="2"/><path d="M8 21h10a2 2 0 0 0 2-2V7"/>')].map((i) => `<div class="tut-ic">${i}</div>`).join('')}</div>`,
    title: 'Cerca ed Espansioni',
    text: '<b>Cerca</b> funziona come su Cardmarket: scrivi il nome, <b>in italiano o in inglese</b>, e filtra per espansione, rarità e prezzo. Nella scheda della carta trovi prezzo minimo, tendenza, medie di vendita e un <b>grafico dell\'andamento</b>: tocca un punto per vedere data e prezzo, scegli 7 o 30 giorni o tutto lo storico.<br><br><b>Espansioni</b> elenca i set in ordine di uscita (o alfabetico), con simbolo, <b>valore minimo</b> e <b>valore medio</b>; aprendo un set vedi tutte le sue carte con la miniatura.',
  },
  {
    art: `<div class="tut-ic big">${ICON('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>')}</div>`,
    title: 'La watchlist',
    text: 'Aggiungi fino a <b>30 carte</b> con il tasto <b>+ Watchlist</b> nella scheda della carta. Le ritrovi tutte insieme con prezzo, variazione e andamento, aggiornati <b>ogni notte</b>.<br><br>Quando una di loro supera la tua soglia, l\'avviso arriva con l\'etichetta <b>Watchlist</b>, così la riconosci subito.',
  },
  {
    art: `<div class="tut-mock" style="padding:12px 14px;text-align:left;font-size:13px"><b>Esempi con questa soglia</b><div style="display:flex;justify-content:space-between;margin-top:4px"><span>1,50 € → 15,00 €</span><span class="up">🔔 avviso</span></div><div style="display:flex;justify-content:space-between;margin-top:4px"><span>300,00 € → 305,00 €</span><span class="muted">ignorata</span></div></div>`,
    title: 'Le soglie le decidi tu',
    text: 'In <b>⚙️ Impostazioni</b> scegli quando ricevere un avviso: in <b>percentuale</b>, in <b>euro</b>, con <b>entrambe</b> le condizioni oppure <b>per fascia di prezzo</b> (es. fino a 60 € avviso a +5 €, oltre a +50%).<br><br>Gli esempi sotto ogni soglia ti mostrano subito cosa farebbe scattare l\'avviso. Il <b>filtro anti-troll</b> scarta le inserzioni a prezzi assurdi (es. 3 € → 15.000 €), a meno che le vendite confermino il nuovo prezzo.',
  },
  {
    art: `<div class="tut-ic big">${ICON('<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>')}</div>`,
    title: 'Ora configuriamo l\'app',
    text: 'Le scansioni girano <b>gratis</b> su <b>GitHub</b>, un servizio dove l\'app lavora per te anche quando il telefono è spento. Ti serve solo un account gratuito.<br><br>Ti guido <b>passo per passo</b>, con i link già pronti: ci vogliono circa <b>10 minuti</b>, una volta sola.',
    last: true,
  },
];
function showTutorial() {
  if ($('.tut')) return;
  const box = document.createElement('div');
  box.className = 'tut';
  box.innerHTML = `<button class="tut-skip">Salta</button>
    <div class="tut-track">${TUT.map((t) => `<section class="tut-slide"><div class="tut-art">${t.art}</div><h3>${t.title}</h3><p>${t.text}</p></section>`).join('')}</div>
    <div class="tut-foot"><div class="tut-dots">${TUT.map((_, i) => `<i data-i="${i}"></i>`).join('')}</div>
      <div class="btn-row"><button class="btn tut-cfg" hidden>Più tardi</button><button class="btn primary tut-next">Avanti</button></div></div>`;
  document.body.appendChild(box);
  document.body.style.overflow = 'hidden';
  const track = box.querySelector('.tut-track');
  const idx = () => Math.round(track.scrollLeft / track.clientWidth);
  const update = () => {
    const i = idx(), last = i === TUT.length - 1;
    box.querySelectorAll('.tut-dots i').forEach((d, j) => d.classList.toggle('on', j === i));
    box.querySelector('.tut-next').textContent = last ? (hasToken() ? 'Inizia' : 'Inizia la configurazione') : 'Avanti';
    box.querySelector('.tut-cfg').hidden = !last || hasToken();
    box.querySelector('.tut-skip').style.visibility = last ? 'hidden' : 'visible';
  };
  const close = (to) => { localStorage.setItem('tutorialDone', '1'); document.body.style.overflow = ''; box.remove(); if (to) location.hash = to; };
  const go = (i) => track.scrollTo({ left: i * track.clientWidth, behavior: 'smooth' });
  track.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
  box.querySelector('.tut-next').onclick = () => (idx() >= TUT.length - 1 ? (close(), hasToken() || showSetup()) : go(idx() + 1));
  box.querySelector('.tut-skip').onclick = () => close();
  box.querySelector('.tut-cfg').onclick = () => close();
  box.querySelectorAll('.tut-dots i').forEach((d) => (d.onclick = () => go(+d.dataset.i)));
  update();
}

// ---------------- Configurazione guidata ----------------
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = () => /Android/.test(navigator.userAgent);
const isMobile = () => isIOS() || isAndroid();
// Il progetto originale da cui creare la propria copia (ricavato dall'indirizzo dell'app)
const TEMPLATE = (() => { const m = location.hostname.match(/^([^.]+)\.github\.io$/); return m ? { owner: m[1], repo: location.pathname.split('/').filter(Boolean)[0] || `${m[1]}.github.io` } : null; })();
const W = { get() { try { return JSON.parse(localStorage.getItem('setup') || '{}'); } catch { return {}; } }, set(v) { localStorage.setItem('setup', JSON.stringify({ ...W.get(), ...v })); } };
const extLink = (href, label, primary = true) => `<a class="btn ${primary ? 'primary' : ''} block" href="${esc(href)}" target="_blank" rel="noopener">${label} <svg viewBox="0 0 24 24" style="width:16px;height:16px"><path d="M7 17L17 7M9 7h8v8"/></svg></a>`;
const stepsList = (items) => `<ol class="wiz-steps">${items.map((i) => `<li>${i}</li>`).join('')}</ol>`;

const SETUP = [
  { // 0 — installazione sul telefono
    key: 'install', title: 'Metti l\'app sul telefono',
    skip: () => !isMobile() || isStandalone(),
    body: () => isIOS() ? `<p>Su iPhone le notifiche funzionano solo se l'app è sulla <b>schermata Home</b>. Fallo adesso, prima di collegare GitHub.</p>
      ${stepsList([/CriOS|EdgiOS|FxiOS/.test(navigator.userAgent)
        ? 'Tocca il tasto <b>Condividi</b> <span class="kbd">⬆︎</span> nella barra dell\'indirizzo (in alto a destra) oppure nel menu <b>⋯</b>.'
        : 'Tocca il tasto <b>Condividi</b> <span class="kbd">⬆︎</span> del browser (in Safari è in basso al centro, in Chrome è nella barra dell\'indirizzo).',
        'Scorri e scegli <b>Aggiungi alla schermata Home</b>.', 'Tocca <b>Aggiungi</b> in alto a destra.', '<b>Chiudi il browser</b> e apri <b>Spike Radar</b> dall\'icona: la configurazione riprende da lì.'])}
      <p class="note">Funziona da Safari, Chrome, Edge e Firefox. Dati e impostazioni del browser non passano all'app installata: per questo conviene installarla prima.</p>`
      : `<p>Installa l'app: avrai l'icona sulla schermata Home e le notifiche.</p>
      ${installEvt ? '<button class="btn primary block" id="wInstall">Installa Spike Radar</button>' : stepsList(['Tocca il menu <b>⋮</b> di Chrome in alto a destra.', 'Scegli <b>Installa app</b> (o <b>Aggiungi a schermata Home</b>).', 'Conferma con <b>Installa</b>.'])}`,
    next: () => (isIOS() ? 'Continua comunque' : 'Fatto, avanti'),
    bind: () => { $('#wInstall')?.addEventListener('click', async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; toast('Installata ✅'); }); },
  },
  { // 1 — account GitHub
    key: 'account', title: 'Crea un account GitHub',
    body: () => `<p>GitHub è un servizio <b>gratuito</b> di Microsoft: ospita l'app e fa girare le scansioni ogni notte e ogni 4 ore, anche a telefono spento. Non serve carta di credito.</p>
      ${extLink('https://github.com/signup', 'Crea l\'account su GitHub')}
      ${stepsList(['Inserisci email, una password e un <b>nome utente</b> (es. <i>mario-rossi</i>).', 'Conferma il codice che ricevi via email.', 'Se ti chiede un piano, scegli quello <b>Free</b>.'])}
      <label class="lbl" style="margin-top:14px">Il tuo nome utente GitHub</label>
      <input type="text" id="wUser" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="es. mario-rossi" value="${esc(W.get().owner || S.gh.owner || '')}">
      <p class="note">Hai già un account (per esempio l'hai creato configurando un altro telefono)? Scrivi solo il nome utente e vai avanti: la tua copia, la watchlist e gli avvisi sono gli stessi su tutti i telefoni.</p>`,
    validate: () => { const u = $('#wUser').value.trim().replace(/^@/, ''); if (!/^[A-Za-z0-9-]{1,39}$/.test(u)) return 'Scrivi il tuo nome utente GitHub (solo lettere, numeri e trattini).'; W.set({ owner: u }); },
  },
  { // 2 — copia del progetto
    key: 'copy', title: 'Crea la tua copia dell\'app',
    skip: () => TEMPLATE && W.get().owner && TEMPLATE.owner.toLowerCase() === W.get().owner.toLowerCase(),
    body: () => `<p>Ora crei sul tuo account una <b>copia personale</b> di Spike Radar: sarà lì che girano le tue scansioni, la tua watchlist e le tue notifiche.</p>
      ${TEMPLATE ? extLink(`https://github.com/${TEMPLATE.owner}/${TEMPLATE.repo}/generate`, 'Crea la mia copia') : '<p class="note">Apri l\'app dal suo indirizzo github.io per avere il link diretto.</p>'}
      ${stepsList(['Nella pagina che si apre, come <b>Repository name</b> scrivi <b>spike-radar</b>.', 'Lascia selezionato <b>Public</b> (così è tutto gratuito).', 'Tocca <b>Create repository</b> in fondo.', 'Torna qui.'])}
      <p class="note">Hai già creato la copia (per esempio da un altro telefono)? Non crearne un'altra: scrivi il suo nome qui sotto e vai avanti.</p>
      <label class="lbl" style="margin-top:6px">Nome che hai dato alla copia</label>
      <input type="text" id="wRepo" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(W.get().repo || 'spike-radar')}">
      ${TEMPLATE ? `<details><summary>Il tasto non funziona?</summary><p class="note">Usa invece il fork: ${`<a href="https://github.com/${TEMPLATE.owner}/${TEMPLATE.repo}/fork" target="_blank" rel="noopener" style="color:var(--accent)">crea un fork</a>`}, poi nella tua copia apri la scheda <b>Actions</b> e tocca il tasto verde per abilitare i workflow.</p></details>` : ''}`,
    validate: () => { const r = $('#wRepo').value.trim(); if (!/^[A-Za-z0-9._-]+$/.test(r)) return 'Scrivi il nome del repository (es. spike-radar).'; W.set({ repo: r }); },
  },
  { // 3 — token
    key: 'token', title: 'Crea la chiave di accesso (token)',
    body: () => `<p>Il <b>token</b> è una chiave che permette a questa app di salvare la tua watchlist, le soglie e le notifiche nella tua copia su GitHub. <b>Resta solo su questo telefono.</b></p>
      ${extLink('https://github.com/settings/tokens/new?scopes=repo&description=Spike%20Radar', 'Crea il token su GitHub')}
      ${stepsList(['Se ti chiede la password, inseriscila.', 'In <b>Expiration</b> scegli <b>No expiration</b> (oppure 1 anno: alla scadenza ne crei uno nuovo).', 'La casella <b>repo</b> è già spuntata: non toccare altro.', 'Scorri in fondo e tocca <b>Generate token</b>.', 'Copia il codice che inizia con <b>ghp_</b> (tasto 📋) e incollalo qui sotto. GitHub lo mostra <b>una sola volta</b>.'])}
      <label class="lbl" style="margin-top:14px">Incolla il token</label>
      <input type="password" id="wToken" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ghp_…" value="${esc(S.gh.token || '')}">
      <p class="note">Non dare il token a nessuno: chi lo ha può modificare i tuoi repository.<br><b>Secondo telefono?</b> Puoi incollare lo stesso token (se l'hai salvato, es. nelle Note o nel portachiavi) oppure crearne uno nuovo con lo stesso tasto: funzionano entrambi.</p>`,
    next: () => 'Collega',
    validate: async () => {
      const t = $('#wToken').value.trim();
      if (!/^(ghp_|github_pat_)\w{20,}/.test(t)) return 'Il token deve iniziare con ghp_ (incollalo per intero).';
      const { owner, repo } = W.get();
      S.gh = { owner, repo, token: t }; cache.clear();
      try {
        const r = await gh('');
        if (r.status === 404) return `Non trovo il repository ${owner}/${repo}. Controlla nome utente e nome della copia (passi precedenti).`;
        const j = await r.json();
        if (!j.permissions?.push) return 'Il token non ha i permessi di scrittura: ricrealo lasciando spuntata la casella repo.';
      } catch (e) { return 'Token non valido o scaduto. Ricrealo e incollalo di nuovo.'; }
    },
  },
  { // 4 — configurazione automatica
    key: 'auto', title: 'Configurazione automatica',
    body: () => `<p>Ora l'app prepara tutto da sola nella tua copia su GitHub. Tocca il tasto e attendi qualche secondo.</p>
      <div class="wiz-check" id="wChecks">${[['reset', 'Preparo una copia pulita'], ['pages', 'Attivo il sito dell\'app'], ['keys', 'Creo le chiavi per le notifiche'], ['secret', 'Salvo la chiave segreta su GitHub'], ['scan', 'Avvio la prima scansione']].map(([k, l]) => `<div data-c="${k}"><span class="st">○</span>${l}</div>`).join('')}</div>
      <div id="wManual"></div>`,
    next: () => (W.get().autoDone ? 'Avanti' : 'Configura tutto'),
    validate: async () => {
      if (W.get().autoDone) return;
      const mark = (k, ok, msg) => { const el = $(`#wChecks [data-c="${k}"] .st`); el.textContent = ok === null ? '…' : ok ? '✓' : '!'; el.className = 'st ' + (ok === null ? 'run' : ok ? 'ok' : 'bad'); if (msg) el.parentElement.insertAdjacentHTML('beforeend', `<div class="note" style="margin:2px 0 0 26px">${msg}</div>`); };
      const { owner, repo } = S.gh, me = `${owner}/${repo}`;
      let fail = false;
      // 1) copia pulita: niente dati del progetto originale
      mark('reset', null);
      try {
        const cfg = (await readState('config.json')).json || {};
        if (cfg.installedFor !== me) {
          for (const [f, v] of [['data/watchlist.json', []], ['data/alerts.json', []], ['data/push.json', []], ['data/watch_state.json', {}], ['data/status.json', {}]]) await writeState(f, () => v, 'Configurazione: copia pulita');
          await writeState('config.json', (c) => ({ ...c, installedFor: me, vapidPublicKey: '' }), 'Configurazione: nuova installazione');
        }
        mark('reset', true);
      } catch (e) { mark('reset', false, esc(e.message)); fail = true; }
      // 2) GitHub Pages con sorgente "GitHub Actions": prima controllo se è già attivo
      mark('pages', null);
      const pagesOk = async () => { try { const r = await gh('/pages'); if (!r.ok) return false; const j = await r.json(); return j.build_type === 'workflow'; } catch { return false; } };
      try {
        if (!(await pagesOk())) {
          const r = await gh('/pages', { method: 'POST', body: JSON.stringify({ build_type: 'workflow' }) });
          if (!r.ok) await gh('/pages', { method: 'PUT', body: JSON.stringify({ build_type: 'workflow' }) });
        }
        if (await pagesOk()) mark('pages', true);
        else throw new Error('pages');
      } catch (e) { mark('pages', false, `Controlla a mano: <a href="https://github.com/${me}/settings/pages" target="_blank" style="color:var(--accent)">Settings → Pages</a> → Source: <b>GitHub Actions</b>. Se è già così, va tutto bene.`); }
      // 3) chiavi notifiche
      mark('keys', null);
      let priv = null;
      try {
        const cfg = (await readState('config.json')).json || {};
        // Se l'app è già configurata su un altro telefono, le chiavi esistono già: NON vanno rigenerate
        // (altrimenti le notifiche dell'altro telefono smetterebbero di funzionare)
        const hasSecret = (await gh('/actions/secrets/VAPID_PRIVATE_KEY')).ok;
        if (!cfg.vapidPublicKey || !hasSecret) {
          const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
          const pub = toB64Url(await crypto.subtle.exportKey('raw', kp.publicKey));
          priv = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;
          await writeState('config.json', (c) => ({ ...c, vapidPublicKey: pub }), 'Chiave pubblica notifiche');
        }
        mark('keys', true);
      } catch (e) { mark('keys', false, esc(e.message)); fail = true; }
      // 4) segreto cifrato su GitHub (VAPID_PRIVATE_KEY)
      if (priv) {
        mark('secret', null);
        try {
          const sodium = (await import('https://cdn.jsdelivr.net/npm/libsodium-wrappers@0.7.15/+esm')).default;
          await sodium.ready;
          const pk = await (await gh('/actions/secrets/public-key')).json();
          const enc = sodium.crypto_box_seal(sodium.from_string(priv), sodium.from_base64(pk.key, sodium.base64_variants.ORIGINAL));
          const r = await gh('/actions/secrets/VAPID_PRIVATE_KEY', { method: 'PUT', body: JSON.stringify({ encrypted_value: sodium.to_base64(enc, sodium.base64_variants.ORIGINAL), key_id: pk.key_id }) });
          if (!r.ok) throw new Error(`errore ${r.status}`);
          W.set({ secretDone: true }); mark('secret', true);
        } catch (e) {
          mark('secret', false, 'Non sono riuscito a salvarla da solo: fallo tu, è un attimo (vedi sotto).');
          $('#wManual').innerHTML = `<div class="panel" style="padding:12px;margin-top:12px"><b>Salva la chiave a mano</b>
            ${stepsList([`Apri <a href="https://github.com/${me}/settings/secrets/actions/new" target="_blank" style="color:var(--accent)">questa pagina</a>.`, 'In <b>Name</b> scrivi <b>VAPID_PRIVATE_KEY</b>.', 'In <b>Secret</b> incolla la chiave qui sotto e tocca <b>Add secret</b>.'])}
            <code>${priv}</code><button class="btn small" id="wCopyKey" style="margin-top:8px">Copia chiave</button></div>`;
          $('#wCopyKey').onclick = () => navigator.clipboard.writeText(priv).then(() => toast('Copiata'));
          W.set({ secretDone: true });
        }
      } else mark('secret', true);
      // 5) prima scansione
      mark('scan', null);
      try { await runWorkflow('daily.yml'); mark('scan', true); } catch (e) { mark('scan', false, `Avviala da <a href="https://github.com/${me}/actions/workflows/daily.yml" target="_blank" style="color:var(--accent)">Actions</a> → Run workflow.`); }
      if (fail) return 'Qualcosa non è andato: riprova, oppure segui le indicazioni accanto ai punti con !';
      W.set({ autoDone: true });
      return 'stay';
    },
  },
  { // 5 — notifiche
    key: 'push', title: 'Attiva le notifiche',
    body: () => {
      if (isIOS() && !isStandalone()) return '<p>Su iPhone le notifiche si attivano solo dall\'app aggiunta alla <b>schermata Home</b>. Aggiungila (Condividi → Aggiungi alla schermata Home), aprila dall\'icona e attivale da <b>Avvisi</b>.</p>';
      if (!('PushManager' in window)) return '<p>Questo browser non supporta le notifiche: apri l\'app con Chrome (Android) o dalla schermata Home (iPhone).</p>';
      return `<p>Tocca il tasto e rispondi <b>Consenti</b>: riceverai un avviso appena una carta si muove.</p><button class="btn primary block" id="wPush">Attiva notifiche</button><div id="wPushOk"></div>`;
    },
    next: () => 'Avanti',
    bind: () => {
      $('#wPush')?.addEventListener('click', async (ev) => {
        ev.target.disabled = true;
        try {
          if ((await Notification.requestPermission()) !== 'granted') throw new Error('Permesso negato: puoi riattivarlo dalle impostazioni del telefono.');
          cache.delete('config.json');
          const cfg = (await readState('config.json')).json;
          const reg = await navigator.serviceWorker.ready;
          const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe();
          const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(cfg.vapidPublicKey) });
          const j = sub.toJSON();
          await writeState('data/push.json', (l) => [...(l || []).filter((x) => x.endpoint !== j.endpoint), j], 'Notifiche: nuovo dispositivo');
          $('#wPushOk').innerHTML = '<p style="color:var(--up);margin-top:10px">✓ Notifiche attive su questo telefono.</p>';
          ev.target.hidden = true;
        } catch (e) { toast(e.message, 4000); ev.target.disabled = false; }
      });
    },
  },
  { // 6 — fatto
    key: 'done', title: 'Tutto pronto! 🎉',
    body: () => `<p>La <b>prima scansione</b> è partita: tra <b>5–10 minuti</b> trovi le espansioni e la ricerca completa.</p>
      ${stepsList(['Gli <b>avvisi di prezzo</b> partono da <b>domani</b>: serve un giorno precedente con cui confrontare.', 'Aggiungi le carte che ti interessano alla <b>Watchlist</b> (fino a 30): i loro avvisi sono segnati a parte.', 'Regola le <b>soglie</b> da ⚙️ Impostazioni quando vuoi.'])}
      <p class="note">Puoi rifare questa configurazione da ⚙️ Impostazioni → Configurazione guidata.</p>`,
    next: () => 'Apri l\'app',
  },
];

function showSetup(start) {
  if ($('.wiz')) return;
  const box = document.createElement('div');
  box.className = 'tut wiz';
  document.body.appendChild(box);
  document.body.style.overflow = 'hidden';
  let i = start ?? (W.get().step || 0);
  const visible = () => SETUP.filter((st) => !(st.skip && st.skip()));
  const close = () => { document.body.style.overflow = ''; box.remove(); cache.clear(); render(); };
  const draw = () => {
    while (SETUP[i] && SETUP[i].skip && SETUP[i].skip()) i++;
    if (i >= SETUP.length) return close();
    W.set({ step: i });
    const st = SETUP[i], vis = visible(), n = vis.indexOf(st) + 1;
    box.innerHTML = `<button class="tut-skip">Chiudi</button>
      <div class="wiz-body"><div class="wiz-prog"><span style="width:${(n / vis.length) * 100}%"></span></div>
        <div class="muted" style="font-size:13px;margin:14px 0 4px">Passo ${n} di ${vis.length}</div>
        <h3>${st.title}</h3>${st.body()}<div class="wiz-err" id="wErr"></div></div>
      <div class="tut-foot"><div class="btn-row">${n > 1 ? '<button class="btn" id="wBack">Indietro</button>' : ''}<button class="btn primary" id="wNext">${st.next ? st.next() : 'Avanti'}</button></div></div>`;
    box.querySelector('.tut-skip').onclick = close;
    $('#wBack')?.addEventListener('click', () => { i--; while (i > 0 && SETUP[i].skip && SETUP[i].skip()) i--; draw(); });
    $('#wNext').onclick = async (ev) => {
      ev.target.disabled = true; $('#wErr').textContent = '';
      const err = st.validate ? await st.validate() : null;
      ev.target.disabled = false;
      if (err === 'stay') { ev.target.textContent = 'Avanti'; return; }
      if (err) { $('#wErr').textContent = err; return; }
      if (st.key === 'done') { W.set({ step: 0, finished: true }); return close(); }
      i++; draw();
    };
    st.bind && st.bind();
    box.querySelector('.wiz-body').scrollTop = 0;
  };
  draw();
}

// iPhone: blocca il pinch-zoom e il doppio tocco che ingrandisce la pagina
['gesturestart', 'gesturechange'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
let lastTouch = 0;
document.addEventListener('touchend', (e) => { const now = Date.now(); if (now - lastTouch < 300 && !e.target.closest('input, select, textarea')) e.preventDefault(); lastTouch = now; }, { passive: false });

// ---------------- Avvio ----------------
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
Promise.race([Promise.all([loadSetIcons(), expansions()]), new Promise((r) => setTimeout(r, 1500))]).then(() => render());
if (!localStorage.getItem('tutorialDone')) setTimeout(showTutorial, 300);
else if (!hasToken() && W.get().step && !W.get().finished) setTimeout(() => showSetup(), 300);
state('data/alerts.json').then((a) => { if (a?.[0] && a[0].ts > S.seen && !location.hash.startsWith('#home') && location.hash) $('#alertDot').hidden = false; }).catch(() => {});
