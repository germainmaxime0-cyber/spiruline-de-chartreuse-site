// Fichier de contacts pour /admin.html, onglet « Contacts & mails » :
//  - contacts-marches     : adresses récupérées sur les marchés (importées depuis un tableau),
//                           une entrée par adresse mail (une nouvelle importation met à jour l'ancienne) ;
//  - contacts-desinscrits : adresses qui ne veulent plus recevoir nos mails (clients ou marchés).
//                           Elles restent visibles dans l'admin mais ne sont jamais exportées.
// Les deux sont des « hash » Vercel KV : clé = adresse mail en minuscules.

const { kv } = require('@vercel/kv');

const MARKET_KEY = 'contacts-marches';
const UNSUB_KEY = 'contacts-desinscrits';

const EMAIL_RE = /^[^\s@;,<>"]+@[^\s@;,<>"]+\.[a-z]{2,}$/i;

function cleanEmail(value) {
  const email = String(value || '').trim().toLowerCase().replace(/^mailto:/, '');
  return EMAIL_RE.test(email) ? email : null;
}

function parseValue(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (e) { return value; }
}

async function listMarketContacts() {
  const all = (await kv.hgetall(MARKET_KEY)) || {};
  return Object.values(all).map(parseValue).filter((c) => c && c.email);
}

async function saveMarketContacts(contacts) {
  for (let i = 0; i < contacts.length; i += 500) {
    const chunk = {};
    for (const c of contacts.slice(i, i + 500)) chunk[c.email] = JSON.stringify(c);
    await kv.hset(MARKET_KEY, chunk);
  }
}

async function deleteMarketContact(email) {
  return kv.hdel(MARKET_KEY, email);
}

async function listUnsubscribed() {
  const all = (await kv.hgetall(UNSUB_KEY)) || {};
  const map = new Map();
  for (const [email, date] of Object.entries(all)) map.set(email, parseValue(date));
  return map;
}

async function setUnsubscribed(email, unsubscribed) {
  if (unsubscribed) return kv.hset(UNSUB_KEY, { [email]: JSON.stringify(new Date().toISOString()) });
  return kv.hdel(UNSUB_KEY, email);
}

module.exports = { cleanEmail, listMarketContacts, saveMarketContacts, deleteMarketContact, listUnsubscribed, setUnsubscribed };
