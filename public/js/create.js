import * as crypto from '/js/crypto.js';

const form = document.getElementById('form');
const result = document.getElementById('result');
const urlInput = document.getElementById('url');
const copyBtn = document.getElementById('copy');
const ttlSelect = document.getElementById('ttl');
const requirePaymentCheck = document.getElementById('requirePayment');
const paymentOptions = document.getElementById('paymentOptions');
const paymentAssetSelect = document.getElementById('paymentAsset');
const BASE_CHAIN_ID = 8453;
const resultPayment = document.getElementById('resultPayment');
const resultAmount = document.getElementById('resultAmount');
const paymentAddressInput = document.getElementById('paymentAddress');
const copyAddressBtn = document.getElementById('copyAddress');
const creatorWalletBlock = document.getElementById('creatorWalletBlock');
const paymentAmountRowEth = document.getElementById('paymentAmountRowEth');
const paymentAmountEth = document.getElementById('paymentAmountEth');
const paymentAmountEur = document.getElementById('paymentAmountEur');
const paymentAmountUsd = document.getElementById('paymentAmountUsd');

let ethPrice = { usd: null, eur: null };

function formatFiat(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
}

async function fetchEthPrice() {
  try {
    const r = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd,eur');
    const d = await r.json();
    if (d?.ethereum?.usd != null) ethPrice.usd = d.ethereum.usd;
    if (d?.ethereum?.eur != null) ethPrice.eur = d.ethereum.eur;
    syncAmountFromEth();
  } catch (_) {}
}

function getAmountEth() {
  const raw = (paymentAmountEth?.value || '').trim().replace(',', '.');
  return parseFloat(raw) || 0;
}

function syncAmountFromEth() {
  const eth = getAmountEth();
  if (paymentAmountEur && ethPrice.eur != null) paymentAmountEur.value = formatFiat(eth * ethPrice.eur);
  if (paymentAmountUsd && ethPrice.usd != null) paymentAmountUsd.value = formatFiat(eth * ethPrice.usd);
}

function updateAmountVisibility() {
  if (paymentAmountRowEth) paymentAmountRowEth.classList.toggle('hidden', !requirePaymentCheck?.checked);
  if (requirePaymentCheck?.checked) syncAmountFromEth();
}

/** Prefer MetaMask (or first non-Phantom). Phantom often breaks on eth_sendTransaction (toLowerCase). */
function getEthereumProvider() {
  const e = typeof window !== 'undefined' ? window.ethereum : undefined;
  if (!e) return null;
  const providers = e.providers;
  if (Array.isArray(providers) && providers.length) {
    const nonPhantom = providers.find((p) => !p.isPhantom);
    return nonPhantom || providers.find((p) => p.isMetaMask) || providers[0];
  }
  if (e.isPhantom) return null;
  return e;
}

if (requirePaymentCheck) {
  requirePaymentCheck.addEventListener('change', () => {
    if (paymentOptions) paymentOptions.classList.toggle('hidden', !requirePaymentCheck.checked);
    updateCreatorWalletVisibility();
    updateAmountVisibility();
    if (requirePaymentCheck.checked && paymentAssetSelect?.value === 'ETH') {
      if (ethPrice.usd == null && ethPrice.eur == null) fetchEthPrice();
      else syncAmountFromEth();
    }
  });
}

function updateCreatorWalletVisibility() {
  if (!creatorWalletBlock) return;
  creatorWalletBlock.classList.toggle('hidden', !requirePaymentCheck?.checked);
}

async function loadChains() {
  try {
    fetchEthPrice();
    await loadAssetsForChain(BASE_CHAIN_ID);
    updateCreatorWalletVisibility();
    updateAmountVisibility();
  } catch (_) {}
}

async function loadAssetsForChain(chainId) {
  try {
    const r = await fetch(`/api/payment/assets?chainId=${chainId}`);
    if (r.ok && paymentAssetSelect) {
      const { assets } = await r.json();
      const ethOnly = Array.isArray(assets) ? assets.filter((a) => a === 'ETH') : ['ETH'];
      if (ethOnly.length) {
        paymentAssetSelect.innerHTML = ethOnly.map((a) => `<option value="${a}">${a}</option>`).join('');
      }
    }
  } catch (_) {}
}

loadChains();

if (paymentAssetSelect) {
  paymentAssetSelect.addEventListener('change', () => {
    updateAmountVisibility();
    if (ethPrice.usd != null || ethPrice.eur != null) syncAmountFromEth();
  });
}

if (paymentAmountEth) {
  paymentAmountEth.addEventListener('input', () => { syncAmountFromEth(); });
  paymentAmountEth.addEventListener('change', () => { syncAmountFromEth(); });
}
if (paymentAmountEur) {
  paymentAmountEur.addEventListener('input', () => {
    if (ethPrice.eur == null) return;
    const raw = (paymentAmountEur.value || '').trim().replace(',', '.');
    const eur = parseFloat(raw) || 0;
    const eth = eur / ethPrice.eur;
    if (paymentAmountEth) paymentAmountEth.value = eth > 0 ? eth.toString() : '';
    syncAmountFromEth();
  });
}
if (paymentAmountUsd) {
  paymentAmountUsd.addEventListener('input', () => {
    if (ethPrice.usd == null) return;
    const raw = (paymentAmountUsd.value || '').trim().replace(',', '.');
    const usd = parseFloat(raw) || 0;
    const eth = usd / ethPrice.usd;
    if (paymentAmountEth) paymentAmountEth.value = eth > 0 ? eth.toString() : '';
    syncAmountFromEth();
  });
}

const submitBtn = document.getElementById('submit');
const btnText = submitBtn?.querySelector('.btn-text');
const btnLoader = submitBtn?.querySelector('.btn-loader');

function setSubmitLoading(loading) {
  if (!submitBtn) return;
  submitBtn.disabled = loading;
  if (btnText) btnText.classList.toggle('hidden', loading);
  if (btnLoader) btnLoader.classList.toggle('hidden', !loading);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const secret = document.getElementById('secret').value;
  if (!secret.trim()) return;

  setSubmitLoading(true);
  const ttlMinutes = Number(ttlSelect.value) || 1440;
  const requirePayment = requirePaymentCheck?.checked ?? false;
  const paymentAmount = (document.getElementById('paymentAmountEth')?.value || '0.001').trim().replace(',', '.');
  const creatorWallet = document.getElementById('creatorWallet').value.trim();

  const body = { ttlMinutes };
  if (requirePayment) {
    body.requirePayment = true;
    body.paymentChainId = BASE_CHAIN_ID;
    body.paymentAsset = 'ETH';
    body.paymentAmount = paymentAmount || '0.001';
    if (creatorWallet) body.creatorWallet = creatorWallet;
  }

  try {
  const res = await fetch('/api/secrets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    alert(err.error || 'Error creating link');
    return;
  }
  const data = await res.json();
  const { id, payment } = data;

  const rawKey = crypto.generateKey();
  const { iv, ciphertext } = await crypto.encrypt(secret.trim(), rawKey, id);

  const putRes = await fetch(`/api/secrets/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ iv, ciphertext }),
  });
  if (!putRes.ok) {
    const err = await putRes.json().catch(() => ({}));
    alert(err.error || 'Error sending secret');
    return;
  }

  const fullUrl = location.origin + '/s/' + id + '#' + crypto.keyToFragment(rawKey);
  urlInput.value = fullUrl;
  result.classList.remove('hidden');

  if (payment) {
    resultPayment.classList.remove('hidden');
    resultAmount.textContent = payment.amount + ' ' + (payment.asset || 'ETH');
    const feeEl = document.getElementById('resultFee');
    if (payment.feePercent > 0) {
      feeEl.textContent = `Platform fee: ${payment.feePercent}%.`;
      feeEl.classList.remove('hidden');
    } else {
      feeEl.classList.add('hidden');
    }
    const deployBlock = document.getElementById('deployForwarderBlock');
    const paymentAddrInput = document.getElementById('paymentAddress');
    const deployBtn = document.getElementById('deployForwarderBtn');
    const deployText = document.getElementById('deployForwarderText');
    const deployNoFactory = document.getElementById('deployForwarderNoFactory');
    const deployStatus = document.getElementById('deployForwarderStatus');
    const addressLoadingEl = document.getElementById('paymentAddressLoading');
    if (addressLoadingEl) addressLoadingEl.classList.remove('hidden');
    await new Promise((r) => setTimeout(r, 600));
    const addrRes = await fetch(`/api/payment/address/${id}`).then((r) => r.json()).catch(() => ({}));
    if (addressLoadingEl) addressLoadingEl.classList.add('hidden');
    if (creatorWallet) {
      deployBlock.classList.remove('hidden');
      deployNoFactory.classList.add('hidden');
      if (addrRes.needsDeploy) {
        deployText.classList.remove('hidden');
        deployText.textContent = 'We will ask you to deploy a unique deposit address. A transaction to deploy this address will need to be paid.';
        deployBtn.classList.remove('hidden');
        deployBtn.disabled = false;
        deployStatus.classList.add('hidden');
        paymentAddrInput.value = '';
        paymentAddrInput.placeholder = 'Deploy above to get address';
        deployBlock.dataset.secretId = id;
        deployBlock.dataset.creatorWallet = creatorWallet;
      } else {
        deployText.classList.add('hidden');
        deployBtn.classList.add('hidden');
        const chainLabel = addrRes.chainName || payment.chainName || 'this chain';
        deployNoFactory.textContent = `Address below is the standard one. Deploy a unique address for your funds (see above).`;
        deployNoFactory.classList.remove('hidden');
        paymentAddrInput.value = addrRes.address || payment.address || '';
        paymentAddrInput.placeholder = '';
      }
    } else {
      deployBlock.classList.add('hidden');
      paymentAddrInput.value = addrRes.address || payment.address || '';
      paymentAddrInput.placeholder = '';
    }
    const resultLinkSection = document.getElementById('resultLinkSection');
    const resultLinkDeployHint = document.getElementById('resultLinkDeployHint');
    if (creatorWallet && addrRes.needsDeploy && !addrRes.address) {
      if (resultLinkSection) resultLinkSection.classList.add('hidden');
      if (resultLinkDeployHint) resultLinkDeployHint.classList.remove('hidden');
    } else {
      if (resultLinkSection) resultLinkSection.classList.remove('hidden');
      if (resultLinkDeployHint) resultLinkDeployHint.classList.add('hidden');
    }
  } else {
    resultPayment.classList.add('hidden');
    const resultLinkSection = document.getElementById('resultLinkSection');
    const resultLinkDeployHint = document.getElementById('resultLinkDeployHint');
    if (resultLinkSection) resultLinkSection.classList.remove('hidden');
    if (resultLinkDeployHint) resultLinkDeployHint.classList.add('hidden');
  }

  form.reset();
  if (requirePaymentCheck) requirePaymentCheck.checked = false;
  if (paymentOptions) paymentOptions.classList.add('hidden');
  if (paymentAssetSelect) paymentAssetSelect.selectedIndex = 0;
  if (paymentAmountEth) paymentAmountEth.value = '0.001';
  if (paymentAmountEur) paymentAmountEur.value = '';
  if (paymentAmountUsd) paymentAmountUsd.value = '';
  syncAmountFromEth();
  const creatorWalletEl = document.getElementById('creatorWallet');
  if (creatorWalletEl) creatorWalletEl.value = '';
  if (copyBtn) copyBtn.focus();
  } finally {
    setSubmitLoading(false);
  }
});

copyBtn.addEventListener('click', () => {
  urlInput.select();
  navigator.clipboard.writeText(urlInput.value).then(() => {
    copyBtn.textContent = 'Copied';
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
  });
});

copyAddressBtn.addEventListener('click', () => {
  paymentAddressInput.select();
  navigator.clipboard.writeText(paymentAddressInput.value).then(() => {
    copyAddressBtn.textContent = 'Copied';
    setTimeout(() => { copyAddressBtn.textContent = 'Copy'; }, 2000);
  });
});

const deployBtn = document.getElementById('deployForwarderBtn');
const deployBtnText = deployBtn?.querySelector('.btn-text');
const deployBtnLoader = deployBtn?.querySelector('.btn-loader');

function setDeployLoading(loading) {
  if (!deployBtn) return;
  deployBtn.disabled = loading;
  if (deployBtnText) deployBtnText.classList.toggle('hidden', loading);
  if (deployBtnLoader) deployBtnLoader.classList.toggle('hidden', !loading);
}

deployBtn?.addEventListener('click', async () => {
  const deployBlock = document.getElementById('deployForwarderBlock');
  const statusEl = document.getElementById('deployForwarderStatus');
  const id = deployBlock.dataset.secretId;
  if (!id) return;
  const provider = getEthereumProvider();
  if (!provider) {
    statusEl.textContent = 'Use MetaMask to deploy (or disable Phantom for this site). Phantom is not supported for this action.';
    statusEl.classList.remove('hidden');
    return;
  }
  setDeployLoading(true);
  statusEl.classList.add('hidden');
  try {
    await provider.request({ method: 'eth_requestAccounts' });
  } catch (e) {
    setDeployLoading(false);
    statusEl.textContent = 'Wallet refusé ou indisponible.';
    statusEl.classList.remove('hidden');
    return;
  }
  const creatorWalletForDeploy = deployBlock.dataset.creatorWallet;
  if (!creatorWalletForDeploy) {
    setDeployLoading(false);
    statusEl.textContent = 'Creator wallet missing. Create a new secret with your wallet to receive 90%.';
    statusEl.classList.remove('hidden');
    return;
  }
  try {
    const res = await fetch(`/api/payment/deploy-tx/${id}?creatorWallet=${encodeURIComponent(creatorWalletForDeploy)}`);
    const tx = await res.json().catch(() => ({}));
    if (tx.error) throw new Error(tx.error);
    if (!tx.to || tx.data == null || tx.chainId == null) throw new Error(tx.error || 'Invalid response from server');
    const toAddr = String(tx.to).trim();
    const txData = typeof tx.data === 'string' ? tx.data : null;
    if (!/^0x[a-fA-F0-9]{40}$/.test(toAddr) || !txData || !txData.startsWith('0x')) {
      throw new Error('Réponse serveur invalide (to/data)');
    }
    const chainIdHex = '0x' + Number(tx.chainId).toString(16);
    if (!/^0x[0-9a-fA-F]+$/.test(chainIdHex) || chainIdHex === '0x' || chainIdHex === '0xNaN') {
      throw new Error('Réponse serveur invalide (chainId)');
    }
    try {
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainIdHex }] }).catch(() => {});
    } catch (switchErr) {
      console.error('[deploy] switchChain', switchErr);
    }
    const accounts = await provider.request({ method: 'eth_accounts' }).catch(() => []);
    const from = Array.isArray(accounts) && accounts[0] && typeof accounts[0] === 'string' ? accounts[0].trim() : '';
    const txParams = { to: toAddr, data: txData, value: '0x0' };
    if (from && /^0x[a-fA-F0-9]{40}$/.test(from)) txParams.from = from;
    await provider.request({
      method: 'eth_sendTransaction',
      params: [txParams],
    });
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const addrRes = await fetch(`/api/payment/address/${id}`).then((r) => r.json()).catch(() => ({}));
      if (addrRes.address) {
        document.getElementById('paymentAddress').value = addrRes.address;
        deployBlock.classList.add('hidden');
        const resultLinkSection = document.getElementById('resultLinkSection');
        const resultLinkDeployHint = document.getElementById('resultLinkDeployHint');
        if (resultLinkSection) resultLinkSection.classList.remove('hidden');
        if (resultLinkDeployHint) resultLinkDeployHint.classList.add('hidden');
        setDeployLoading(false);
        statusEl.classList.add('hidden');
        return;
      }
    }
    setDeployLoading(false);
    statusEl.textContent = 'Deployed. Refresh the page to see the address.';
    statusEl.classList.remove('hidden');
  } catch (e) {
    console.error('[deploy]', e);
    setDeployLoading(false);
    const msg = e?.message || '';
    const isWalletError = msg.includes('toLowerCase') || (e?.code === -32603);
    statusEl.textContent = isWalletError
      ? 'Wallet error. Try MetaMask and disable Phantom for this site, then retry.'
      : (msg || 'Deploy failed');
    statusEl.classList.remove('hidden');
  }
});
