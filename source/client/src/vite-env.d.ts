/// <reference types="vite/client" />

// Vite replaces these public configuration values when building the website.
interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
}
