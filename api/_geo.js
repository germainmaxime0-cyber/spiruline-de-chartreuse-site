// Situe un client (code postal + ville) sur la carte, et cherche une commune par code postal ou
// par nom pour choisir le point de départ du filtre par distance (onglet « Contacts & mails »).
// Les coordonnées viennent de _communes-france.js (centre de chaque commune). La distance
// elle-même est calculée dans la page, pour pouvoir changer de point de départ sans recharger.

const COMMUNES = require('./_communes-france');

function normName(str) {
  return String(str || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\bSTE\b/g, 'SAINTE')
    .replace(/\bST\b/g, 'SAINT')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

// Index : code postal → communes, nom normalisé → communes.
const byPostalCode = new Map();
const byName = new Map();
const all = [];
for (const [nom, lat, lon, codesPostaux, autresNoms = []] of COMMUNES) {
  const commune = { nom, lat, lon, codesPostaux, key: normName(nom), names: new Set([normName(nom), ...autresNoms]) };
  all.push(commune);
  for (const cp of codesPostaux) {
    if (!byPostalCode.has(cp)) byPostalCode.set(cp, []);
    byPostalCode.get(cp).push(commune);
  }
  for (const n of commune.names) {
    if (!byName.has(n)) byName.set(n, []);
    byName.get(n).push(commune);
  }
}

// Ville écrite avec « Cedex », un arrondissement ou un numéro (« Grenoble Cedex 9 », « Lyon 3e »).
function stripSuffix(name) {
  return name.replace(/\s+(CEDEX.*|\d+.*)$/, '').trim();
}

// Renvoie { commune, lat, lon, precision } ou null (lieu non reconnu).
// precision : 'commune' (commune reconnue) ou 'code-postal' (seul le code postal est reconnu et il
// couvre plusieurs communes : on prend le milieu de ces communes).
function locate(codePostal, ville) {
  const cp = String(codePostal || '').replace(/\s/g, '');
  const name = normName(ville);
  if (!cp && !name) return null;

  let candidates = cp ? byPostalCode.get(cp) : null;
  if (!candidates && name) {
    candidates = byName.get(name) || byName.get(stripSuffix(name)) || null;
    // Même nom dans plusieurs départements : on garde celle du bon département si le code postal le dit.
    if (candidates && candidates.length > 1 && /^\d{5}$/.test(cp)) {
      const dept = candidates.filter((c) => c.codesPostaux.some((x) => x.slice(0, 2) === cp.slice(0, 2)));
      if (dept.length) candidates = dept;
    }
  }
  if (!candidates) return null;

  if (candidates.length > 1 && name) {
    const exact = candidates.filter((c) => c.names.has(name) || c.names.has(stripSuffix(name)));
    // Ville écrite en abrégé (« Varces » pour Varces-Allières-et-Risset).
    const prefix = candidates.filter((c) => [...c.names].some((n) => n.startsWith(`${name} `)));
    // Ancienne commune fusionnée, sans code postal propre (ex. Saint-Bernard, 38660).
    const merged = (byName.get(name) || []).filter((c) => c.codesPostaux.length === 0);
    if (exact.length === 1) candidates = exact;
    else if (prefix.length === 1) candidates = prefix;
    else if (merged.length === 1) candidates = merged;
  }
  if (candidates.length === 1) {
    const c = candidates[0];
    return { commune: c.nom, lat: c.lat, lon: c.lon, precision: 'commune' };
  }
  return {
    commune: candidates.map((c) => c.nom).join(' / '),
    lat: candidates.reduce((s, c) => s + c.lat, 0) / candidates.length,
    lon: candidates.reduce((s, c) => s + c.lon, 0) / candidates.length,
    precision: 'code-postal',
  };
}

// Recherche d'un point de départ : « 38000 », « 383 » (début de code postal), « Grenoble », « st egreve ».
function searchPlaces(query, limit = 12) {
  const q = String(query || '').trim();
  if (!q) return [];
  const toResult = (c) => ({ nom: c.nom, codesPostaux: c.codesPostaux, lat: c.lat, lon: c.lon });
  if (/^\d{2,5}$/.test(q)) {
    const found = [];
    for (const [cp, list] of byPostalCode) {
      if (cp.startsWith(q)) for (const c of list) if (!found.includes(c)) found.push(c);
      if (found.length >= limit) break;
    }
    return found.slice(0, limit).map(toResult);
  }
  const name = normName(q);
  if (name.length < 2) return [];
  const exact = byName.get(name) || [];
  const starts = all.filter((c) => !exact.includes(c) && c.key.startsWith(name));
  return exact.concat(starts).slice(0, limit).map(toResult);
}

module.exports = { locate, searchPlaces, normName };
