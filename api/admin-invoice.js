// Télécharge la facture ou l'avoir PDF d'une commande suisse depuis /admin.html.
// Si la facture d'une commande payée n'a pas pu être émise au moment du paiement, elle l'est ici.

const { requireAuth } = require('./_auth');
const { getOrder } = require('./_orders');
const { needsInvoice, issueInvoice, buildInvoicePdf } = require('./_invoice');

module.exports = async (req, res) => {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }
  if (!requireAuth(req, res)) return;

  const { orderId, type } = req.query;
  const kind = type === 'avoir' ? 'avoir' : 'facture';
  let order = orderId && (await getOrder(orderId));
  if (!order || !needsInvoice(order)) {
    return res.status(404).json({ error: 'Aucune facture pour cette commande' });
  }

  try {
    if (kind === 'facture' && !order.facture && order.status !== 'annulee') order = await issueInvoice(order);
    if (!order[kind]) {
      return res.status(404).json({ error: 'Ce document n\'existe pas pour cette commande' });
    }
    const { filename, buffer } = await buildInvoicePdf(order, kind);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(200).send(buffer);
  } catch (err) {
    console.error('Échec de la facture', orderId, err);
    return res.status(500).json({ error: 'La facture n\'a pas pu être créée' });
  }
};
