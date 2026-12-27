// Factures et avoirs PDF des ventes hors de l'Union européenne (Suisse) : vente hors taxes, exonérée de
// TVA française. Les autres pays ne sont pas concernés : leurs factures ne passent pas par le site.
//
// - Une facture est émise une seule fois, au moment où le paiement est confirmé.
// - Une commande facturée puis annulée donne lieu à un avoir ; la facture d'origine n'est jamais modifiée.
// - Factures et avoirs partagent une même numérotation continue par année (ex. CH2027-0001).
// Le PDF n'est pas stocké : il est reconstruit à l'identique à partir de la commande enregistrée.

const { kv } = require('@vercel/kv');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { getCountry } = require('./_catalog');
const { updateOrder } = require('./_orders');

const SELLER = {
  name: "GAEC Char'Algue",
  tradeName: 'Spiruline de Chartreuse',
  legalForm: "Groupement Agricole d'Exploitation en Commun (GAEC)",
  capital: '', // montant du capital social, ex. '10 000 €' : ajouté sur la facture dès qu'il est renseigné
  street: '458 Rue de la Grande Terre',
  city: '38660 Le Touvet, France',
  siret: '830 441 218 00013',
  vat: 'FR13830441218',
  email: 'contact@spirulinedechartreuse.com',
  phone: '06 59 79 96 33',
};
const PAYMENT_LABELS = { carte: 'carte bancaire', virement: 'virement bancaire' };

function needsInvoice(order) {
  const country = order && order.adresse && getCountry(order.adresse.pays);
  return !!(country && country.customs) && order.modeLivraisonCle !== 'retrait';
}

async function nextNumber(date) {
  const year = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric' }).format(date);
  const seq = await kv.incr(`invoice-counter:CH${year}`);
  return `CH${year}-${String(seq).padStart(4, '0')}`;
}

// Attribue un numéro de facture à une commande payée, puis renvoie la commande à jour.
async function issueInvoice(order) {
  if (!needsInvoice(order) || order.facture || order.status === 'en_attente_paiement') return order;
  const now = new Date();
  return updateOrder(order.id, { facture: { numero: await nextNumber(now), date: now.toISOString() } });
}

// Attribue un numéro d'avoir à une commande facturée puis annulée.
async function issueCreditNote(order) {
  if (!order.facture || order.avoir) return order;
  const now = new Date();
  return updateOrder(order.id, { avoir: { numero: await nextNumber(now), date: now.toISOString() } });
}

const formatDate = (iso) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso));
const formatEur = (n) => `${n.toFixed(2).replace('.', ',')} €`;
const round2 = (n) => Math.round(n * 100) / 100;

// Les polices PDF standard ne connaissent que l'alphabet latin occidental : les autres lettres accentuées
// perdent leur accent (ő -> o), et ce qui reste inconnu devient « ? ».
const PLAIN_LETTERS = { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd', ı: 'i' };
function safeText(font, value) {
  const known = new Set(font.getCharacterSet());
  return [...String(value == null ? '' : value).normalize('NFC').replace(/\s+/g, ' ')].map((ch) => {
    if (known.has(ch.codePointAt(0))) return ch;
    const base = PLAIN_LETTERS[ch] || ch.normalize('NFD')[0];
    return known.has(base.codePointAt(0)) ? base : '?';
  }).join('');
}

function wrapText(font, text, size, maxWidth) {
  const lines = [];
  let line = '';
  for (let word of text.split(' ')) {
    while (font.widthOfTextAtSize(word, size) > maxWidth) {
      let n = word.length - 1;
      while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > maxWidth) n -= 1;
      if (line) { lines.push(line); line = ''; }
      lines.push(word.slice(0, n));
      word = word.slice(n);
    }
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > maxWidth) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// kind : 'facture' ou 'avoir'. Renvoie { filename, buffer }.
async function buildInvoicePdf(order, kind = 'facture') {
  const isCredit = kind === 'avoir';
  const doc = order[kind];
  if (!doc) throw new Error(`Aucun document « ${kind} » pour la commande ${order.id}`);
  const sign = isCredit ? -1 : 1;

  const pdf = await PDFDocument.create();
  const title = `${isCredit ? 'Avoir' : 'Facture'} ${doc.numero}`;
  pdf.setTitle(title);
  pdf.setAuthor(SELLER.name);
  pdf.setCreationDate(new Date(doc.date));
  pdf.setModificationDate(new Date(doc.date));
  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const green = rgb(0.055, 0.486, 0.455);
  const dark = rgb(0.16, 0.16, 0.16);
  const grey = rgb(0.42, 0.42, 0.42);
  const LEFT = 50;
  const RIGHT = 545;

  const text = (value, x, y, { font = regular, size = 10, color = dark, right = false } = {}) => {
    const t = safeText(font, value);
    page.drawText(t, { x: right ? x - font.widthOfTextAtSize(t, size) : x, y, size, font, color });
  };
  const paragraph = (value, x, y, width, opts = {}) => {
    const { font = regular, size = 10 } = opts;
    for (const line of wrapText(font, safeText(font, value), size, width)) { text(line, x, y, opts); y -= size + 4; }
    return y;
  };
  const rule = (y, color = rgb(0.85, 0.83, 0.79)) => page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 0.8, color });

  // Vendeur et références
  text(SELLER.tradeName, LEFT, 785, { font: bold, size: 16, color: green });
  let y = 766;
  for (const line of [
    SELLER.name,
    SELLER.legalForm + (SELLER.capital ? `, capital social ${SELLER.capital}` : ''),
    SELLER.street, SELLER.city,
    `SIRET ${SELLER.siret}`, `TVA ${SELLER.vat}`,
    `${SELLER.email}, ${SELLER.phone}`,
  ]) y = paragraph(line, LEFT, y, 280, { size: 9, color: grey });

  text(isCredit ? 'AVOIR' : 'FACTURE', RIGHT, 785, { font: bold, size: 18, right: true });
  let ry = 766;
  const refs = [`N° ${doc.numero}`, `Date d'émission : ${formatDate(doc.date)}`, `Commande n° ${order.numeroCommande} du ${formatDate(order.createdAt)}`];
  if (isCredit) refs.push(`Annule la facture n° ${order.facture.numero}`, `du ${formatDate(order.facture.date)}`);
  for (const line of refs) { text(line, RIGHT, ry, { size: 10, right: true }); ry -= 14; }

  // Client
  y = Math.min(y, ry) - 16;
  text('Client et adresse de livraison', LEFT, y, { font: bold, size: 10, color: green });
  y -= 16;
  const adresse = order.adresse;
  for (const line of [
    `${order.prenom || ''} ${order.nom || ''}`.trim(), adresse.rue,
    `${adresse.codePostal} ${adresse.ville}`, getCountry(adresse.pays).name,
  ]) y = paragraph(line, LEFT, y, 300);

  // Lignes
  y -= 14;
  text('Désignation', LEFT, y, { font: bold, size: 9 });
  text('Qté', 355, y, { font: bold, size: 9, right: true });
  text('Prix unitaire HT', 455, y, { font: bold, size: 9, right: true });
  text('Total HT', RIGHT, y, { font: bold, size: 9, right: true });
  y -= 8;
  rule(y, green);
  y -= 16;
  let subtotal = 0;
  for (const item of order.contenu) {
    if (typeof item.prixUnitaireEur !== 'number') throw new Error(`Prix manquant sur une ligne de la commande ${order.id}`);
    const lineTotal = round2(item.prixUnitaireEur * item.quantite);
    subtotal = round2(subtotal + lineTotal);
    const top = y;
    y = paragraph(item.description, LEFT, y, 270);
    text(String(item.quantite), 355, top, { right: true });
    text(formatEur(item.prixUnitaireEur), 455, top, { right: true });
    text(formatEur(sign * lineTotal), RIGHT, top, { right: true });
    y -= 4;
  }
  rule(y + 6);
  y -= 12;

  // Totaux. La réduction est l'écart avec le montant réellement payé, arrondis compris.
  const shipping = order.fraisLivraisonEur || 0;
  const total = order.montantTotalEur;
  const discount = round2(subtotal + shipping - total);
  const rows = [['Sous-total produits HT', sign * subtotal]];
  if (discount) rows.push([`Réduction${order.reductionPourcent ? ` ${order.reductionPourcent} %` : ''}`, -sign * discount]);
  rows.push(['Livraison HT', sign * shipping], ['Total HT', sign * total], ['TVA (0 %, exonérée)', 0]);
  for (const [label, amount] of rows) {
    text(label, 455, y, { right: true });
    text(formatEur(amount), RIGHT, y, { right: true });
    y -= 16;
  }
  text(isCredit ? 'Total de l\'avoir' : 'Total payé', 455, y - 2, { font: bold, size: 12, right: true });
  text(formatEur(sign * total), RIGHT, y - 2, { font: bold, size: 12, right: true, color: green });
  y -= 40;

  // Mentions
  const payment = PAYMENT_LABELS[order.modePaiement] || 'carte bancaire';
  const mentions = ["Exonération de TVA, article 262 I du Code général des impôts : exportation hors de l'Union européenne."];
  if (isCredit) mentions.push(`Commande annulée. Paiement d'origine : ${payment}.`);
  else {
    mentions.push(
      `Facture acquittée par ${payment} le ${formatDate(order.payeLe || order.createdAt)}. Escompte pour paiement anticipé : néant.`,
      `Vente de biens. Contenu : spiruline alimentaire. Origine des marchandises : France.${order.poidsColisKg ? ` Poids du colis : ${order.poidsColisKg.toFixed(2).replace('.', ',')} kg.` : ''}`,
      "Droits de douane, TVA suisse et frais de dédouanement éventuels non compris, à la charge de l'acheteur.",
    );
  }
  for (const m of mentions) y = paragraph(m, LEFT, y, RIGHT - LEFT, { size: 9, color: grey }) - 3;

  return { filename: `${kind}-${doc.numero}.pdf`, buffer: Buffer.from(await pdf.save()) };
}

// Pièce jointe au format attendu par _mailer.js. Une facture en échec ne doit jamais bloquer un email de
// commande : on loggue, et le document reste téléchargeable depuis /admin.html.
async function invoiceAttachments(order, kind = 'facture') {
  if (!order[kind]) return [];
  try {
    const { filename, buffer } = await buildInvoicePdf(order, kind);
    return [{ filename, content: buffer.toString('base64') }];
  } catch (err) {
    console.error(`Échec de la création du PDF « ${kind} »`, order.id, err);
    return [];
  }
}

module.exports = { needsInvoice, issueInvoice, issueCreditNote, buildInvoicePdf, invoiceAttachments };
