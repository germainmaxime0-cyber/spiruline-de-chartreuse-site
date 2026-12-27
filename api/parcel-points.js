// Fonction serverless Vercel — recherche des points relais Boxtal proches d'une adresse,
// pour que le client en choisisse un dans commander.html sans exposer les identifiants Boxtal au navigateur.
//
// Utilise /shipping/v3.2/parcel-point-by-shipping-offer, qui filtre directement par shippingOfferCode :
// ça garantit que les points retournés sont bien compatibles avec l'offre réellement achetée
// (pas besoin de deviner un nom de réseau transporteur séparément).
//
// Les codes d'offre par pays sont dans _boxtal-offers.js.

const { boxtalRequest } = require('./_boxtal');
const { offerCodeFor } = require('./_boxtal-offers');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }

  const { street, city, postalCode, countryIsoCode } = req.query;
  if (!postalCode || !city) {
    return res.status(400).json({ error: 'Code postal et ville requis' });
  }

  const country = String(countryIsoCode || 'FR').toUpperCase();
  const offerCode = offerCodeFor('relais', country);
  if (!offerCode) {
    return res.status(400).json({ error: 'Pas de point relais dans ce pays' });
  }

  const params = new URLSearchParams({
    city,
    postalCode,
    countryIsoCode: country,
    operationType: 'ARRIVAL',
    shippingOfferCode: offerCode,
  });
  if (street) params.set('street', street);

  try {
    const data = await boxtalRequest(`/shipping/v3.2/parcel-point-by-shipping-offer?${params.toString()}`);
    const points = (data.content || []).map((entry) => ({
      code: entry.parcelPoint.code,
      name: entry.parcelPoint.name,
      distanceM: entry.distanceFromSearchLocation,
      location: entry.parcelPoint.location,
    }));
    return res.status(200).json({ points });
  } catch (err) {
    console.error('Erreur recherche points relais Boxtal :', err.status, err.data || err.message);
    return res.status(502).json({ error: 'Recherche de points relais indisponible' });
  }
};
