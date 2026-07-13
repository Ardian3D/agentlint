/**
 * Minimal EIP-1193 adapter — no auto-connect, no private keys, no SIWX.
 */

export type Eip1193Provider = {
  request: (args: { method: string; params?: unknown[] | object }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
};

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export const XLAYER_TESTNET_CHAIN_ID_HEX = "0x7a0"; // 1952
export const XLAYER_TESTNET_CHAIN_ID = 1952;

export function detectEip1193Provider(): Eip1193Provider | null {
  if (typeof window === "undefined") return null;
  return window.ethereum ?? null;
}

export async function getChainId(provider: Eip1193Provider): Promise<number> {
  const raw = await provider.request({ method: "eth_chainId" });
  if (typeof raw !== "string") throw new Error("Invalid chain id");
  return Number.parseInt(raw, 16);
}

export async function requestAccounts(provider: Eip1193Provider): Promise<string[]> {
  const accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!Array.isArray(accounts)) return [];
  return accounts.filter((a): a is string => typeof a === "string");
}

/** User-initiated network switch only — never on page load. */
export async function switchToXLayerTestnet(provider: Eip1193Provider): Promise<void> {
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: XLAYER_TESTNET_CHAIN_ID_HEX }],
    });
  } catch {
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: XLAYER_TESTNET_CHAIN_ID_HEX,
          chainName: "X Layer Testnet",
          nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
          rpcUrls: ["https://testrpc.xlayer.tech/terigon"],
          blockExplorerUrls: ["https://www.okx.com/web3/explorer/xlayer-test"],
        },
      ],
    });
  }
}

export function isXLayerTestnet(chainId: number): boolean {
  return chainId === XLAYER_TESTNET_CHAIN_ID;
}
