// Indique si un client est connecté (utilisé par commander.html pour afficher ou non le champ code promo).

const { getLoggedInEmail } = require('./_customer-auth');
const { getCustomer, toPublicProfile } = require('./_customers');
const { isFirstOrderEligible } = require('./_first-order');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }

  const email = getLoggedInEmail(req);
  if (!email) {
    return res.status(200).json({ loggedIn: false });
  }

  const customer = await getCustomer(email);
  if (!customer) {
    return res.status(200).json({ loggedIn: false });
  }

  // hasOrdered sert au panier pour afficher ou non « -10 % sur votre 1re commande » : on tient compte
  // aussi des commandes passées sans compte ou avec un autre compte (même email/téléphone/adresse).
  const eligible = await isFirstOrderEligible(customer);
  return res.status(200).json({ loggedIn: true, ...toPublicProfile(customer), hasOrdered: !eligible, welcomeUsedByHousehold: !customer.hasOrdered && !eligible });
};
