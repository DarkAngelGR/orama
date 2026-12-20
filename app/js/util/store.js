// localStorage wrapper. Tizen and webOS keep it across app restarts; it can throw when full.
import { BETA } from '../config.js';

const PREFIX = BETA ? 'orama-beta.' : 'ss.';

export function hasSavedData() {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.indexOf(PREFIX) === 0) return true;
  }
  return false;
}

export function get(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch (e) {
    return fallback;
  }
}

export function set(key, value) {
  try {
    if (value === undefined) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (e) { /* quota */ }
}
