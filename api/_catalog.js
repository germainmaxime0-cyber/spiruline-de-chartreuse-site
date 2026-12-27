// Catalogue AUTORITAIRE utilisé par create-checkout-session.js (prix + poids colis).
// Doit rester synchronisé avec le CATALOG déclaré côté front-end dans commander.html (mêmes identifiants produit/variante).
// Les prix sont aussi affichés sur les fiches produits (spiruline-paillettes.html, spiruline-poudre.html,
// spiruline-comprimes.html) et dans le bloc « Quelle spiruline choisir ? » de commander.html : les mettre à jour aussi.
//
// weightG = poids réel du colis expédié en grammes (poids du produit + emballage), affiché dans les
// métadonnées Stripe pour créer le bon de livraison à la main sur Boxtal/La Poste Pro. Règle d'emballage
// donnée par le client : +200g si le produit pèse moins de 500g, +300g si le produit pèse 500g ou plus.
//
// netG = poids réel de spiruline (sans emballage), utilisé pour choisir les dimensions du colis
// (voir api/admin-send-to-boxtal.js) : <500g -> 25x20x20cm, 500g-1kg -> 50x20x20cm, >1kg -> 50x50x20cm.

const CATALOG = {
  'sachet-paillettes': { name: 'Spiruline en paillettes — Sachet', variants: [{ weight: '100g', price: 16, weightG: 300, netG: 100 }] },
  'sachet-poudre':     { name: 'Spiruline en poudre — Sachet',     variants: [{ weight: '100g', price: 17, weightG: 300, netG: 100 }] },
  'sachet-comprimes':  { name: 'Spiruline en comprimés — Sachet',  variants: [{ weight: '100g', price: 19, weightG: 300, netG: 100 }] },
  'boite-paillettes':  { name: 'Spiruline en paillettes — Boîte',  variants: [{ weight: '400g', price: 59, weightG: 600, netG: 400 }] },
  'boite-poudre':      { name: 'Spiruline en poudre — Boîte',      variants: [{ weight: '500g', price: 79, weightG: 800, netG: 500 }] },
  'boite-comprimes':   { name: 'Spiruline en comprimés — Boîte',   variants: [{ weight: '500g', price: 89, weightG: 800, netG: 500 }] },
  'vrac-paillettes': {
    name: 'Spiruline en paillettes — Vrac',
    variants: [
      { weight: '400g', price: 59, weightG: 600, netG: 400 },
      { weight: '600g', price: 88.5, weightG: 900, netG: 600 },
      { weight: '1kg', price: 145, weightG: 1300, netG: 1000 },
      { weight: '1.5kg', price: 214, weightG: 1800, netG: 1500 },
      { weight: '2kg', price: 280, weightG: 2300, netG: 2000 },
    ],
  },
  'vrac-comprimes': {
    name: 'Spiruline en comprimés — Vrac',
    variants: [
      { weight: '500g', price: 89, weightG: 800, netG: 500 },
      { weight: '600g', price: 106.8, weightG: 900, netG: 600 },
      { weight: '800g', price: 142.4, weightG: 1100, netG: 800 },
      { weight: '1kg', price: 175, weightG: 1300, netG: 1000 },
      { weight: '1.5kg', price: 258, weightG: 1800, netG: 1500 },
      { weight: '2kg', price: 340, weightG: 2300, netG: 2000 },
    ],
  },
  'vrac-poudre': {
    name: 'Spiruline en poudre — Vrac',
    variants: [
      { weight: '500g', price: 79, weightG: 800, netG: 500 },
      { weight: '600g', price: 94.8, weightG: 900, netG: 600 },
      { weight: '800g', price: 126.4, weightG: 1100, netG: 800 },
      { weight: '1kg', price: 155, weightG: 1300, netG: 1000 },
      { weight: '1.5kg', price: 228, weightG: 1800, netG: 1500 },
      { weight: '2kg', price: 300, weightG: 2300, netG: 2000 },
    ],
  },
};

// Grille de livraison (à l'essai depuis décembre 2026), calculée sur le panier AVANT réduction :
//   - point relais : 4,60 € sous 60 €, offert dès 60 €
//   - domicile     : 9,90 € sous 60 €, 4,90 € de 60 à 99,99 €, offert dès 100 €
//   - retrait à la ferme : toujours gratuit
// À garder synchronisée avec shippingCostFor() dans commander.html et avec les textes du site
// (fiches produits, CGV, llms.txt, page « Paillettes, poudre ou comprimés »).
const SHIPPING_TIERS = {
  relais:   [{ from: 0, cost: 4.6 }, { from: 60, cost: 0 }],
  domicile: [{ from: 0, cost: 9.9 }, { from: 60, cost: 4.9 }, { from: 100, cost: 0 }],
  retrait:  [{ from: 0, cost: 0 }],
};
// Tarif plein de chaque mode (sert aussi de liste des modes acceptés).
const SHIPPING_RATES = { relais: 4.6, domicile: 9.9, retrait: 0 };
const SHIPPING_LABELS = { relais: 'Point relais', domicile: 'Domicile (Colissimo)', retrait: 'Retrait à la ferme (gratuit)' };

// Pays de livraison. Seuls ceux marqués open: true acceptent des commandes.
// Pour ouvrir la Suisse : passer open à true ici ET dans commander.html, puis compléter les CGV et llms.txt
// (minimum, plafond, frais de douane à la charge du client).
// À garder synchronisé avec COUNTRIES dans commander.html.
//   minSubtotal : commande minimum, sur le panier avant réduction.
//   maxTotal    : plafond produits (après réduction) + port. Pour la Suisse, la TVA à l'importation
//                 (2,6 % sur l'alimentaire) n'est pas perçue quand elle est inférieure à 5 CHF, soit
//                 environ 193 CHF port compris. 190 € garde une marge tant que l'euro vaut moins de 1,01 CHF.
//   payments    : le chèque français n'est pas proposé hors de France.
const COUNTRIES = {
  FR: { name: 'France', open: true, tiers: SHIPPING_TIERS, postalCode: /^\d{5}$/, payments: ['carte', 'cheque', 'virement'] },
  BE: {
    name: 'Belgique',
    open: true,
    tiers: {
      relais:   [{ from: 0, cost: 4.9 }, { from: 60, cost: 0 }],
      domicile: [{ from: 0, cost: 11.9 }, { from: 100, cost: 6.9 }],
    },
    labels: { relais: 'Belgique, en point relais', domicile: 'Belgique, à domicile (Colissimo)' },
    postalCode: /^\d{4}$/,
    noFreeShippingCode: true,
    payments: ['carte', 'virement'],
  },
  CH: {
    name: 'Suisse',
    open: false,
    customs: true, // déclaration de douane : l'envoi se crée à la main sur Boxtal
    tiers: { domicile: [{ from: 0, cost: 14.9 }, { from: 100, cost: 9.9 }] },
    labels: { domicile: 'Suisse, à domicile (Colissimo)' },
    postalCode: /^\d{4}$/,
    minSubtotal: 60,
    maxTotal: 190,
    noFreeShippingCode: true,
    payments: ['carte', 'virement'],
  },
};

// Pays de l'adresse (France par défaut), ouvert ou non, ou null s'il est inconnu.
function getCountry(code) {
  const key = code || 'FR';
  return Object.prototype.hasOwnProperty.call(COUNTRIES, key) ? COUNTRIES[key] : null;
}

// Message d'erreur si ce pays n'accepte pas ce mode de livraison, ce paiement ou ce code postal, sinon null.
function deliveryError({ address, shippingKey, paymentMethod }) {
  const country = getCountry(address.pays);
  if (!country || !country.open) return 'Nous ne livrons pas encore dans ce pays';
  if (!country.tiers[shippingKey]) return `Ce mode de livraison n'est pas disponible pour ce pays (${country.name})`;
  if (!country.payments.includes(paymentMethod)) return `Ce mode de paiement n'est pas disponible pour ce pays (${country.name})`;
  // En France, le contrôle du format reste fait par la page seule, comme avant.
  if (country !== COUNTRIES.FR && !country.postalCode.test(String(address.codePostal).trim())) return 'Code postal invalide';
  return null;
}

// Message d'erreur si le montant sort des limites du pays, sinon null.
function amountError({ address, subtotal, total }) {
  const country = getCountry(address.pays);
  if (country.minSubtotal && subtotal < country.minSubtotal) {
    return `Commande minimum de ${country.minSubtotal} € pour ce pays (${country.name})`;
  }
  if (country.maxTotal && total > country.maxTotal) {
    return `Commande limitée à ${country.maxTotal} €, livraison comprise, pour ce pays (${country.name})`;
  }
  return null;
}

function shippingLabelFor(shippingKey, countryCode) {
  const country = getCountry(countryCode);
  return (country && country.labels && country.labels[shippingKey]) || SHIPPING_LABELS[shippingKey];
}

function shippingCostFor(shippingKey, subtotal, countryCode) {
  const grid = (getCountry(countryCode) || COUNTRIES.FR).tiers;
  const tiers = grid[shippingKey] || SHIPPING_TIERS.relais;
  let cost = tiers[0].cost;
  for (const t of tiers) if (subtotal >= t.from) cost = t.cost;
  return cost;
}

module.exports = {
  CATALOG, SHIPPING_TIERS, SHIPPING_RATES, SHIPPING_LABELS, COUNTRIES,
  shippingCostFor, shippingLabelFor, getCountry, deliveryError, amountError,
};
