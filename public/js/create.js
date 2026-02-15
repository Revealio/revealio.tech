import * as crypto from '/js/crypto.js';

const form = document.getElementById('form');
const result = document.getElementById('result');
const urlInput = document.getElementById('url');
const copyBtn = document.getElementById('copy');
const ttlSelect = document.getElementById('ttl');
const requirePaymentCheck = document.getElementById('requirePayment');
const paymentOptions = document.getElementById('paymentOptions');
const paymentAmountInput = document.getElementById('paymentAmount');
const paymentChainSelect = document.getElementById('paymentChain');
const paymentAssetSelect = document.getElementById('paymentAsset');
const paymentAmountLabel = document.getElementById('paymentAmountLabel');
const resultPayment = document.getElementById('resultPayment');
const resultAmount = document.getElementById('resultAmount');
const resultChain = document.getElementById('resultChain');
const paymentAddressInput = document.getElementById('paymentAddress');
const copyAddressBtn = document.getElementById('copyAddress');
const creatorWalletBlock = document.getElementById('creatorWalletBlock');

let factoryChainIds = [];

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

requirePaymentCheck.addEventListener('change', () => {
  paymentOptions.classList.toggle('hidden', !requirePaymentCheck.checked);
  updateCreatorWalletVisibility();
});

async function loadFactoryChains() {
  try {
    const r = await fetch('/api/payment/factory-chains');
    if (r.ok) {
      const { chainIds } = await r.json();
      factoryChainIds = Array.isArray(chainIds) ? chainIds : [];
    }
  } catch (_) {}
}

function updateCreatorWalletVisibility() {
  if (!creatorWalletBlock) return;
  const chainId = Number(paymentChainSelect?.value);
  const asset = paymentAssetSelect?.value;
  const hasFactory = factoryChainIds.includes(chainId) && asset === 'ETH';
  creatorWalletBlock.classList.toggle('hidden', !hasFactory);
}

async function loadChains() {
  try {
    await loadFactoryChains();
    const r = await fetch('/api/payment/chains');
    if (r.ok) {
      const { chains } = await r.json();
      if (Array.isArray(chains) && chains.length) {
        paymentChainSelect.innerHTML = chains.map((c) => `<option value="${c.chainId}">${c.name}</option>`).join('');
        await loadAssetsForChain(Number(paymentChainSelect.value));
      }
    }
    updateCreatorWalletVisibility();
  } catch (_) {}
}

async function loadAssetsForChain(chainId) {
  try {
    const r = await fetch(`/api/payment/assets?chainId=${chainId}`);
    if (r.ok) {
      const { assets } = await r.json();
      if (Array.isArray(assets) && assets.length) {
        paymentAssetSelect.innerHTML = assets.map((a) => `<option value="${a}">${a}</option>`).join('');
        paymentAmountLabel.textContent = `Amount (${paymentAssetSelect.value})`;
        paymentAmountInput.placeholder = paymentAssetSelect.value === 'ETH' ? '0.001' : '1';
      }
    }
  } catch (_) {}
}

loadChains();

paymentChainSelect.addEventListener('change', () => {
  loadAssetsForChain(Number(paymentChainSelect.value));
  updateCreatorWalletVisibility();
});

paymentAssetSelect.addEventListener('change', () => {
  const asset = paymentAssetSelect.value;
  paymentAmountLabel.textContent = `Amount (${asset})`;
  paymentAmountInput.placeholder = asset === 'ETH' ? '0.001' : '1';
  if (!paymentAmountInput.value || paymentAmountInput.value === '0.001' || paymentAmountInput.value === '1') {
    paymentAmountInput.value = asset === 'ETH' ? '0.001' : '1';
  }
  updateCreatorWalletVisibility();
});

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
  const requirePayment = requirePaymentCheck.checked;
  const paymentAmount = (paymentAmountInput.value || '0.001').trim().replace(',', '.');
  const creatorWallet = document.getElementById('creatorWallet').value.trim();

  const body = { ttlMinutes };
  if (requirePayment) {
    body.requirePayment = true;
    body.paymentChainId = Number(paymentChainSelect.value);
    const asset = paymentAssetSelect.value;
    body.paymentAsset = asset;
    body.paymentAmount = paymentAmount || (asset === 'ETH' ? '0.001' : '1');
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
    resultChain.textContent = (payment.chainName || 'the chosen chain');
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
        deployText.textContent = 'To get a unique deposit address (90% to you, 10% to platform), deploy it now. You pay the gas.';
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
        deployNoFactory.textContent = `No factory for ${chainLabel} — address below is the standard one (no 90% split). Use Base (chain 8453) for 90% split, or add REVEALIO_FACTORY_<chainId> in server .env.`;
        deployNoFactory.classList.remove('hidden');
        paymentAddrInput.value = addrRes.address || payment.address || '';
        paymentAddrInput.placeholder = '';
      }
    } else {
      deployBlock.classList.add('hidden');
      paymentAddrInput.value = addrRes.address || payment.address || '';
      paymentAddrInput.placeholder = '';
    }
  } else {
    resultPayment.classList.add('hidden');
  }

  form.reset();
  requirePaymentCheck.checked = false;
  paymentOptions.classList.add('hidden');
  paymentChainSelect.selectedIndex = 0;
  paymentAssetSelect.selectedIndex = 0;
  paymentAmountLabel.textContent = 'Amount (ETH)';
  paymentAmountInput.value = '0.001';
  paymentAmountInput.placeholder = '0.001';
  document.getElementById('creatorWallet').value = '';
  copyBtn.focus();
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
