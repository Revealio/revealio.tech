import store from '../store.js';
import {
  wallet,
  getChainRpc,
  SUPPORTED_CHAIN_IDS,
  getFactoryAddress,
  secretIdToBytes32,
  REVEALIO_FACTORY_ABI,
  isValidEthAddress,
} from '../api/payment.js';
import { createPublicClient, http, parseEther, parseUnits } from 'viem';

const ERC20_ABI = [
  { inputs: [{ name: 'account', type: 'address' }], name: 'balanceOf', outputs: [{ name: '', type: 'uint256' }], stateMutability: 'view', type: 'function' },
];

const REQUIRED_CONFIRMATIONS = store.REQUIRED_CONFIRMATIONS ?? 5;

const clients = new Map();

function getClient(chainId) {
  if (clients.has(chainId)) return clients.get(chainId);
  const rpc = getChainRpc(chainId);
  if (!rpc) return null;
  const client = createPublicClient({ transport: http(rpc) });
  clients.set(chainId, client);
  return client;
}

async function getPaidEventTxHash(publicClient, id, factoryAddress) {
  const secretIdBytes32 = secretIdToBytes32(id);
  const toBlock = await publicClient.getBlockNumber();
  const fromBlock = BigInt(Math.max(0, Number(toBlock) - 2000));
  const logs = await publicClient.getContractEvents({
    address: factoryAddress,
    abi: REVEALIO_FACTORY_ABI,
    eventName: 'Paid',
    args: { secretId: secretIdBytes32 },
    fromBlock,
    toBlock,
  });
  return logs[0]?.transactionHash ?? null;
}

async function checkContractPayment(publicClient, id, factoryAddress) {
  const txHash = await getPaidEventTxHash(publicClient, id, factoryAddress);
  return txHash != null;
}

/** Récupère le hash de la tx de paiement depuis la chaîne (sans le stocker). */
export async function getPaymentTxHash(id, payment) {
  if (!payment?.factoryAddress || !isValidEthAddress(String(payment.factoryAddress).trim())) return null;
  const client = getClient(payment.chainId);
  if (!client) return null;
  try {
    return await getPaidEventTxHash(client, id, String(payment.factoryAddress).trim());
  } catch {
    return null;
  }
}

export async function runMonitor() {
  const pending = store.getPendingPayments();
  for (const p of pending) {
    const { id, address, amount, asset, tokenContract, chainId, firstBlockWhenBalanceMet, factoryAddress } = p;
    const publicClient = getClient(chainId);
    if (!publicClient) continue;
    try {
      if (factoryAddress && isValidEthAddress(String(factoryAddress).trim())) {
        const paid = await checkContractPayment(publicClient, id, String(factoryAddress).trim());
        if (paid) store.markPaid(id);
        continue;
      }
      if (!wallet) continue;
      const currentBlock = await publicClient.getBlockNumber();
      let balanceMet = false;
      if (asset === 'ETH') {
        const balance = await publicClient.getBalance({ address });
        const required = parseEther(String(amount));
        balanceMet = balance >= required;
      } else if (tokenContract) {
        const balance = await publicClient.readContract({
          address: tokenContract,
          abi: ERC20_ABI,
          functionName: 'balanceOf',
          args: [address],
        });
        const required = parseUnits(String(amount), 6);
        balanceMet = balance >= required;
      }
      if (!balanceMet) continue;
      const firstBlock = firstBlockWhenBalanceMet ?? Number(currentBlock);
      if (firstBlockWhenBalanceMet == null) {
        store.updatePaymentConfirmations(id, firstBlock, 0);
      }
      const confirmations = Math.min(REQUIRED_CONFIRMATIONS, Math.max(0, Number(currentBlock) - firstBlock));
      store.updatePaymentConfirmations(id, null, confirmations);
      if (confirmations >= REQUIRED_CONFIRMATIONS) {
        store.markPaid(id);
      }
    } catch (e) {
      // ignore
    }
  }
}

export function startMonitor(intervalMs = 15000) {
  runMonitor();
  const t = setInterval(runMonitor, intervalMs);
  return () => clearInterval(t);
}
