import { apiRequest } from './api';

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function getActivePushSubscription() {
  if (!isPushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

export async function subscribeDeviceToPush({ staticQrToken, memberId }) {
  if (!isPushSupported()) {
    throw new Error(
      'Web Push notifications are not supported in this browser (requires HTTPS and a modern browser; on iOS 16.4+ add the site to your Home Screen first).'
    );
  }

  const keyData = await apiRequest(`/api/scan/${staticQrToken}/push/public-key`);
  if (!keyData.configured || !keyData.publicKey) {
    throw new Error('Web Push VAPID keys are not configured on the server yet.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error(
      'Notification permission was blocked. Enable notifications in your browser settings and try again.'
    );
  }

  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
    });
  }

  const result = await apiRequest(`/api/scan/${staticQrToken}/push/subscribe`, {
    method: 'POST',
    body: {
      memberId,
      subscription: subscription.toJSON(),
    },
  });

  return { subscription, result };
}

export async function unsubscribeDeviceFromPush({ staticQrToken, memberId }) {
  if (!isPushSupported()) return { removed: 0 };

  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  if (!registration) return { removed: 0 };

  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return { removed: 0 };

  try {
    await apiRequest(`/api/scan/${staticQrToken}/push/unsubscribe`, {
      method: 'DELETE',
      body: {
        endpoint: subscription.endpoint,
        memberId,
      },
    });
  } catch {
    // Still attempt local unsubscribe so the browser doesn't hold a stale binding
  }

  await subscription.unsubscribe().catch(() => {});
  return { removed: 1 };
}
