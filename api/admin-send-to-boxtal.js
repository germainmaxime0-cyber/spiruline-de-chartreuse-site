// Envoie une commande "à traiter" vers Boxtal pour créer réellement l'expédition (déclenché
// manuellement depuis /admin.html, jamais automatiquement à la réception du paiement).
// N'envoie aucun email au client : le numéro de suivi n'est pas encore disponible à ce stade.
// C'est le webhook Boxtal (api/boxtal-webhook.js) qui enverra l'email dès que Boxtal transmettra
// le vrai numéro de suivi (événement TRACKING_CHANGED).
//
// Variables d'environnement à configurer (voir aussi api/_boxtal.js) — des valeurs par défaut
// confirmées par le support Boxtal sont déjà en place pour la France, mais restent modifiables :
//   BOXTAL_OFFER_CODE_RELAIS     — défaut "CHRP-Chrono2ShopDirect" (Chronopost, point relais France)
//   BOXTAL_OFFER_CODE_DOMICILE   — défaut "POFR-ColissimoAccess" (Colissimo domicile sans signature)
//   BOXTAL_OFFER_ID_RELAIS / BOXTAL_OFFER_ID_DOMICILE
//                                — uniquement si vous avez un contrat direct Colissimo/Lettre suivie
//                                  rattaché à votre compte Boxtal (shippingOfferId) — pas votre cas
//                                  d'après le support Boxtal, ces variables ne servent probablement pas.
//   BOXTAL_CONTENT_CATEGORY_ID  — optionnel, id de catégorie de contenu (GET /content-category)
//
// Dimensions du colis choisies selon le poids de spiruline commandé (données par le client) :
//   < 500g de spiruline       -> 25x20x20 cm
//   500g à 1kg de spiruline   -> 50x20x20 cm
//   > 1kg de spiruline        -> 50x50x20 cm

function packageDimensionsCm(poidsSpirulineKg) {
  if (poidsSpirulineKg == null || poidsSpirulineKg < 0.5) return { length: 25, width: 20, height: 20 };
  if (poidsSpirulineKg <= 1) return { length: 50, width: 20, height: 20 };
  return { length: 50, width: 50, height: 20 };
}

const { requireAuth } = require('./_auth');
const { getOrder, updateOrder } = require('./_orders');
const { boxtalRequest } = require('./_boxtal');
const { sendEmail } = require('./_mailer');
const { shipmentSentHtml } = require('./_order-email');
const { getCountry } = require('./_catalog');
const { offerCodeFor } = require('./_boxtal-offers');

// Le nom exact du champ contenant le numéro de suivi n'est pas garanti à 100% sans un premier
// envoi réel pour vérifier la réponse Boxtal : on tente de nombreux emplacements plausibles,
// et console.log la réponse brute (création + relecture) pour ajuster si besoin.
function extractTrackingNumber(content) {
  if (!content) return null;
  const parcel = content.parcels && content.parcels[0];
  return (
    content.trackingNumber ||
    content.tracking_number ||
    content.trackingCode ||
    content.tracking_code ||
    content.carrierTrackingNumber ||
    (parcel && (parcel.trackingNumber || parcel.tracking_number || parcel.trackingCode || parcel.tracking_code)) ||
    (content.tracking && (content.tracking.number || content.tracking.trackingNumber)) ||
    (content.documents && content.documents.tracking && content.documents.tracking.number) ||
    null
  );
}

const SENDER = {
  type: 'BUSINESS',
  contact: {
    email: 'contact@spirulinedechartreuse.com',
    phone: '+33659799633',
    company: "GAEC Char'Algue",
    firstName: 'Renaud',
    lastName: 'Stalinski',
  },
  location: {
    number: '458',
    street: 'Rue de la Grande Terre',
    city: 'Le Touvet',
    postalCode: '38660',
    countryIsoCode: 'FR',
  },
};

// Hors de France, l'étiquette peut être créée à la main sur Boxtal : c'est obligatoire quand le colis
// passe la douane (Suisse), et possible en secours ailleurs. Ici, on enregistre seulement le numéro
// de suivi obtenu, on passe la commande en « envoyée » et on prévient le client.
async function recordManualShipment(order, trackingNumber, res) {
  const number = String(trackingNumber || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8,30}$/.test(number)) {
    return res.status(400).json({ error: 'Pour l\'étranger, créez l\'envoi sur Boxtal puis saisissez ici son numéro de suivi' });
  }
  if (order.status !== 'a_traiter' && order.status !== 'erreur') {
    return res.status(400).json({ error: 'Cette commande n\'est pas à expédier' });
  }
  const updated = await updateOrder(order.id, { status: 'envoye', boxtal: { manuel: true, trackingNumber: number } });
  let emailSent = false;
  if (updated.email) {
    try {
      await sendEmail({
        to: updated.email,
        subject: `Votre commande n°${updated.numeroCommande} est expédiée`,
        html: shipmentSentHtml({
          ...updated,
          trackingNumber: number,
          trackingUrl: order.modeLivraisonCle === 'relais'
            ? `https://www.chronopost.fr/tracking-no-cms/suivi-page?listeNumeros=${number}`
            : `https://www.laposte.fr/outils/suivre-vos-envois?code=${number}`,
        }),
      });
      emailSent = true;
    } catch (emailErr) {
      console.error('Échec de l\'envoi de l\'email de suivi', order.id, emailErr);
    }
  }
  return res.status(200).json({ order: updated, emailSent });
}

function normalizePhone(phone) {
  const digits = (phone || '').replace(/[^0-9+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.startsWith('0')) return `+33${digits.slice(1)}`;
  return digits;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Méthode non autorisée' });
  }
  if (!requireAuth(req, res)) return;

  const { orderId, trackingNumber: manualTrackingNumber } = req.body || {};
  const order = orderId && (await getOrder(orderId));
  if (!order) {
    return res.status(404).json({ error: 'Commande introuvable' });
  }

  const countryCode = (order.adresse && order.adresse.pays) || 'FR';
  const abroad = order.modeLivraisonCle !== 'retrait' && countryCode !== 'FR';
  if (abroad && (manualTrackingNumber || (getCountry(countryCode) || {}).customs)) {
    return recordManualShipment(order, manualTrackingNumber, res);
  }

  const isRelais = order.modeLivraisonCle === 'relais';
  const offerCode = offerCodeFor(isRelais ? 'relais' : 'domicile', countryCode);
  // Les identifiants de contrat direct ne concernent que la France.
  const offerId = countryCode !== 'FR' ? null : isRelais ? process.env.BOXTAL_OFFER_ID_RELAIS : process.env.BOXTAL_OFFER_ID_DOMICILE;

  if (!offerCode && !offerId) {
    return res.status(500).json({ error: `Identifiant d'offre Boxtal (code ou id) non configuré pour le mode "${order.modeLivraisonCle}"` });
  }
  if (order.modeLivraisonCle === 'relais' && !order.pointRelaisCode) {
    return res.status(400).json({ error: 'Point relais manquant sur cette commande' });
  }

  const shipment = {
    fromAddress: SENDER,
    toAddress: {
      type: 'RESIDENTIAL',
      contact: {
        email: order.email,
        phone: normalizePhone(order.telephone),
        firstName: order.prenom,
        lastName: order.nom,
      },
      location: {
        street: order.adresse.rue,
        city: order.adresse.ville,
        postalCode: order.adresse.codePostal,
        countryIsoCode: order.adresse.pays || 'FR',
      },
    },
    packages: [
      {
        type: 'PARCEL',
        weight: order.poidsColisKg,
        ...packageDimensionsCm(order.poidsSpirulineKg),
        value: { value: order.montantTotalEur || 0, currency: 'EUR' },
        ...(process.env.BOXTAL_CONTENT_CATEGORY_ID
          ? { content: { id: process.env.BOXTAL_CONTENT_CATEGORY_ID, description: 'Compléments alimentaires à base de spiruline' } }
          : {}),
      },
    ],
  };
  if (order.modeLivraisonCle === 'relais') {
    shipment.pickupPointCode = order.pointRelaisCode;
  }

  try {
    const data = await boxtalRequest('/shipping/v3.1/shipping-order', {
      method: 'POST',
      body: {
        shipment,
        ...(offerId ? { shippingOfferId: offerId } : { shippingOfferCode: offerCode }),
      },
    });

    console.log('Réponse Boxtal shipping-order (création) :', JSON.stringify(data.content));
    const trackingNumber = extractTrackingNumber(data.content);
    // Le numéro de suivi est quasiment toujours absent à ce stade (statut "PENDING" à la création,
    // confirmé par test réel) : aucun email n'est envoyé ici. C'est le webhook Boxtal
    // (api/boxtal-webhook.js, événement TRACKING_CHANGED) qui enverra l'email au client dès que le
    // numéro de suivi sera réellement transmis par Boxtal.

    const updated = await updateOrder(order.id, {
      status: 'envoye',
      boxtal: { shippingOrderId: data.content.id, status: data.content.status, trackingNumber },
    });

    return res.status(200).json({ order: updated });
  } catch (err) {
    console.error('Erreur envoi commande à Boxtal :', order.id, err.status, err.data || err.message);
    const updated = await updateOrder(order.id, {
      status: 'erreur',
      boxtal: { error: (err.data && JSON.stringify(err.data)) || err.message },
    });
    return res.status(502).json({ error: 'Échec de la création de l\'expédition Boxtal', order: updated });
  }
};
