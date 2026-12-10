// Code « merci » : après chaque commande, le client reçoit un code -10 % personnel, valable une
// seule fois, pour sa PROCHAINE commande. Aucun coupon Stripe n'est nécessaire : comme les autres
// codes promo du site, la réduction est appliquée directement sur le prix des produits au moment
// de créer le paiement (jamais sur la livraison).
//
// Stockage dans Vercel KV (déjà utilisé pour les commandes) :
//   thanks-for:<idCommande>  -> le code donné pour cette commande (évite d'en créer deux si la page
//                               de remerciement et le webhook Stripe le demandent tous les deux)
//   thanks-code:<CODE>       -> { percentOff, orderId, createdAt, usedAt, usedBy }
// Le code expire automatiquement au bout d'un an.

const crypto = require('crypto');
const { kv } = require('@vercel/kv');

const THANKS_PERCENT_OFF = 10;
const TTL_SECONDS = 365 * 24 * 3600;
// Pas de 0/O ni 1/I/L : le client doit pouvoir le recopier sans se tromper.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function randomCode() {
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return `MERCI-${out}`;
}

async function getOrCreateThanksCode(orderId) {
  const forKey = `thanks-for:${orderId}`;
  const existing = await kv.get(forKey);
  if (existing) return existing;

  const code = randomCode();
  // NX : si un autre appel a créé le code pour cette commande au même instant, on garde le sien.
  const created = await kv.set(forKey, code, { nx: true, ex: TTL_SECONDS });
  if (!created) return kv.get(forKey);
  await kv.set(`thanks-code:${code}`, {
    percentOff: THANKS_PERCENT_OFF,
    orderId,
    createdAt: new Date().toISOString(),
    usedAt: null,
  }, { ex: TTL_SECONDS });
  return code;
}

// Renvoie le code s'il existe et n'a pas encore servi, sinon null.
async function getValidThanksCode(code) {
  if (!code || !/^MERCI-[A-Z0-9]{6}$/.test(code)) return null;
  const data = await kv.get(`thanks-code:${code}`);
  if (!data || data.usedAt) return null;
  return data;
}

async function markThanksCodeUsed(code, orderId) {
  if (!code || !/^MERCI-[A-Z0-9]{6}$/.test(code)) return;
  const key = `thanks-code:${code}`;
  const data = await kv.get(key);
  if (!data || data.usedAt) return;
  await kv.set(key, { ...data, usedAt: new Date().toISOString(), usedBy: orderId }, { keepTtl: true });
}

module.exports = { getOrCreateThanksCode, getValidThanksCode, markThanksCodeUsed, THANKS_PERCENT_OFF };
