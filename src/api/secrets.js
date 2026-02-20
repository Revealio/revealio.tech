import store from '../store.js';
import { getOrCreatePaymentFor, CHAINS } from './payment.js';
import { getPaymentTxHash } from '../payment/monitor.js';

const REQUIRED_CONFIRMATIONS = store.REQUIRED_CONFIRMATIONS ?? 5;

function paymentPayload(payment, txHash = null) {
  if (!payment) return null;
  return {
    address: payment.address,
    amount: payment.amount,
    chainId: payment.chainId,
    chainName: CHAINS[payment.chainId]?.name,
    feePercent: payment.feePercent ?? 0,
    asset: payment.asset ?? 'ETH',
    confirmations: payment.confirmations ?? 0,
    requiredConfirmations: REQUIRED_CONFIRMATIONS,
    ...(txHash != null && { txHash }),
  };
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' https://api.coingecko.com",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export function register(app) {
  // Créer un secret: soit body complet (iv, ciphertext), soit réservation d'id puis PUT
  app.post('/api/secrets', async (req, res) => {
    const { id: clientId, iv, ciphertext, ttlMinutes } = req.body || {};
    if (iv && ciphertext) {
      const id = clientId && /^[A-Za-z0-9_-]{32}$/.test(clientId) ? clientId : store.generateId();
      if (clientId && store.get(id)) return res.status(409).json({ error: 'id déjà utilisé' });
      const ttlMs = ttlMinutes ? ttlMinutes * 60 * 1000 : undefined;
      if (req.body.requirePayment) {
        const chainId = req.body.paymentChainId != null ? Number(req.body.paymentChainId) : undefined;
        const payment = await getOrCreatePaymentFor(id, req.body.paymentAmount || '0.001', req.body.paymentAsset || 'ETH', chainId, { creatorAddress: req.body.creatorWallet });
        if (!payment) return res.status(400).json({ error: 'Payment required but not configured. Set MNEMONIC in server .env.' });
      }
      store.set(id, { iv, ciphertext, ttlMs, requiresPayment: !!req.body.requirePayment });
      const baseUrl = (req.get('x-forwarded-proto') && req.get('x-forwarded-host'))
        ? `${req.get('x-forwarded-proto')}://${req.get('x-forwarded-host')}`
        : `${req.protocol}://${req.get('host')}`;
      const entry = store.get(id);
      const payload = { id, url: `${baseUrl}/s/${id}`, expiresAt: entry.expiresAt };
      if (req.body.requirePayment) {
        const payment = store.getPayment(id);
        if (payment) payload.payment = paymentPayload(payment);
      }
      res.set('Cache-Control', 'no-store');
      return res.status(201).json(payload);
    }
    // Réservation d'id pour chiffrement côté client (AAD = id)
    const id = store.generateId();
    const ttl = req.body?.ttlMinutes ?? ttlMinutes;
    const ttlMs = Math.min(
      (ttl ? ttl * 60 * 1000 : DEFAULT_TTL_MS),
      7 * 24 * 60 * 60 * 1000
    );
    store.set(id, { iv: '', ciphertext: '', ttlMs: ttlMs, requiresPayment: !!req.body?.requirePayment });
    if (req.body?.requirePayment) {
      const chainId = req.body.paymentChainId != null ? Number(req.body.paymentChainId) : undefined;
      const payment = await getOrCreatePaymentFor(id, req.body.paymentAmount || '0.001', req.body.paymentAsset || 'ETH', chainId, { creatorAddress: req.body.creatorWallet });
      if (!payment) {
        store.consume(id);
        return res.status(400).json({ error: 'Payment required but not configured. Set MNEMONIC in server .env.' });
      }
    }
    const baseUrl = (req.get('x-forwarded-proto') && req.get('x-forwarded-host'))
      ? `${req.get('x-forwarded-proto')}://${req.get('x-forwarded-host')}`
      : `${req.protocol}://${req.get('host')}`;
    const payload = { id, url: `${baseUrl}/s/${id}`, expiresAt: Date.now() + (ttlMs || 86400000), ttlMs };
    if (req.body?.requirePayment) {
      const payment = store.getPayment(id);
      if (payment) payload.payment = paymentPayload(payment);
    }
    res.set('Cache-Control', 'no-store');
    return res.status(201).json(payload);
  });

  // Envoi du ciphertext après réservation (client chiffre avec cet id)
  app.put('/api/secrets/:id', (req, res) => {
    const id = req.params.id;
    const { iv, ciphertext } = req.body || {};
    const entry = store.get(id);
    if (!entry) return res.status(404).json({ error: 'Secret introuvable ou expiré' });
    if (entry.ciphertext && entry.ciphertext.length > 0) return res.status(409).json({ error: 'Déjà envoyé' });
    if (!iv || !ciphertext) return res.status(400).json({ error: 'iv et ciphertext requis' });
    store.update(id, { iv, ciphertext });
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  // Récupérer le secret une seule fois (puis suppression)
  app.get('/api/secrets/:id', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    const id = req.params.id;
    const entry = store.get(id);
    if (!entry || !entry.ciphertext) {
      return res.status(404).json({ error: 'Secret introuvable ou expiré' });
    }
    if (!!entry.requiresPayment && !store.isPaid(id)) {
      const payment = store.getPayment(id);
      return res.status(402).json({
        error: 'Payment required',
        payment: payment ? paymentPayload(payment) : { amount: '—', address: '', chainId: 0, chainName: '', feePercent: 0, asset: 'ETH', confirmations: 0, requiredConfirmations: REQUIRED_CONFIRMATIONS },
      });
    }
    const payment = store.getPayment(id);
    const payload = { iv: entry.iv, ciphertext: entry.ciphertext };
    if (entry.requiresPayment && payment) {
      const txHash = await getPaymentTxHash(id, payment);
      payload.payment = paymentPayload(payment, txHash);
    }
    store.consume(id);
    res.json(payload);
  });

  // Statut (pour la page reveal: payé ou pas, sans révéler le secret)
  app.get('/api/secrets/:id/status', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = req.params.id;
    const entry = store.get(id);
    if (!entry || !entry.ciphertext) {
      return res.status(404).json({ error: 'Secret introuvable ou déjà ouvert' });
    }
    store.extendExpiryForPaymentView(id);
    const paid = store.isPaid(id);
    const payment = store.getPayment(id);
    const needsPayment = !!entry.requiresPayment && !paid;
    let paymentData = null;
    if (needsPayment && payment) paymentData = paymentPayload(payment);
    else if (needsPayment) paymentData = { amount: '—', address: '', chainId: 0, chainName: '', feePercent: 0, asset: 'ETH', confirmations: 0, requiredConfirmations: REQUIRED_CONFIRMATIONS };
    else if (payment) {
      paymentData = paymentPayload(payment, await getPaymentTxHash(id, payment));
    }
    res.json({ exists: true, paid: !needsPayment, payment: paymentData });
  });
}

export function getCsp() {
  return CSP;
}
