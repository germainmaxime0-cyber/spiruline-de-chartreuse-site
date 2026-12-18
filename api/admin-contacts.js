// Onglet « Contacts & mails » de /admin.html.
//
// GET  : liste fusionnée des adresses mail des clients (tirées des commandes, hors commandes
//        annulées) et des contacts récupérés sur les marchés, avec la commune et ses coordonnées
//        (trouvées à partir du code postal et de la ville, voir _geo.js). Le calcul de distance et
//        le filtre par rayon sont faits dans la page, pour changer de point de départ sans recharger.
// GET ?lieu=38000 ou ?lieu=Crolles : communes correspondantes, pour choisir le point de départ.
// POST : { action: 'import', contacts: [...], marche, dateCollecte, consentement: true }
//        { action: 'desinscrire', email, desinscrit: true|false }
//        { action: 'supprimer', email }   (contacts de marché seulement)

const { requireAuth } = require('./_auth');
const { listOrders } = require('./_orders');
const { locate, searchPlaces } = require('./_geo');
const {
  cleanEmail, listMarketContacts, saveMarketContacts, deleteMarketContact, listUnsubscribed, setUnsubscribed,
} = require('./_contacts');

const MAX_IMPORT = 5000;

function clip(value, max = 120) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

async function buildContacts() {
  const [orders, market, unsubscribed] = await Promise.all([
    listOrders(100000),
    listMarketContacts(),
    listUnsubscribed(),
  ]);

  const byEmail = new Map();
  const get = (email) => {
    if (!byEmail.has(email)) {
      byEmail.set(email, {
        email, prenom: '', nom: '', codePostal: '', ville: '',
        client: false, nbCommandes: 0, derniereCommande: null, retraitFerme: false,
        marche: null,
      });
    }
    return byEmail.get(email);
  };

  // Les commandes sont rangées de la plus récente à la plus ancienne : on garde la première
  // adresse rencontrée, donc la plus récente.
  for (const order of orders) {
    if (order.status === 'annulee') continue;
    const email = cleanEmail(order.email);
    if (!email) continue;
    const c = get(email);
    c.client = true;
    c.nbCommandes += 1;
    if (!c.derniereCommande || order.createdAt > c.derniereCommande) c.derniereCommande = order.createdAt;
    c.prenom = c.prenom || order.prenom || '';
    c.nom = c.nom || order.nom || '';
    const adr = order.adresse || {};
    if (!c.codePostal && !c.ville && (adr.codePostal || adr.ville)) {
      c.codePostal = adr.codePostal || '';
      c.ville = adr.ville || '';
    }
    if (order.modeLivraisonCle === 'retrait') c.retraitFerme = true;
  }

  for (const m of market) {
    const c = get(m.email);
    c.prenom = c.prenom || m.prenom || '';
    c.nom = c.nom || m.nom || '';
    if (!c.codePostal && !c.ville) {
      c.codePostal = m.codePostal || '';
      c.ville = m.ville || '';
    }
    c.marche = { lieu: m.marche || '', dateCollecte: m.dateCollecte || '', importeLe: m.importeLe || '' };
  }

  return Array.from(byEmail.values()).map((c) => {
    const loc = locate(c.codePostal, c.ville);
    return {
      ...c,
      commune: loc && loc.commune ? loc.commune : '',
      lat: loc ? Math.round(loc.lat * 10000) / 10000 : null,
      lon: loc ? Math.round(loc.lon * 10000) / 10000 : null,
      precision: loc && loc.precision ? loc.precision : null,
      desinscritLe: unsubscribed.get(c.email) || null,
    };
  });
}

async function importContacts(body) {
  if (body.consentement !== true) {
    return { status: 400, json: { error: 'Cochez la case qui confirme que ces personnes ont accepté de recevoir vos mails.' } };
  }
  const rows = Array.isArray(body.contacts) ? body.contacts : [];
  if (rows.length === 0) return { status: 400, json: { error: 'Aucune adresse à importer.' } };
  if (rows.length > MAX_IMPORT) return { status: 400, json: { error: `Pas plus de ${MAX_IMPORT} adresses par import.` } };

  const existing = new Map((await listMarketContacts()).map((c) => [c.email, c]));
  const now = new Date().toISOString();
  const toSave = new Map();
  let invalid = 0;
  let added = 0;
  let updated = 0;

  for (const row of rows) {
    const email = cleanEmail(row && row.email);
    if (!email) { invalid += 1; continue; }
    const before = existing.get(email) || toSave.get(email);
    if (before) updated += toSave.has(email) ? 0 : 1; else added += 1;
    toSave.set(email, {
      email,
      prenom: clip(row.prenom) || (before && before.prenom) || '',
      nom: clip(row.nom) || (before && before.nom) || '',
      codePostal: clip(row.codePostal, 10) || (before && before.codePostal) || '',
      ville: clip(row.ville) || (before && before.ville) || '',
      marche: clip(row.marche) || clip(body.marche) || (before && before.marche) || '',
      dateCollecte: clip(row.dateCollecte, 20) || clip(body.dateCollecte, 20) || (before && before.dateCollecte) || '',
      consentement: true,
      importeLe: (before && before.importeLe) || now,
      misAJourLe: now,
    });
  }

  await saveMarketContacts(Array.from(toSave.values()));
  return { status: 200, json: { added, updated, invalid } };
}

module.exports = async (req, res) => {
  if (!requireAuth(req, res)) return;

  try {
    if (req.method === 'GET' && req.query && req.query.lieu != null) {
      return res.status(200).json({ lieux: searchPlaces(String(req.query.lieu).slice(0, 60)) });
    }
    if (req.method === 'GET') {
      return res.status(200).json({ contacts: await buildContacts() });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      if (body.action === 'import') {
        const result = await importContacts(body);
        return res.status(result.status).json(result.json);
      }
      const email = cleanEmail(body.email);
      if (!email) return res.status(400).json({ error: 'Adresse mail invalide' });
      if (body.action === 'desinscrire') {
        await setUnsubscribed(email, body.desinscrit !== false);
        return res.status(200).json({ ok: true });
      }
      if (body.action === 'supprimer') {
        await deleteMarketContact(email);
        return res.status(200).json({ ok: true });
      }
      return res.status(400).json({ error: 'Action inconnue' });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  } catch (err) {
    console.error('Erreur contacts :', err);
    return res.status(500).json({ error: 'Erreur serveur' });
  }
};
