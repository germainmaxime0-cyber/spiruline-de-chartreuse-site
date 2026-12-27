// Marque une commande payée par chèque/virement comme réglée (depuis /admin.html), une fois le
// chèque encaissé ou le virement reçu. Fait passer la commande de "en_attente_paiement" à
// "a_traiter", pour qu'elle apparaisse comme prête à expédier/envoyer vers Boxtal.

const { requireAuth } = require('./_auth');
const { getOrder, updateOrder } = require('./_orders');
const { sendEmail, businessEmail } = require('./_mailer');
const { invoiceHtml } = require('./_order-email');
const { issueInvoice, invoiceAttachments } = require('./_invoice');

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
  if (order.status !== 'en_attente_paiement') {
    return res.status(400).json({ error: 'Cette commande n\'est pas en attente de paiement' });
  }

  let updated = await updateOrder(order.id, { status: 'a_traiter', payeLe: new Date().toISOString() });

  // Commande suisse : la facture est émise à la réception du règlement et envoyée au client.
  // Un échec ne doit pas bloquer la validation du paiement : la facture reste à créer depuis /admin.html.
  try {
    updated = await issueInvoice(updated);
    const attachments = await invoiceAttachments(updated);
    if (attachments.length) {
      const subject = `Facture de votre commande n°${updated.numeroCommande}`;
      if (updated.email) await sendEmail({ to: updated.email, subject, html: invoiceHtml(updated), attachments });
      await sendEmail({ to: businessEmail(), subject: `Facture ${updated.facture.numero}, commande n°${updated.numeroCommande}`, html: invoiceHtml(updated), attachments });
    }
  } catch (err) {
    console.error('Facture non émise ou non envoyée pour', order.id, err);
  }
  return res.status(200).json({ order: updated });
};
