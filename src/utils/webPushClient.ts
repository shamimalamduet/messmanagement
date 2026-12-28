import { PushSubscriptionTarget } from '../types';
import {
  deletePushSubscriptionFromCloud,
  savePushSubscriptionToCloud,
} from '../services/firestoreSync';

export type WebPushStatus =
  | 'unsupported'
  | 'ios-needs-homescreen'
  | 'denied'
  | 'default'
  | 'subscribed'
  | 'error';

function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function getSwRegistrationForTarget(
  target: PushSubscriptionTarget
): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    if (target === 'portal') {
      const existing = await navigator.serviceWorker.getRegistration('/border/');
      if (existing) return existing;
      return await navigator.serviceWorker.register('/portal-sw.js', { scope: '/border/' });
    }
    const existingMain = await navigator.serviceWorker.getRegistration('/');
    if (existingMain) return existingMain;
    return await navigator.serviceWorker.ready;
  } catch {
    return null;
  }
}

export async function computePushSubId(endpoint: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const data = new TextEncoder().encode(endpoint);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
    return `sub_${hex}`;
  }
  let h = 2166136261;
  for (let i = 0; i < endpoint.length; i += 1) {
    h ^= endpoint.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `sub_${(h >>> 0).toString(16)}`;
}

export async function getCurrentWebPushStatus(
  target: PushSubscriptionTarget
): Promise<WebPushStatus> {
  if (isIosDevice() && !isStandaloneDisplayMode() && !('Notification' in window)) {
    return 'ios-needs-homescreen';
  }
  if (!isWebPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'default';

  const reg = await getSwRegistrationForTarget(target);
  if (!reg?.pushManager) return 'default';
  try {
    const sub = await reg.pushManager.getSubscription();
    return sub ? 'subscribed' : 'default';
  } catch {
    return 'default';
  }
}

export async function subscribeToRealWebPush(
  target: PushSubscriptionTarget,
  ownerId: string,
  memberId?: string,
  requestPermission = true
): Promise<{ status: WebPushStatus; subId?: string }> {
  if (isIosDevice() && !isStandaloneDisplayMode() && !('Notification' in window)) {
    return { status: 'ios-needs-homescreen' };
  }
  if (!isWebPushSupported()) {
    return { status: 'unsupported' };
  }

  let permission = Notification.permission;
  if (permission === 'default' && requestPermission) {
    permission = await Notification.requestPermission();
  }
  if (permission === 'denied') return { status: 'denied' };
  if (permission !== 'granted') return { status: 'default' };

  try {
    const reg = await getSwRegistrationForTarget(target);
    if (!reg?.pushManager) return { status: 'unsupported' };

    const keyResp = await fetch('/api/push/vapid-public-key', { cache: 'no-store' });
    if (!keyResp.ok) return { status: 'error' };
    const { publicKey } = (await keyResp.json()) as { publicKey?: string };
    if (!publicKey) return { status: 'error' };

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }

    const json = sub.toJSON();
    const endpoint = json.endpoint || sub.endpoint;
    const p256dh = json.keys?.p256dh || '';
    const auth = json.keys?.auth || '';
    if (!endpoint || !p256dh || !auth) return { status: 'error' };

    const subId = await computePushSubId(endpoint);

    await Promise.allSettled([
      fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target,
          memberId,
          subscription: { endpoint, keys: { p256dh, auth } },
        }),
      }),
      savePushSubscriptionToCloud(ownerId, subId, {
        target,
        endpoint,
        p256dh,
        auth,
        memberId,
      }),
    ]);

    return { status: 'subscribed', subId };
  } catch {
    return { status: 'error' };
  }
}

export async function unsubscribeFromRealWebPush(
  target: PushSubscriptionTarget
): Promise<boolean> {
  if (!isWebPushSupported()) return false;
  try {
    const reg = await getSwRegistrationForTarget(target);
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return true;
    const endpoint = sub.endpoint;
    const subId = await computePushSubId(endpoint);
    await sub.unsubscribe();
    await Promise.allSettled([
      fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      }),
      deletePushSubscriptionFromCloud(subId),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function sendBackendWebPush(params: {
  target: 'portal' | 'manager' | 'all';
  title: string;
  message: string;
  silent?: boolean;
  tag?: string;
  url?: string;
}): Promise<{ ok: boolean; sent?: number }> {
  try {
    const resp = await fetch('/api/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!resp.ok) return { ok: false };
    const data = (await resp.json()) as { ok?: boolean; sent?: number };
    return { ok: Boolean(data.ok), sent: data.sent };
  } catch {
    return { ok: false };
  }
}
