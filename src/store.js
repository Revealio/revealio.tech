import crypto from 'node:crypto';

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24h

const secrets = new Map();
const paymentAddresses = new Map(); // id -> { address, amount, chainId, paidAt?, createdAt }

function generateId() {
  return crypto.randomBytes(24).toString('base64url');
}

function get(id) {
  const entry = secrets.get(id);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    secrets.delete(id);
    paymentAddresses.delete(id);
    return null;
  }
  return entry;
}

function set(id, data) {
  const ttlMs = Math.min(
    Number(data.ttlMs) ?? DEFAULT_TTL_MS,
    7 * 24 * 60 * 60 * 1000
  );
  const now = Date.now();
  secrets.set(id, {
    iv: data.iv ?? '',
    ciphertext: data.ciphertext ?? '',
    expiresAt: now + ttlMs,
    createdAt: now,
    requiresPayment: !!data.requiresPayment,
  });
  return secrets.get(id);
}

function update(id, data) {
  const entry = secrets.get(id);
  if (!entry) return null;
  if (data.iv != null) entry.iv = data.iv;
  if (data.ciphertext != null) entry.ciphertext = data.ciphertext;
  if (data.requiresPayment != null) entry.requiresPayment = !!data.requiresPayment;
  return entry;
}

function consume(id) {
  const entry = secrets.get(id);
  if (!entry) return null;
  secrets.delete(id);
  paymentAddresses.delete(id);
  return entry;
}

const REQUIRED_CONFIRMATIONS = 5;

function setPayment(id, address, amount, chainId, opts = {}) {
  paymentAddresses.set(id, {
    address,
    amount,
    chainId,
    baseAmount: opts.baseAmount ?? amount,
    feePercent: opts.feePercent ?? 0,
    asset: opts.asset ?? 'ETH',
    tokenContract: opts.tokenContract ?? null,
    creatorAddress: opts.creatorAddress ?? null,
    factoryAddress: opts.factoryAddress ?? null,
    paidAt: null,
    createdAt: Date.now(),
    firstBlockWhenBalanceMet: null,
    confirmations: 0,
  });
}

function updatePaymentConfirmations(id, firstBlock, confirmations) {
  const p = paymentAddresses.get(id);
  if (!p) return;
  if (firstBlock != null) p.firstBlockWhenBalanceMet = firstBlock;
  if (confirmations != null) p.confirmations = confirmations;
}

function updatePaymentAddress(id, address) {
  const p = paymentAddresses.get(id);
  if (!p) return null;
  p.address = address;
  return p;
}

function getPayment(id) {
  return paymentAddresses.get(id) || null;
}

function markPaid(id) {
  const p = paymentAddresses.get(id);
  if (!p) return false;
  p.paidAt = Date.now();
  return true;
}

function isPaid(id) {
  const p = paymentAddresses.get(id);
  return p?.paidAt != null;
}

function getPendingPayments() {
  const out = [];
  for (const [id, p] of paymentAddresses) {
    if (p.paidAt == null && secrets.has(id)) out.push({ id, ...p });
  }
  return out;
}

export default {
  generateId,
  get,
  set,
  update,
  consume,
  setPayment,
  updatePaymentConfirmations,
  updatePaymentAddress,
  getPayment,
  markPaid,
  isPaid,
  getPendingPayments,
  REQUIRED_CONFIRMATIONS,
};
