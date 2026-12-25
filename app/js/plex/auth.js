// plex.tv sign-in (PIN / plex.tv/link) and server discovery.
import { request, clientId, PRODUCT, query } from './client.js';
import { log, warn } from '../util/log.js';

const TV = 'https://plex.tv/api/v2';

export async function createPin() {
  // Non-strong PINs are the 4-character codes plex.tv/link accepts.
  return request(TV + '/pins', { method: 'POST', params: { strong: 'false' } });
}

export async function checkPin(id) {
  const pin = await request(TV + '/pins/' + id);
  return pin.authToken || null;
}

// Link that signs this device in from a phone, encoded in the login QR code.
export function authAppUrl(code) {
  return 'https://app.plex.tv/auth#?' + query({
    clientID: clientId,
    code,
    'context[device][product]': PRODUCT,
  });
}

export async function getUser(token) {
  return request(TV + '/user', { token });
}

// Plex Home: the household's profiles, and switching to one (with its PIN if
// it has one). Endpoints as used by github.com/GLinnik21/plx-native.
export async function homeUsers(token) {
  const data = await request(TV + '/home/users', { token });
  return (data && data.users) || [];
}

// Returns { authToken, uuid, title, thumb }; a wrong PIN is a 401.
export async function switchHomeUser(token, uuid, pin) {
  return request(TV + '/home/users/' + uuid + '/switch', { method: 'POST', token, params: pin ? { pin } : undefined });
}

export async function getServers(token) {
  const resources = await request(TV + '/resources', {
    token, params: { includeHttps: 1, includeRelay: 1, includeIPv6: 0 },
  });
  return resources.filter(r => (r.provides || '').indexOf('server') !== -1);
}

function machineIdentifier(reply) {
  if (!reply || typeof reply !== 'object') return '';
  if (reply.machineIdentifier) return String(reply.machineIdentifier);
  const boxed = reply.MediaContainer && reply.MediaContainer.machineIdentifier;
  return boxed ? String(boxed) : '';
}

// /identity answers without checking the token, so a reply only counts when it
// comes from the server we asked for: another machine on this network can sit
// at the same private address as a friend's server.
export function identityStatus(reply, resource) {
  const want = resource && resource.clientIdentifier;
  const got = machineIdentifier(reply);
  if (!want || !got) return 'missing';
  return String(got) === String(want) ? 'match' : 'mismatch';
}

export function identityMatches(reply, resource) {
  return identityStatus(reply, resource) === 'match';
}

function identityError(uri, status) {
  if (status === 'missing') return new Error('the server identity was missing at ' + uri);
  return new Error('a different server answered at ' + uri);
}

function probe(uri, resource, timeout) {
  const started = Date.now();
  // /identity does not need the token; sending it would leak it to whoever answers.
  return request(uri + '/identity', { timeout }).then(reply => {
    const status = identityStatus(reply, resource);
    if (status !== 'match') throw identityError(uri, status);
    return { uri, ms: Date.now() - started };
  });
}

// Saved Plex connections are checked without a token before any authenticated call.
export async function confirmSavedServer(server, timeout = 4000) {
  const uri = server && server.uri;
  if (!uri) throw new Error('no saved server');
  const reply = await request(uri + '/identity', { timeout });
  const status = identityStatus(reply, { clientIdentifier: server.id });
  if (status !== 'match') {
    const err = identityError(uri, status);
    err.identity = status;
    throw err;
  }
  return reply;
}

function flag(v) {
  return v === true || v === 1 || v === '1' || v === 'true';
}

// Plain HTTP on the LAN is the fastest path on a TV CPU (no TLS), so try that
// first, then the plex.direct HTTPS URLs, then remote, then relay.
// Plex marks private addresses "local" even when they're on the owner's
// network, not ours. For a shared server that isn't on our network
// (publicAddressMatches), those would only time out, so they go after remote.
export function candidateUris(resource) {
  const conns = resource.connections || [];
  const local = conns.filter(c => flag(c.local) && !flag(c.relay));
  const remote = conns.filter(c => !flag(c.local) && !flag(c.relay));
  const relay = conns.filter(c => flag(c.relay));
  const nearby = flag(resource.owned) || flag(resource.publicAddressMatches);
  const localTiers = [];
  // Plain HTTP on a private address is only for our server or one that shares
  // our public address. A friend's LAN IPs are not on this network.
  if (nearby && resource.httpsRequired !== true && !flag(resource.httpsRequired)) {
    localTiers.push(local.map(c => 'http://' + c.address + ':' + c.port));
  }
  localTiers.push(local.map(c => c.uri));
  const tiers = nearby
    ? localTiers.concat([remote.map(c => c.uri)])
    : [remote.map(c => c.uri)].concat(localTiers);
  tiers.push(relay.map(c => c.uri));
  return tiers.filter(t => t.length);
}

function firstSuccess(promises) {
  return new Promise((resolve, reject) => {
    let pending = promises.length;
    if (!pending) reject(new Error('no candidates'));
    promises.forEach(p => p.then(resolve, () => { if (--pending === 0) reject(new Error('all failed')); }));
  });
}

export async function connect(resource) {
  let identityProblem = null;
  for (const tier of candidateUris(resource)) {
    try {
      const hit = await firstSuccess(tier.map(uri => probe(uri, resource, 4000).catch(err => {
        if (/identity was missing|different server answered/.test(err && err.message || '')) identityProblem = err;
        throw err;
      })));
      log('connected to', resource.name, 'via', hit.uri, hit.ms + 'ms');
      return hit.uri;
    } catch (e) {
      warn('connection tier failed', tier.join(', '));
    }
  }
  throw identityProblem || new Error('Could not reach ' + resource.name);
}
