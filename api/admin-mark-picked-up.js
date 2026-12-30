// Marque une commande en retrait à la ferme comme remise au client (depuis /admin.html). Sans cette
// étape, une commande en retrait resterait "a_traiter" pour toujours : elle ne passe jamais par Boxtal.
// Aucun email n'est envoyé au client.

const { requireAuth } = require('./_auth');
const { getOrder, updateOrder } = require('./_orders');

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }
  if (!requireAuth(req, res)) return;

  const { orderId } = req.body || {};
  const order = orderId && (await getOrder(orderId));
  if (!order) {
    return res.status(404).json({ error: 'Commande introuvable' });
  }
  if (order.modeLivraisonCle !== 'retrait' || order.status !== 'a_traiter') {
    return res.status(400).json({ error: 'Cette commande n\'est pas un retrait à remettre' });
  }

  const updated = await updateOrder(order.id, { status: 'remise', remiseLe: new Date().toISOString() });
  return res.status(200).json({ order: updated });
};
