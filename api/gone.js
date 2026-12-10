// Répond « 410 Gone » (page supprimée définitivement) aux anciennes adresses
// de l'ancien WordPress piraté (pages de spam casino, ?p=..., wp-login...).
// Google retire plus vite de son index une page en 410 qu'une page en 404.
module.exports = (req, res) => {
  res.statusCode = 410;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.end(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page supprimée – Spiruline de Chartreuse</title></head><body style="font-family:sans-serif;text-align:center;padding:4rem 1rem;background:#F0EBE0;color:#1e4d20"><h1>Cette page n'existe plus</h1><p>Elle a été supprimée définitivement.</p><p><a href="/" style="color:#2d5a27">Retour à l'accueil de Spiruline de Chartreuse</a></p></body></html>`);
};
