import * as crypto from '/js/crypto.js';

const id = (() => {
  const m = location.pathname.match(/^\/s\/([A-Za-z0-9_-]+)$/);
  return m ? m[1] : null;
})();

const msg = document.getElementById('msg');
const paymentOverlay = document.getElementById('paymentOverlay');
const amountEl = document.getElementById('amount');
const payAddressEl = document.getElementById('pay-address');
const copyAddressBtn = document.getElementById('copy-address');
const revealBtn = document.getElementById('reveal');
const contentDiv = document.getElementById('content');
const plaintextEl = document.getElementById('plaintext');
const copySecretBtn = document.getElementById('copy-secret');
const txLinkWrap = document.getElementById('txLinkWrap');
const txLink = document.getElementById('txLink');
const txLinkWrapContent = document.getElementById('txLinkWrapContent');
const txLinkContent = document.getElementById('txLinkContent');

const TX_EXPLORER_URLS = {
  1: 'https://etherscan.io/tx/',
  10: 'https://optimistic.etherscan.io/tx/',
  42161: 'https://arbiscan.io/tx/',
  8453: 'https://basescan.org/tx/',
};

function getTxUrl(payment) {
  if (!payment?.txHash) return null;
  const base = TX_EXPLORER_URLS[payment.chainId];
  return base ? base + payment.txHash : null;
}

function showTxLinkBelowReveal(payment) {
  const url = getTxUrl(payment);
  if (!url || !txLink || !txLinkWrap) return;
  txLink.href = url;
  txLink.textContent = payment.chainName ? `View transaction on ${payment.chainName}` : 'View transaction';
  txLinkWrap.classList.remove('hidden');
}

function showTxLinkBelowContent(payment) {
  const url = getTxUrl(payment);
  if (!url || !txLinkContent || !txLinkWrapContent) return;
  txLinkContent.href = url;
  txLinkContent.textContent = payment.chainName ? `View transaction on ${payment.chainName}` : 'View transaction';
  txLinkWrapContent.classList.remove('hidden');
}

if (!id) {
  msg.textContent = 'Invalid link.';
  throw new Error('missing id');
}

const hash = location.hash.slice(1);
if (!hash) {
  msg.textContent = 'Incomplete link (key missing after #). Use the exact link that was shared.';
  throw new Error('missing key fragment');
}

let rawKey;
try {
  rawKey = crypto.fragmentToKey(hash);
} catch (e) {
  msg.textContent = 'Invalid key in URL.';
  throw e;
}

async function loadStatus() {
  const res = await fetch(`/api/secrets/${id}/status`);
  if (res.status === 404) {
    msg.textContent = 'This secret doesn’t exist, has expired, or has already been opened.';
    return null;
  }
  const data = await res.json();
  return data;
}

const PROGRESS_CIRCLE_LENGTH = 2 * Math.PI * 15.5;
const MIN_WAITING_DEPOSIT_MS = 3500;
const MIN_DEPOSIT_FOUND_MS = 4000;
const MIN_CONFIRMED_MS = 4500;
const POLL_INTERVAL_MS = 2500;
/** Délai minimum entre chaque étape affichée (1/5 → 2/5 → …) pour que l’utilisateur voie chaque palier */
const MIN_CONFIRMATION_STEP_MS = 750;

let depositFoundShownAt = 0;
let overlayShownAt = 0;
let pendingConfirmedTimeout = null;
/** Confirmations affichées (animées étape par étape), pas la valeur brute du serveur */
let displayedConfirmations = 0;
let lastConfirmationStepAt = 0;
/** Dernier état paiement reçu (pour le timer d’animation des étapes) */
let lastPayment = null;
/** Payé reçu du serveur : on laisse l’animation aller jusqu’à 5/5 puis on ferme */
let paidReceived = false;
let stepIntervalId = null;

function setConfirmationsUI(c, required, payment) {
  const fill = document.getElementById('paymentProgressFill');
  const text = document.getElementById('paymentProgressText');
  const label = document.getElementById('paymentStatusLabel');
  const statusBlock = document.querySelector('.payment-overlay-status');
  if (!fill || !text || !label || !statusBlock) return;

  const pct = required > 0 ? Math.min(1, c / required) : 0;
  const dash = pct * PROGRESS_CIRCLE_LENGTH;
  fill.setAttribute('stroke-dasharray', `${dash} ${PROGRESS_CIRCLE_LENGTH}`);
  text.textContent = `${c}/${required}`;

  if (c >= required) {
    label.textContent = 'Deposit confirmed';
    statusBlock.classList.add('has-confirmations', 'payment-status-confirmed');
    depositFoundShownAt = 0;
  } else if (c > 0) {
    if (depositFoundShownAt === 0) depositFoundShownAt = Date.now();
    label.textContent = `Deposit found — ${c}/${required} confirmations`;
    statusBlock.classList.add('has-confirmations');
    statusBlock.classList.remove('payment-status-confirmed');
  } else {
    depositFoundShownAt = 0;
    label.textContent = 'Waiting for deposit…';
    statusBlock.classList.remove('has-confirmations', 'payment-status-confirmed');
  }
}

function updateConfirmationsInOverlay(payment) {
  const c = payment?.confirmations ?? 0;
  const required = payment?.requiredConfirmations ?? 5;
  const fill = document.getElementById('paymentProgressFill');
  const text = document.getElementById('paymentProgressText');
  const label = document.getElementById('paymentStatusLabel');
  const statusBlock = document.querySelector('.payment-overlay-status');
  if (!fill || !text || !label || !statusBlock) return;

  if (c > 0 && overlayShownAt > 0 && (Date.now() - overlayShownAt) < MIN_WAITING_DEPOSIT_MS) {
    return;
  }

  const now = Date.now();

  if (c === 0) {
    displayedConfirmations = 0;
    lastConfirmationStepAt = 0;
    setConfirmationsUI(0, required, payment);
    return;
  }

  if (displayedConfirmations === 0) {
    displayedConfirmations = 1;
    lastConfirmationStepAt = now;
    if (depositFoundShownAt === 0) depositFoundShownAt = now;
    setConfirmationsUI(1, required, payment);
    return;
  }

  const canAdvance = (now - lastConfirmationStepAt) >= MIN_CONFIRMATION_STEP_MS;
  const nextDisplay = Math.min(displayedConfirmations + 1, c, required);

  if (displayedConfirmations < required && nextDisplay > displayedConfirmations && canAdvance) {
    displayedConfirmations = nextDisplay;
    lastConfirmationStepAt = now;
    setConfirmationsUI(displayedConfirmations, required, payment);
    return;
  }

  if (displayedConfirmations >= required && c >= required) {
    const elapsed = depositFoundShownAt > 0 ? now - depositFoundShownAt : MIN_DEPOSIT_FOUND_MS;
    if (depositFoundShownAt > 0 && elapsed < MIN_DEPOSIT_FOUND_MS) {
      if (pendingConfirmedTimeout) clearTimeout(pendingConfirmedTimeout);
      pendingConfirmedTimeout = setTimeout(() => {
        pendingConfirmedTimeout = null;
        setConfirmationsUI(required, required, payment);
        maybeCloseAfterPaid();
      }, MIN_DEPOSIT_FOUND_MS - elapsed);
      return;
    }
    setConfirmationsUI(required, required, payment);
    maybeCloseAfterPaid();
    return;
  }
  if (pendingConfirmedTimeout) {
    clearTimeout(pendingConfirmedTimeout);
    pendingConfirmedTimeout = null;
  }
  setConfirmationsUI(displayedConfirmations, required, payment);
}

function maybeCloseAfterPaid() {
  if (!paidReceived) return;
  paidReceived = false;
  if (stepIntervalId) {
    clearInterval(stepIntervalId);
    stepIntervalId = null;
  }
  const statusBlock = document.querySelector('.payment-overlay-status');
  if (statusBlock) statusBlock.classList.add('payment-status-done');
  setTimeout(() => {
    paymentOverlay.classList.add('hidden');
    paymentOverlay.setAttribute('aria-hidden', 'true');
    msg.textContent = 'You can now reveal the secret.';
    revealBtn.classList.remove('hidden');
    if (lastPayment?.txHash) showTxLinkBelowReveal(lastPayment);
  }, MIN_CONFIRMED_MS);
}

async function showPayment(payment) {
  amountEl.textContent = payment.amount + ' ' + (payment.asset || 'ETH');
  const chainEl = document.getElementById('paymentChainName');
  chainEl.textContent = payment.chainName ? `on ${payment.chainName}` : '';
  payAddressEl.value = payment.address;
  updateConfirmationsInOverlay(payment);
  const feeEl = document.getElementById('paymentFee');
  if (payment.feePercent > 0) {
    feeEl.textContent = `Platform fee: ${payment.feePercent}%.`;
    feeEl.classList.remove('hidden');
  } else {
    feeEl.classList.add('hidden');
  }
  paymentOverlay.classList.remove('hidden');
  paymentOverlay.setAttribute('aria-hidden', 'false');
  overlayShownAt = Date.now();
  displayedConfirmations = 0;
  lastConfirmationStepAt = 0;
  msg.textContent = '';
  revealBtn.classList.add('hidden');
  requestAnimationFrame(() => {
    const box = paymentOverlay.querySelector('.payment-overlay-box');
    if (box) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
  copyAddressBtn.addEventListener('click', () => {
    payAddressEl.select();
    navigator.clipboard.writeText(payAddressEl.value);
    copyAddressBtn.textContent = 'Copied';
    setTimeout(() => { copyAddressBtn.textContent = 'Copy address'; }, 2000);
  });
  lastPayment = payment;
  stepIntervalId = setInterval(() => {
    if (lastPayment && !paymentOverlay.classList.contains('hidden')) {
      updateConfirmationsInOverlay(lastPayment);
    }
  }, MIN_CONFIRMATION_STEP_MS);
  const interval = setInterval(async () => {
    const st = await loadStatus();
    if (st?.paid) {
      clearInterval(interval);
      const required = st.payment?.requiredConfirmations ?? 5;
      paidReceived = true;
      lastPayment = { ...(st.payment || {}), confirmations: required, requiredConfirmations: required };
    } else if (st?.payment) {
      lastPayment = st.payment;
      updateConfirmationsInOverlay(st.payment);
    }
  }, POLL_INTERVAL_MS);
}

async function fetchAndReveal() {
  const res = await fetch(`/api/secrets/${id}`);
  if (res.status === 402) {
    const data = await res.json();
    await showPayment(data.payment);
    return;
  }
  if (res.status === 404) {
    msg.textContent = 'This secret doesn’t exist, has expired, or has already been opened.';
    return;
  }
  if (!res.ok) {
    msg.textContent = 'Error fetching secret.';
    return;
  }
  const data = await res.json();
  const { iv, ciphertext, payment } = data;
  let plaintext;
  try {
    plaintext = await crypto.decrypt(iv, ciphertext, rawKey, id);
  } catch (e) {
    msg.textContent = 'Decryption failed (invalid link or key).';
    return;
  }
  msg.classList.add('hidden');
  revealBtn.classList.add('hidden');
  if (paymentOverlay) paymentOverlay.classList.add('hidden');
  plaintextEl.value = plaintext;
  contentDiv.classList.remove('hidden');
  if (payment?.txHash) showTxLinkBelowContent(payment);
  copySecretBtn.addEventListener('click', () => {
    plaintextEl.select();
    navigator.clipboard.writeText(plaintextEl.value);
    copySecretBtn.textContent = 'Copied';
    setTimeout(() => { copySecretBtn.textContent = 'Copy'; }, 2000);
  });
}

(async () => {
  const status = await loadStatus();
  if (!status) return;
  if (status.payment && !status.paid) {
    await showPayment(status.payment);
    return;
  }
  msg.textContent = 'Click to reveal the secret (one time only).';
  revealBtn.classList.remove('hidden');
})();

revealBtn.addEventListener('click', () => {
  revealBtn.disabled = true;
  fetchAndReveal();
});
