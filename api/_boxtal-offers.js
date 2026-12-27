// Codes d'offre Boxtal par pays et mode de livraison, partagés entre la recherche de points relais
// (parcel-points.js) et la création des envois (admin-send-to-boxtal.js) : les deux doivent toujours
// utiliser la même offre, sinon le point relais choisi peut ne pas être desservi.
// Chaque code peut être remplacé par une variable d'environnement Vercel.

const OFFERS = {
  FR: {
    relais:   { env: 'BOXTAL_OFFER_CODE_RELAIS',   code: 'CHRP-Chrono2ShopDirect' },
    domicile: { env: 'BOXTAL_OFFER_CODE_DOMICILE', code: 'POFR-ColissimoAccess' },
  },
  BE: {
    relais:   { env: 'BOXTAL_OFFER_CODE_RELAIS_BE',   code: 'CHRP-Chrono2ShopEurope' },
    domicile: { env: 'BOXTAL_OFFER_CODE_DOMICILE_BE', code: 'POFR-ColissimoAccessInternational' },
  },
};

// Code d'offre à utiliser, ou null si ce pays n'a pas d'offre pour ce mode.
function offerCodeFor(mode, countryCode) {
  const country = Object.prototype.hasOwnProperty.call(OFFERS, countryCode) ? OFFERS[countryCode] : null;
  const offer = country && country[mode];
  return offer ? (process.env[offer.env] || offer.code) : null;
}

module.exports = { offerCodeFor };
