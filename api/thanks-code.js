// Page de remerciement après un paiement par carte : renvoie le code -10 % pour la prochaine
// commande. Le code n'est donné que si Stripe confirme que CETTE session est bien payée,
// et c'est toujours le même code pour une session donnée (le webhook envoie le même par email).

const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
const { getOrCreateThanksCode, THANKS_PERCENT_OFF } = require('./_thanks-code');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }

  const sessionId = req.query && req.query.session_id;
  if (!sessionId || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    return res.status(400).json({ error: 'Session invalide' });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.payment_status !== 'paid') {
      return res.status(200).json({ code: null });
    }
    const code = await getOrCreateThanksCode(session.id);
    return res.status(200).json({ code, percentOff: THANKS_PERCENT_OFF });
  } catch (err) {
    console.error('Code merci : session introuvable', err.message);
    return res.status(200).json({ code: null });
  }
};
