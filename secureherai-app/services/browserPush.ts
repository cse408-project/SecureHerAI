import api from "./api";

async function waitForPush<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The browser push service did not respond. Try again shortly.")), 12000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

export async function enableBrowserPush(publicKey: string, prompt: boolean) {
  if (!publicKey || typeof navigator === "undefined" || !isSecureContext
      || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return null;
  const permission = prompt ? await Notification.requestPermission() : Notification.permission;
  if (permission !== "granted") return null;
  await navigator.serviceWorker.register("/secureher-push.js");
  const registration = await waitForPush(navigator.serviceWorker.ready);
  const bytes = Uint8Array.from(atob(publicKey.replaceAll("-", "+").replaceAll("_", "/")), (char) => char.charCodeAt(0));
  const subscription = await registration.pushManager.getSubscription()
    ?? await waitForPush(registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes.buffer }));
  await api.request<void>("/push/web", { method: "PUT", body: JSON.stringify(subscription.toJSON()) });
  return subscription.endpoint;
}

export async function disableBrowserPush() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  try {
    await api.request<void>("/push/web", { method: "DELETE", body: JSON.stringify({ endpoint: subscription.endpoint }) });
  } finally {
    await subscription.unsubscribe();
  }
}
