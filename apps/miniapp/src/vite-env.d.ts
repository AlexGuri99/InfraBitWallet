/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 'false' disables EVM networks (default: enabled). */
  readonly VITE_ENABLE_EVM?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
