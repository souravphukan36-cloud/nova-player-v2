import {
  collection,
  addDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  db,
  auth,
  signInWithGoogle,
  signOutFirebase,
  OperationType,
  handleFirestoreError,
} from '../lib/firebase';
import { getApiBaseUrl, setStreamAuthToken } from './apiConfig';

export interface ActiveSessionUser {
  id: string;
  name: string;
  email: string;
  role: 'member' | 'admin';
  deviceLabel?: string;
}

const DEVICE_ID_STORAGE_KEY = 'nova_device_id';

// Session token lives strictly in memory (never written to localStorage/sessionStorage)
let inMemorySessionToken: string | null = null;

export function getInMemorySessionToken(): string | null {
  return inMemorySessionToken;
}

export function setInMemorySessionToken(token: string | null) {
  inMemorySessionToken = token;
  setStreamAuthToken(token);
}

export function getAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (inMemorySessionToken) {
    headers['Authorization'] = `Bearer ${inMemorySessionToken}`;
  }
  return headers;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server-device-id';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 16) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `nv-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `nv-temp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Windows/i.test(ua)) return 'Windows Desktop';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac Browser';
  if (/Linux/i.test(ua)) return 'Linux Desktop';
  return 'Web Browser';
}

export function emitAuthExpired(reason?: string) {
  inMemorySessionToken = null;
  setStreamAuthToken(null);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('nova-auth-expired', {
        detail: { reason: reason || 'Your access session has expired or was revoked.' },
      })
    );
  }
}

export async function submitAccessRequest(params: {
  name: string;
  email: string;
  phone?: string;
}): Promise<{ id: string }> {
  const cleanName = params.name.trim();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPhone = (params.phone || '').trim();

  if (cleanName.length < 2 || cleanName.length > 100) {
    throw new Error('Please enter your name (2–100 characters).');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail) || cleanEmail.length > 160) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanPhone.length > 30) {
    throw new Error('Phone number must be 30 characters or fewer.');
  }

  const payload: {
    name: string;
    email: string;
    phone?: string;
    status: 'pending';
    requestedAt: ReturnType<typeof serverTimestamp>;
  } = {
    name: cleanName,
    email: cleanEmail,
    status: 'pending',
    requestedAt: serverTimestamp(),
  };
  if (cleanPhone) {
    payload.phone = cleanPhone;
  }

  try {
    const docRef = await addDoc(collection(db, 'accessRequests'), payload);
    return { id: docRef.id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'accessRequests');
  }
}

export async function loginWithAccessCode(params: {
  email: string;
  code: string;
}): Promise<ActiveSessionUser> {
  const apiBase = getApiBaseUrl();
  const res = await fetch(`${apiBase}/api/auth/member-login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: params.email.trim().toLowerCase(),
      code: params.code.trim(),
      deviceId: getOrCreateDeviceId(),
      deviceLabel: getDeviceLabel(),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.authenticated) {
    throw new Error(data?.error || 'Could not verify your access code.');
  }
  if (data.token) {
    setInMemorySessionToken(data.token);
  }
  return data.user as ActiveSessionUser;
}

export async function exchangeAdminFirebaseToken(idToken?: string): Promise<ActiveSessionUser> {
  const token = idToken || (await auth.currentUser?.getIdToken(true));
  if (!token) {
    throw new Error('Please sign in with Google first.');
  }
  const apiBase = getApiBaseUrl();
  const res = await fetch(`${apiBase}/api/auth/admin-session`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: token }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.authenticated) {
    throw new Error(data?.error || 'Admin verification failed.');
  }
  if (data.token) {
    setInMemorySessionToken(data.token);
  }
  return data.user as ActiveSessionUser;
}

export async function signInAdminWithGoogle(): Promise<ActiveSessionUser> {
  const fbUser = await signInWithGoogle();
  const idToken = await fbUser.getIdToken(true);
  return exchangeAdminFirebaseToken(idToken);
}

export async function checkCurrentSession(): Promise<ActiveSessionUser | null> {
  const apiBase = getApiBaseUrl();
  try {
    const res = await fetch(`${apiBase}/api/auth/session`, {
      method: 'GET',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
    if (!res.ok) {
      inMemorySessionToken = null;
      setStreamAuthToken(null);
      return null;
    }
    const data = await res.json().catch(() => null);
    if (data?.authenticated && data?.user) {
      return data.user as ActiveSessionUser;
    }
    return null;
  } catch {
    return null;
  }
}

export async function logoutSession(): Promise<void> {
  const apiBase = getApiBaseUrl();
  inMemorySessionToken = null;
  setStreamAuthToken(null);
  try {
    await fetch(`${apiBase}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: getAuthHeaders(),
    });
  } catch {}
  try {
    if (auth.currentUser) {
      await signOutFirebase();
    }
  } catch {}
}
