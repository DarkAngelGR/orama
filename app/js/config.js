// Build settings. scripts/deploy.sh rewrites these in the build output.
export const DEV = false;
export const DEV_HOST = '';      // host:port of tools/devserver.mjs
export const DEV_SECRET = '';    // dev only: build/dev-secret, required by tools/devserver.mjs
export const DEV_PLEX_URL = '';  // dev only: skip sign-in and use this server directly
export const VERSION = '0.32.5';
export const BETA = false;
export const APP_NAME = 'Orama';
