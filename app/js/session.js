// Who is signed in and which server we're talking to. Persisted so a restart
// goes straight to the home screen.
import * as store from './util/store.js';
import { Server } from './plex/server.js';
import { JellyfinServer, rememberJellyfinUser } from './plex/jellyfin.js';
import { getServers, connect } from './plex/auth.js';
import { log } from './util/log.js';

// signIn / useProfile / useJellyfin tell whoever registered (app.js adopts
// account languages, Discover drops the previous profile's pending request).
const identityWatchers = [];
export function onIdentity(fn) {
  if (!fn) return () => {};
  identityWatchers.push(fn);
  return () => {
    const at = identityWatchers.indexOf(fn);
    if (at >= 0) identityWatchers.splice(at, 1);
  };
}
function identityChanged() {
  identityWatchers.forEach(fn => { try { fn(); } catch (e) { /* keep signing in */ } });
}

export const session = {
  token: store.get('token'),
  user: store.get('user'),
  // The token the household's account signed in with: Plex only lets that one
  // switch between Home profiles. `token` is the profile currently watching.
  accountToken: (store.get('server') || {}).kind === 'jellyfin' ? null : (store.get('accountToken') || store.get('token')),
  server: null,
  skipProfileOnce: false,
  // Saved Plex addresses stay unverified until a tokenless /identity match.
  // Tests and a fresh login leave this true.
  verified: true,
};

// Installs from before profiles: the signed-in token is the account holder's.
if (session.accountToken && !store.get('accountToken')) store.set('accountToken', session.accountToken);

const saved = store.get('server');
// A saved server record makes the right kind of server.
export function makeServer(rec) {
  return rec && rec.kind === 'jellyfin' ? new JellyfinServer(rec) : new Server(rec);
}

if (saved) {
  session.server = makeServer(saved);
  // A restored Plex address is unverified until tokenless /identity matches.
  if (session.server && saved.kind !== 'jellyfin') {
    session.verified = false;
    session.server.verified = false;
  }
}

export function isJellyfin() {
  return !!(session.server && session.server.kind === 'jellyfin');
}

function emptyList(value) {
  return Array.isArray(value) && value.length === 0;
}

function unsetLimit(value) {
  return value == null || value === '';
}

// Unfiltered AI Discover is allowed only when Policy explicitly shows an
// unrestricted Jellyfin 10.10/10.11 user. Missing or unexpected fields fail closed.
export function jellyfinPolicyRestricted(user) {
  const policy = user && user.Policy;
  if (!policy) return true;
  if (policy.EnableAllFolders !== true || policy.EnableAllChannels !== true ||
      policy.EnableMediaPlayback !== true) return true;
  if (!unsetLimit(policy.MaxParentalRating) || !unsetLimit(policy.MaxParentalSubRating)) return true;
  return !emptyList(policy.BlockedTags) || !emptyList(policy.AllowedTags) ||
    !emptyList(policy.BlockUnratedItems) || !emptyList(policy.AccessSchedules) ||
    !emptyList(policy.BlockedMediaFolders) || !emptyList(policy.BlockedChannels);
}

// Signed in to a Jellyfin server: auth = Jellyfin's AuthenticationResult.
export function useJellyfin(uri, info, auth) {
  const u = auth.User || {};
  const rec = { kind: 'jellyfin', uri, token: auth.AccessToken, name: info.ServerName || 'Jellyfin',
    id: auth.ServerId || info.Id, userId: u.Id, admin: !!(u.Policy && u.Policy.IsAdministrator) };
  session.token = auth.AccessToken;
  session.accountToken = null; // no Plex Home profiles
  session.user = { title: u.Name || 'Jellyfin', uuid: u.Id };
  if (u.Policy) session.user.restricted = jellyfinPolicyRestricted(u);
  session.server = makeServer(rec);
  store.set('token', session.token);
  store.set('accountToken', undefined);
  store.set('user', session.user);
  store.set('server', rec);
  store.set('homeCache', undefined);
  rememberJellyfinUser(rec.id, auth);
  identityChanged();
}

export function signIn(token, user) {
  session.token = token;
  session.accountToken = token;
  session.user = { title: user.title || user.username, thumb: user.thumb, uuid: user.uuid };
  store.set('token', token);
  store.set('accountToken', token);
  store.set('user', session.user);
  identityChanged();
}

// A Home profile took over: its own token and server access, the account
// holder's token stays for switching back.
export function useProfile(token, user) {
  if (session.accountToken) store.set('accountToken', session.accountToken);
  session.token = token;
  session.user = { title: user.title || user.username, thumb: user.thumb, uuid: user.uuid };
  session.user.restricted = !!user.restricted;
  session.user.managed = !!user.managed;
  store.set('token', token);
  store.set('user', session.user);
  store.set('homeCache', undefined); // Continue Watching etc. are per profile
  identityChanged();
}

export function useServer(resource, uri) {
  const rec = { uri, token: resource.accessToken, name: resource.name, id: resource.clientIdentifier, owned: !!resource.owned };
  session.server = makeServer(rec);
  session.verified = true;
  if (session.server) session.server.verified = true;
  store.set('server', rec);
}

const signOutHooks = [];
export function onSignOut(fn) {
  signOutHooks.push(fn);
  return () => {
    const at = signOutHooks.indexOf(fn);
    if (at >= 0) signOutHooks.splice(at, 1);
  };
}

const ownedWatchers = [];
export function onOwned(fn) {
  ownedWatchers.push(fn);
  return () => {
    const at = ownedWatchers.indexOf(fn);
    if (at >= 0) ownedWatchers.splice(at, 1);
  };
}
function ownedChanged() {
  ownedWatchers.forEach(fn => { try { fn(); } catch (e) { /* a rail can outlive its screen */ } });
}

// Does the profile watching own the server? (Only the owner can delete.)
// Older saved servers don't know, so ask plex.tv once. null: couldn't tell.
// Concurrent callers share one plex.tv lookup. A second question for the same
// profile and server object waits on the first instead of asking again.
let pendingOwner = null;

async function lookupOwner(server, token) {
  try {
    const found = (await getServers(token)).find(r => r.clientIdentifier === server.id);
    // A profile switch keeps the server id. Don't write that answer onto the new profile.
    if (session.token !== token || session.server !== server) return null;
    if (!found) return null;
    server.owned = !!found.owned;
    const saved = store.get('server');
    if (session.token !== token || session.server !== server) return null;
    if (saved && saved.id === server.id) store.set('server', Object.assign({}, saved, { owned: server.owned }));
    ownedChanged();
    return server.owned;
  } catch (e) {
    return null;
  }
}

export async function ownsServer() {
  const s = session.server;
  if (!s) return null;
  if (typeof s.owned === 'boolean') return s.owned;
  const token = session.token;
  if (pendingOwner && pendingOwner.token === token && pendingOwner.server === s) return pendingOwner.promise;
  const promise = lookupOwner(s, token).finally(() => {
    if (pendingOwner && pendingOwner.promise === promise) pendingOwner = null;
  });
  pendingOwner = { token, server: s, promise };
  return promise;
}

export function signOut() {
  session.token = null;
  session.accountToken = null;
  session.user = null;
  store.set('accountToken', undefined);
  session.server = null;
  session.verified = true;
  store.set('token', undefined);
  store.set('user', undefined);
  store.set('server', undefined);
  store.set('homeCache', undefined);
  // Saved Jellyfin users too: signing out must not leave a way back in.
  store.set('jfUsers', undefined);
  // Every MediaDash password, whichever owner or origin it was saved for.
  store.set('mdPasswords', undefined);
  store.set('mdPassword', undefined);
  store.set('wsJellyfinShare', undefined);
  signOutHooks.forEach(fn => { try { fn(); } catch (e) { /* signing out still finishes */ } });
}

// The saved URI can go stale (DHCP, remote vs. home). Re-resolve it from plex.tv.
// The profile token and server are captured first. A switch that lands while
// this is in flight wins: the late result is dropped, not written over them.
export async function reconnect() {
  const token = session.token;
  const server = session.server;
  if (isJellyfin()) throw new Error('Can\'t reach ' + server.name + ' at ' + server.uri);
  const servers = await getServers(token);
  if (session.token !== token || session.server !== server) return null;
  const current = server && servers.find(s => s.clientIdentifier === server.id);
  const resource = current || servers[0];
  if (!resource) throw new Error('No Plex servers on this account');
  const uri = await connect(resource);
  if (session.token !== token || session.server !== server) return null;
  useServer(resource, uri);
  log('reconnected', resource.name, uri);
  return session.server;
}
