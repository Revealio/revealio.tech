/**
 * Page déploiement forwarder (deposit address) — ouverte depuis l’app mobile.
 * Query: id, creatorWallet
 */
const params = new URLSearchParams(window.location.search);
const id = params.get('id') || '';
const creatorWallet = (params.get('creatorWallet') || '').trim();

const deployBtn = document.getElementById('deployBtn');
const deployBtnText = deployBtn?.querySelector('.btn-text');
const deployBtnLoader = deployBtn?.querySelector('.btn-loader');
const deployError = document.getElementById('deployError');
const deployIntro = document.getElementById('deployIntro');
const deploySuccess = document.getElementById('deploySuccess');
const deployAddress = document.getElementById('deployAddress');
const copyAddressBtn = document.getElementById('copyAddressBtn');

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

function showError(msg) {
  if (deployError) {
    deployError.textContent = msg || '';
    deployError.classList.toggle('hidden', !msg);
  }
}

function setDeployLoading(loading) {
  if (!deployBtn) return;
  deployBtn.disabled = loading;
  if (deployBtnText) deployBtnText.classList.toggle('hidden', loading);
  if (deployBtnLoader) deployBtnLoader.classList.toggle('hidden', !loading);
}

function getEthereumProvider() {
  const e = typeof window !== 'undefined' ? window.ethereum : undefined;
  if (!e) return null;
  if (e.providers?.length) {
    const nonPhantom = e.providers.find((p) => !p.isPhantom);
    return nonPhantom || e.providers.find((p) => p.isMetaMask) || e.providers[0];
  }
  if (e.isPhantom) return null;
  return e;
}

if (!id || !ETH_ADDRESS_REGEX.test(creatorWallet)) {
  showError('Invalid link: id and creatorWallet (0x…) are required.');
  if (deployIntro) deployIntro.classList.add('hidden');
  if (deployBtn) deployBtn.disabled = true;
} else {
  const mobileHint = document.getElementById('deployMobileHint');
  if (!getEthereumProvider() && mobileHint) mobileHint.classList.remove('hidden');
  deployBtn?.addEventListener('click', async () => {
    const provider = getEthereumProvider();
    if (!provider) {
      showError('No wallet detected. Connect MetaMask or open this page in MetaMask\'s in-app Browser (mobile).');
      if (mobileHint) mobileHint.classList.remove('hidden');
      return;
    }
    if (mobileHint) mobileHint.classList.add('hidden');
    setDeployLoading(true);
    showError('');
    try {
      await provider.request({ method: 'eth_requestAccounts' });
    } catch (e) {
      setDeployLoading(false);
      showError('Wallet connection refused.');
      return;
    }
    try {
      const res = await fetch(`/api/payment/deploy-tx/${encodeURIComponent(id)}?creatorWallet=${encodeURIComponent(creatorWallet)}`);
      const tx = await res.json().catch(() => ({}));
      if (tx.error) throw new Error(tx.error);
      if (!tx.to || tx.data == null || tx.chainId == null) throw new Error(tx.error || 'Invalid response');
      const toAddr = String(tx.to).trim();
      const txData = typeof tx.data === 'string' ? tx.data : null;
      if (!ETH_ADDRESS_REGEX.test(toAddr) || !txData || !txData.startsWith('0x')) throw new Error('Invalid server response');
      const chainIdHex = '0x' + Number(tx.chainId).toString(16);
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chainIdHex }] }).catch(() => {});
      await provider.request({
        method: 'eth_sendTransaction',
        params: [{ to: toAddr, data: txData, value: '0x0' }],
      });
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 1500));
        const addrRes = await fetch(`/api/payment/address/${encodeURIComponent(id)}`).then((r) => r.json()).catch(() => ({}));
        if (addrRes?.address) {
          deployAddress.value = addrRes.address;
          deploySuccess?.classList.remove('hidden');
          deployBtn?.classList.add('hidden');
          setDeployLoading(false);
          return;
        }
      }
      showError('Deployed. Refresh the page or return to the app and tap "Refresh address".');
    } catch (e) {
      const msg = e?.message || 'Deploy failed';
      showError(msg.includes('toLowerCase') || e?.code === -32603 ? 'Wallet error. Try MetaMask.' : msg);
    }
    setDeployLoading(false);
  });

  copyAddressBtn?.addEventListener('click', () => {
    const addr = deployAddress?.value;
    if (addr && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(addr);
      copyAddressBtn.textContent = 'Copied';
      setTimeout(() => { copyAddressBtn.textContent = 'Copy'; }, 2000);
    }
  });
}
