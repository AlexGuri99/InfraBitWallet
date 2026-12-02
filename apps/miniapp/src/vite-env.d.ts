/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'false' disables EVM networks (default: enabled). */
  readonly VITE_ENABLE_EVM?: string;
  /** 'false' disables Solana (default: enabled). */
  readonly VITE_ENABLE_SOL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
