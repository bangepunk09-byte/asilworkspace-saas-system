import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged } from 'firebase/auth';

import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

export const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

const loginProvider = new GoogleAuthProvider();
loginProvider.addScope('email');
loginProvider.addScope('profile');
loginProvider.setCustomParameters({ prompt: 'select_account' });

const provider = new GoogleAuthProvider();
provider.addScope('email');
provider.addScope('profile');
provider.addScope('https://www.googleapis.com/auth/calendar.events');
provider.setCustomParameters({ prompt: 'consent select_account' });

const driveProvider = new GoogleAuthProvider();
driveProvider.addScope('email');
driveProvider.addScope('profile');
driveProvider.addScope('https://www.googleapis.com/auth/drive.file');
driveProvider.addScope('https://www.googleapis.com/auth/drive.readonly');
driveProvider.setCustomParameters({ prompt: 'consent select_account' });

const gmailProvider = new GoogleAuthProvider();
gmailProvider.addScope('email');
gmailProvider.addScope('profile');
gmailProvider.addScope('https://www.googleapis.com/auth/gmail.send');
gmailProvider.setCustomParameters({ prompt: 'consent select_account' });

const workspaceProvider = new GoogleAuthProvider();
workspaceProvider.addScope('email');
workspaceProvider.addScope('profile');
SCOPES.forEach((s) => workspaceProvider.addScope(s));
workspaceProvider.setCustomParameters({ prompt: 'consent select_account' });

let isSigningIn = false;
let cachedAccessToken = null;
let cachedDriveAccessToken = null;
let cachedGmailAccessToken = null;
let hasCalendarScope = false;
let hasDriveScope = false;
let hasGmailScope = false;
let manualConnectedUser = null;

export const initAuth = (onAuthSuccess, onAuthFailure) => {
  return onAuthStateChanged(auth, async (user) => {
    if (user && cachedAccessToken && hasCalendarScope) {
      if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
    } else if (!isSigningIn) {
      if (!user) {
        cachedAccessToken = null;
        cachedDriveAccessToken = null;
        cachedGmailAccessToken = null;
        hasCalendarScope = false;
        hasDriveScope = false;
        hasGmailScope = false;
      }
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const setManualGoogleAuth = (userObj = {}, token = null) => {
  const realToken =
    typeof token === 'string' && token.trim() && !token.startsWith('gcal_workspace_sync_')
      ? token.trim()
      : null;
  if (realToken) {
    cachedAccessToken = realToken;
    hasCalendarScope = true;
  }
  manualConnectedUser = {
    email: userObj.email || '',
    displayName: userObj.name || userObj.displayName || 'Workspace User',
    photoURL: userObj.picture || userObj.avatar || '',
  };
  return { user: manualConnectedUser, accessToken: realToken };
};

export const clearCalendarAuth = () => {
  cachedAccessToken = null;
  hasCalendarScope = false;
  manualConnectedUser = null;
  try {
    localStorage.removeItem('circle_google_access_token');
    localStorage.removeItem('circle_google_user');
    sessionStorage.removeItem('circle_google_access_token');
  } catch {}
};

export const clearDriveAuth = () => {
  cachedDriveAccessToken = null;
  hasDriveScope = false;
};

async function runPopupSignIn(
  targetProvider,
  { withCalendarScope = false, withDriveScope = false, withGmailScope = false } = {}
) {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, targetProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const realToken = credential?.accessToken || null;
    if (withCalendarScope) {
      if (!realToken) {
        throw new Error('Token akses Google Calendar tidak diterima dari popup OAuth.');
      }
      cachedAccessToken = realToken;
      hasCalendarScope = true;
    }
    if (withDriveScope) {
      if (!realToken) {
        throw new Error('Token akses Google Drive tidak diterima dari popup OAuth.');
      }
      cachedDriveAccessToken = realToken;
      hasDriveScope = true;
    }
    if (withGmailScope) {
      if (!realToken) {
        throw new Error('Token akses Gmail tidak diterima dari popup OAuth.');
      }
      cachedGmailAccessToken = realToken;
      hasGmailScope = true;
    }
    manualConnectedUser = {
      email: result.user?.email || '',
      displayName: result.user?.displayName || '',
      photoURL: result.user?.photoURL || '',
    };
    return {
      user: result.user,
      accessToken: realToken,
      isRealOAuth: Boolean(realToken),
    };
  } catch (error) {
    console.warn('Google popup sign-in note:', error?.code || error?.message);
    throw error;
  } finally {
    isSigningIn = false;
  }
}

export const googleBasicSignIn = () => runPopupSignIn(loginProvider);

export const googleSignIn = () => runPopupSignIn(loginProvider);

export const googleCalendarOAuthSignIn = () => runPopupSignIn(provider, { withCalendarScope: true });

export const googleDriveOAuthSignIn = () => runPopupSignIn(driveProvider, { withDriveScope: true });

export const googleGmailOAuthSignIn = () => runPopupSignIn(gmailProvider, { withGmailScope: true });

export const googleWorkspaceOAuthSignIn = () =>
  runPopupSignIn(workspaceProvider, {
    withCalendarScope: true,
    withDriveScope: true,
    withGmailScope: true,
  });

export const getAccessToken = async () => {
  if (cachedAccessToken && hasCalendarScope) return cachedAccessToken;
  return null;
};

export const getDriveAccessToken = async () => {
  if (cachedDriveAccessToken && hasDriveScope) return cachedDriveAccessToken;
  return null;
};

export const getGmailAccessToken = async () => {
  if (cachedGmailAccessToken && hasGmailScope) return cachedGmailAccessToken;
  return null;
};

export const clearGmailAuth = () => {
  cachedGmailAccessToken = null;
  hasGmailScope = false;
};

export const hasAccessToken = () => Boolean(cachedAccessToken && hasCalendarScope);

export const hasDriveAccess = () => Boolean(cachedDriveAccessToken && hasDriveScope);

export const hasGmailAccess = () => Boolean(cachedGmailAccessToken && hasGmailScope);

export const getConnectedCalendarEmail = () =>
  (hasCalendarScope ? (auth.currentUser?.email || manualConnectedUser?.email || '') : '');

export const getConnectedWorkspaceEmail = () =>
  auth.currentUser?.email || manualConnectedUser?.email || '';

export const logout = async () => {
  try { await auth.signOut(); } catch {}
  cachedGmailAccessToken = null;
  hasGmailScope = false;
  clearDriveAuth();
  clearCalendarAuth();
};
