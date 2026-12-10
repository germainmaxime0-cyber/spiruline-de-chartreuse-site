// Réduction -10 % « première commande » : une seule fois par personne.
// Avant, la seule vérification était « ce compte a-t-il déjà commandé ? ». On pouvait donc
// recréer un compte (avec une variante d'email, ex. jean.dupont@gmail.com / jeandupont+2@gmail.com)
// ou commander d'abord sans compte puis créer un compte, et avoir encore -10 %.
//
// Maintenant, chaque commande enregistre des « empreintes » du client (email normalisé,
// téléphone, adresse postale) dans Vercel KV. La réduction est refusée si l'une d'elles a déjà
// servi pour une commande, quel que soit le compte utilisé.

const { kv } = require('@vercel/kv');
const { listOrders } = require('./_orders');

const SET_KEY = 'first-order:fingerprints';

// Gmail ignore les points et tout ce qui suit un « + » ; la plupart des messageries ignorent
// aussi le « + ». On ramène donc ces variantes à une seule adresse.
function normEmail(email) {
  const e = (email || '').trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1) return '';
  let local = e.slice(0, at).split('+')[0];
  let domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.replace(/\./g, '');
  return local ? `${local}@${domain}` : '';
}

function normPhone(tel) {
  let d = (tel || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('33')) d = `0${d.slice(2)}`;
  if (d.length === 9 && !d.startsWith('0')) d = `0${d}`;
  return d.length >= 6 ? d : '';
}

function normAddress(rue, codePostal) {
  const clean = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const r = clean(rue);
  const cp = clean(codePostal);
  return r && cp ? `${cp}:${r}` : '';
}

// Empreintes d'une ou plusieurs sources ({ email, telephone, rue, codePostal } ou adresse imbriquée).
function fingerprints(...sources) {
  const out = new Set();
  for (const s of sources) {
    if (!s) continue;
    const addr = s.adresse || s;
    const e = normEmail(s.email);
    const t = normPhone(s.telephone);
    const a = normAddress(addr.rue, addr.codePostal);
    if (e) out.add(`email:${e}`);
    if (t) out.add(`tel:${t}`);
    if (a) out.add(`addr:${a}`);
  }
  return [...out];
}

// true si l'une des empreintes a déjà servi pour une commande.
async function hasAlreadyOrdered(fps) {
  if (!fps.length) return false;
  const flags = await kv.smismember(SET_KEY, fps);
  if (flags.some((f) => f === 1 || f === true)) return true;
  // Commandes passées AVANT la mise en place de ces empreintes : on les relit directement.
  const orders = await listOrders(1000);
  const wanted = new Set(fps);
  return orders.some((o) => fingerprints(o).some((fp) => wanted.has(fp)));
}

async function recordOrderFingerprints(order) {
  const fps = fingerprints(order);
  if (fps.length) await kv.sadd(SET_KEY, ...fps);
}

// Le client connecté a-t-il droit aux -10 % ? deliveryAddress est facultatif (adresse saisie au panier).
// En cas de souci de stockage, on garde l'ancienne règle (compte qui n'a jamais commandé).
async function isFirstOrderEligible(customer, deliveryAddress) {
  if (!customer || customer.hasOrdered) return false;
  try {
    return !(await hasAlreadyOrdered(fingerprints(customer, deliveryAddress)));
  } catch (err) {
    console.error('Vérification 1re commande impossible :', err.message);
    return true;
  }
}

module.exports = { normEmail, fingerprints, isFirstOrderEligible, recordOrderFingerprints };
