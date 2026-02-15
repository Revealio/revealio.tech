import crypto from 'node:crypto';
import { createPublicClient, http, encodePacked, keccak256, encodeFunctionData } from 'viem';
import store from '../store.js';

const CHAIN_IDS = {
  BASE: 8453,
  ARBITRUM: 42161,
  ETHEREUM: 1,
  OPTIMISM: 10,
};

const CHAINS = {
  [CHAIN_IDS.BASE]: {
    name: 'Base',
    rpc: process.env.RPC_8453 || process.env.RPC_URL || 'https://mainnet.base.org',
  },
  [CHAIN_IDS.ARBITRUM]: {
    name: 'Arbitrum',
    rpc: process.env.RPC_42161 || 'https://arb1.arbitrum.io/rpc',
  },
  [CHAIN_IDS.ETHEREUM]: {
    name: 'Ethereum',
    rpc: process.env.RPC_1 || 'https://ethereum.publicnode.com',
  },
  [CHAIN_IDS.OPTIMISM]: {
    name: 'Optimism',
    rpc: process.env.RPC_10 || 'https://mainnet.optimism.io',
  },
};

const SUPPORTED_CHAIN_IDS = (process.env.SUPPORTED_CHAINS || '8453,42161,1,10')
  .split(',')
  .map((s) => parseInt(s.trim(), 10))
  .filter((id) => CHAINS[id]);

const CHAIN_TOKENS = {
  [CHAIN_IDS.BASE]: {
    USDC: process.env.USDC_8453 || '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    USDT: process.env.USDT_8453 || '',
  },
  [CHAIN_IDS.ARBITRUM]: {
    USDC: process.env.USDC_42161 || '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    USDT: process.env.USDT_42161 || '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9',
  },
  [CHAIN_IDS.ETHEREUM]: {
    USDC: process.env.USDC_1 || '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
    USDT: process.env.USDT_1 || '0xdAC17F958D2ee523a2206206994597C13D831ec7',
  },
  [CHAIN_IDS.OPTIMISM]: {
    USDC: process.env.USDC_10 || '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
    USDT: process.env.USDT_10 || '0x94b008aA00579c1307B0EF2c499aD98a8ce58e58',
  },
};

let wallet = null;
try {
  const mnemonic = process.env.MNEMONIC;
  if (mnemonic) {
    wallet = { mnemonic };
  }
} catch (e) {}

const REVEALIO_FACTORY_ABI = [
  {
    inputs: [{ name: 'secretId', type: 'bytes32' }, { name: 'creator', type: 'address' }],
    name: 'deployForwarder',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ name: '', type: 'bytes32' }],
    name: 'forwarderOf',
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    type: 'event',
    name: 'Paid',
    inputs: [{ name: 'secretId', type: 'bytes32', indexed: true }],
  },
];

function getFactoryAddress(chainId) {
  return process.env[`REVEALIO_FACTORY_${chainId}`] || process.env.REVEALIO_FACTORY_ADDRESS || null;
}

function getFactoryChainIds() {
  return SUPPORTED_CHAIN_IDS.filter((id) => getFactoryAddress(id));
}

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;
function isValidEthAddress(addr) {
  return typeof addr === 'string' && ETH_ADDRESS_REGEX.test(addr);
}

function secretIdToBytes32(id) {
  const s = id != null ? String(id) : '';
  const out = keccak256(encodePacked(['string'], [s]));
  if (typeof out !== 'string' || !out.startsWith('0x')) throw new Error('secretIdToBytes32: invalid output');
  return out;
}

// BIP32 address index must be in [0, 2^31-1]
function addressIndexFor(id) {
  const h = crypto.createHash('sha256').update(id).digest();
  return (h.readUInt32BE(0) >>> 0) % 0x80000000;
}

async function generateAddressFor(id) {
  if (!wallet) return null;
  const { mnemonicToAccount } = await import('viem/accounts');
  const account = mnemonicToAccount(wallet.mnemonic, { addressIndex: addressIndexFor(id) });
  return account.address;
}

const PLATFORM_FEE_PERCENT = Math.max(0, Math.min(50, Number(process.env.PLATFORM_FEE_PERCENT) || 0));

function computeTotalWithFee(baseAmount) {
  const base = parseFloat(String(baseAmount).replace(',', '.')) || 0.001;
  if (PLATFORM_FEE_PERCENT <= 0) return { total: base, feePercent: 0 };
  const total = base * (1 + PLATFORM_FEE_PERCENT / 100);
  return { total: roundAmount(total), feePercent: PLATFORM_FEE_PERCENT };
}

function roundAmount(n, decimals = 6) {
  const m = 10 ** decimals;
  return Math.round(n * m) / m;
}

function getTokenContract(chainId, asset) {
  const tokens = CHAIN_TOKENS[chainId];
  if (!tokens || asset === 'ETH') return null;
  const addr = tokens[asset];
  return addr || null;
}

function getAssetsForChain(chainId) {
  const tokens = CHAIN_TOKENS[chainId];
  if (!tokens) return ['ETH'];
  const list = ['ETH'];
  if (tokens.USDC) list.push('USDC');
  if (tokens.USDT) list.push('USDT');
  return list;
}

export async function getOrCreatePaymentFor(id, baseAmount = '0.001', asset = 'ETH', chainId, opts = {}) {
  const existing = store.getPayment(id);
  if (existing) return existing;
  const safeChainId = SUPPORTED_CHAIN_IDS.includes(chainId) ? chainId : SUPPORTED_CHAIN_IDS[0];
  const assets = getAssetsForChain(safeChainId);
  const safeAsset = assets.includes(asset) ? asset : 'ETH';
  const base = parseFloat(String(baseAmount).replace(',', '.')) || (safeAsset === 'ETH' ? 0.001 : 1);
  const tokenContract = getTokenContract(safeChainId, safeAsset);

  const creatorAddress = opts.creatorAddress && /^0x[a-fA-F0-9]{40}$/.test(opts.creatorAddress) ? opts.creatorAddress : null;
  const factoryAddress = getFactoryAddress(safeChainId);

  // Creator will deploy forwarder from the frontend (they pay gas). We do not store creator address.
  if (creatorAddress && factoryAddress && safeAsset === 'ETH') {
    const total = String(roundAmount(base));
    store.setPayment(id, '', total, safeChainId, {
      baseAmount: String(roundAmount(base)),
      feePercent: 0,
      asset: safeAsset,
      tokenContract,
      factoryAddress,
    });
    return store.getPayment(id);
  }

  if (!wallet) return null;
  const { total, feePercent } = computeTotalWithFee(baseAmount);
  const address = await generateAddressFor(id);
  store.setPayment(id, address, String(total), safeChainId, {
    baseAmount: String(roundAmount(base)),
    feePercent,
    asset: safeAsset,
    tokenContract,
  });
  return store.getPayment(id);
}

export function getSupportedAssets(chainId) {
  if (chainId != null) return getAssetsForChain(chainId);
  const set = new Set(['ETH']);
  for (const cid of SUPPORTED_CHAIN_IDS) {
    getAssetsForChain(cid).forEach((a) => set.add(a));
  }
  return [...set];
}

export function getSupportedChains() {
  return SUPPORTED_CHAIN_IDS.map((id) => ({ chainId: id, name: CHAINS[id]?.name || `Chain ${id}` }));
}

export function getChainRpc(chainId) {
  return CHAINS[chainId]?.rpc || null;
}

export function getPlatformFeePercent() {
  return PLATFORM_FEE_PERCENT;
}

export function register(app) {
  app.get('/api/payment/chains', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ chains: getSupportedChains() });
  });

  app.get('/api/payment/assets', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const chainId = req.query.chainId != null ? parseInt(req.query.chainId, 10) : null;
    res.json({ assets: getSupportedAssets(chainId) });
  });

  app.get('/api/payment/factory-chains', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ chainIds: getFactoryChainIds() });
  });

  app.get('/api/payment/address/:id', async (req, res) => {
    const id = req.params.id;
    if (id == null || String(id).trim() === '') {
      return res.status(400).json({ error: 'id manquant' });
    }
    const entry = store.get(id);
    if (!entry) {
      return res.status(404).json({ error: 'Secret introuvable' });
    }
    let payment = store.getPayment(id);
    if (!payment && wallet) {
      const chainId = SUPPORTED_CHAIN_IDS[0];
      payment = await getOrCreatePaymentFor(id, '0.001', 'ETH', chainId);
    }
    if (!payment) {
      return res.status(503).json({ error: 'Paiement non configuré' });
    }

    // Factory flow: if no address yet, read from chain (creator deploys from frontend)
    const factoryAddr = payment.factoryAddress != null ? String(payment.factoryAddress).trim() : '';
    const rpc = getChainRpc(payment.chainId);
    if (isValidEthAddress(factoryAddr) && rpc && (!payment.address || payment.address === '')) {
      try {
        const publicClient = createPublicClient({
          transport: http(rpc),
        });
        const forwarderAddress = await publicClient.readContract({
          address: factoryAddr,
          abi: REVEALIO_FACTORY_ABI,
          functionName: 'forwarderOf',
          args: [secretIdToBytes32(id)],
        });
        if (forwarderAddress && forwarderAddress !== '0x0000000000000000000000000000000000000000') {
          store.updatePaymentAddress(id, forwarderAddress);
          payment = store.getPayment(id);
        }
      } catch (_) {}
    }

    const needsDeploy =
      payment.factoryAddress &&
      (!payment.address || payment.address === '');
    const payload = {
      address: payment.address || null,
      amount: payment.amount,
      chainId: payment.chainId,
      chainName: CHAINS[payment.chainId]?.name,
      feePercent: payment.feePercent ?? 0,
      asset: payment.asset ?? 'ETH',
    };
    if (needsDeploy) {
      payload.needsDeploy = true;
      payload.factoryAddress = payment.factoryAddress;
      payload.secretIdBytes32 = secretIdToBytes32(id);
    }
    res.set('Cache-Control', 'no-store');
    res.json(payload);
  });

  // Encoded tx for creator to deploy forwarder (they pay gas). creatorWallet in query only, never stored.
  app.get('/api/payment/deploy-tx/:id', async (req, res) => {
    const id = req.params.id;
    console.log('[deploy-tx] id=%s query=%o', id, req.query);
    try {
      if (id == null || String(id).trim() === '') {
        return res.status(400).json({ error: 'id manquant' });
      }
      const rawCreator = req.query.creatorWallet;
      const creatorWallet = Array.isArray(rawCreator) ? rawCreator[0] : rawCreator;
      if (!creatorWallet || typeof creatorWallet !== 'string' || !ETH_ADDRESS_REGEX.test(creatorWallet.trim())) {
        return res.status(400).json({ error: 'creatorWallet (0x...) requis en query' });
      }
      const creatorWalletNorm = creatorWallet.trim();
      const entry = store.get(id);
      if (!entry) return res.status(404).json({ error: 'Secret introuvable' });
      const payment = store.getPayment(id);
      if (!payment?.factoryAddress) {
        return res.status(400).json({ error: 'Pas un paiement avec créateur' });
      }
      const factoryAddress = String(payment.factoryAddress).trim();
      const chainId = payment.chainId;
      if (!isValidEthAddress(factoryAddress) || chainId == null) {
        return res.status(500).json({ error: 'Payment config invalide (factory/chainId)' });
      }
      const secretIdBytes32 = secretIdToBytes32(id);
      const data = encodeFunctionData({
        abi: REVEALIO_FACTORY_ABI,
        functionName: 'deployForwarder',
        args: [secretIdBytes32, creatorWalletNorm],
      });
      res.set('Cache-Control', 'no-store');
      console.log('[deploy-tx] ok to=%s chainId=%s', factoryAddress, chainId);
      res.json({
        to: factoryAddress,
        data,
        chainId,
      });
    } catch (err) {
      console.error('[deploy-tx] error', err);
      const code = res.headersSent ? 0 : 500;
      if (!res.headersSent) res.status(500).json({ error: 'Erreur lors de la préparation de la transaction' });
    }
  });
}

export { wallet, CHAINS, SUPPORTED_CHAIN_IDS, getFactoryAddress, secretIdToBytes32, REVEALIO_FACTORY_ABI, isValidEthAddress };
