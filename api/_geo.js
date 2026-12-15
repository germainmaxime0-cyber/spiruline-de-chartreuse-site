// Situe un client (code postal + ville) et calcule sa distance à Grenoble, à vol d'oiseau.
// Les coordonnées viennent de _communes-isere-savoie.js : un client hors Isère/Savoie est
// marqué « hors zone » (forcément à plus de 30 km de Grenoble), sans distance précise.

const COMMUNES = require('./_communes-isere-savoie');

// Centre de Grenoble (centre de la commune).
const GRENOBLE = { lat: 45.1822, lon: 5.7211 };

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
for (const [nom, lat, lon, codesPostaux, autresNoms] of COMMUNES) {
  const commune = { nom, lat, lon, codesPostaux, names: new Set([normName(nom), ...autresNoms]) };
  for (const cp of codesPostaux) {
    if (!byPostalCode.has(cp)) byPostalCode.set(cp, []);
    byPostalCode.get(cp).push(commune);
  }
  for (const n of commune.names) {
    if (!byName.has(n)) byName.set(n, []);
    byName.get(n).push(commune);
  }
}

function distanceKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Renvoie { commune, distanceKm, precision } ou { horsZone: true } ou null (lieu inconnu).
// precision : 'commune' (code postal + ville reconnus) ou 'code-postal' (seul le code postal est
// reconnu et il couvre plusieurs communes : on prend le milieu de ces communes).
function locate(codePostal, ville) {
  const cp = String(codePostal || '').replace(/\s/g, '');
  const name = normName(ville);
  if (!cp && !name) return null;

  let candidates = cp ? byPostalCode.get(cp) : null;
  if (!candidates && cp && /^\d{5}$/.test(cp) && !/^(38|73)/.test(cp)) {
    return { horsZone: true };
  }
  if (!candidates && name) {
    candidates = byName.get(name) || null;
    if (!candidates && name.startsWith('GRENOBLE')) candidates = byName.get('GRENOBLE');
    if (!candidates) return cp ? { horsZone: true } : null;
  }
  if (!candidates) return null;

  if (candidates.length > 1 && name) {
    const exact = candidates.filter((c) => c.names.has(name));
    // Ville écrite en abrégé (« Varces » pour Varces-Allières-et-Risset).
    const prefix = candidates.filter((c) => [...c.names].some((n) => n.startsWith(`${name} `)));
    // Ancienne commune fusionnée, sans code postal propre (ex. Saint-Bernard, 38660).
    const sameDept = (byName.get(name) || []).filter((c) => c.codesPostaux.length === 0 && cp.length === 5);
    if (exact.length === 1) candidates = exact;
    else if (prefix.length === 1) candidates = prefix;
    else if (sameDept.length === 1) candidates = sameDept;
  }
  if (candidates.length === 1) {
    const c = candidates[0];
    return { commune: c.nom, distanceKm: distanceKm(GRENOBLE, c), precision: 'commune' };
  }
  const lat = candidates.reduce((s, c) => s + c.lat, 0) / candidates.length;
  const lon = candidates.reduce((s, c) => s + c.lon, 0) / candidates.length;
  return {
    commune: candidates.map((c) => c.nom).join(' / '),
    distanceKm: distanceKm(GRENOBLE, { lat, lon }),
    precision: 'code-postal',
  };
}

module.exports = { locate, distanceKm, GRENOBLE };
