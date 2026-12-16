import { api } from './api';

export const isStandalone = () =>
  (window.matchMedia?.('(display-mode: standalone)').matches ?? false) || (navigator as unknown as { standalone?: boolean }).standalone === true;

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function b64ToBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function enablePush(): Promise<string> {
  if (!window.isSecureContext) return 'Notifications need HTTPS. Open the app through your HTTPS tunnel address (see README).';
  if (!pushSupported()) return isStandalone() ? 'This iOS version does not support web notifications (needs iOS 16.4+).' : 'On iPhone, notifications work only after Add to Home Screen. Open the app from your Home Screen and try again.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'Notifications were not allowed. You can enable them in iOS Settings → Notifications → Scent Hunter.';
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api.pushKey();
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }));
  await api.pushSubscribe(sub.toJSON());
  return 'ok';
}

/** After a server restart (free hosting) the server may have forgotten this phone: send the subscription again. */
export async function resubscribePush() {
  try {
    if (!window.isSecureContext || !pushSupported() || Notification.permission !== 'granted') return;
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) await api.pushSubscribe(sub.toJSON());
  } catch { /* best effort */ }
}
