import api from "./api";

const unavailable = "Background notifications need a supported browser and a secure connection.";
const blocked = "Allow notifications for this site in your browser settings, then try again.";
const providerError = "Your browser could not connect to its push service. Try a regular window, check your connection and retry.";
const braveError = "In Brave, open Settings → Privacy and security, turn on “Use Google services for push messaging”, then relaunch Brave and retry.";
const saveError = "Could not register this browser with SecureHerAI. Check your connection and try again.";

async function waitForPush<T>(operation: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Push timeout")), 15000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

function supported() {
  return typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator
    && "PushManager" in window && "Notification" in window;
}

export async function browserPushActive() {
  if (!supported() || Notification.permission !== "granted") return false;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return !!(await registration?.pushManager.getSubscription());
}

async function subscribe(registration: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>, prompt: boolean) {
  const manager = registration.pushManager;
  const existing = await manager.getSubscription();
  if (existing) {
    const current = existing.options?.applicationServerKey;
    if (!current || (current.byteLength === key.length && new Uint8Array(current).every((b, i) => b === key[i]))) {
      return existing;
    }
    if (!prompt) return null;
    if (!await existing.unsubscribe()) throw new Error("Subscription has changed");
  }
  if (!prompt) return null;
  return manager.subscribe({ userVisibleOnly: true, applicationServerKey: key.buffer });
}

export async function enableBrowserPush(prompt: boolean) {
  if (!supported()) {
    if (!prompt) return null;
    throw new Error(unavailable);
  }
  if (Notification.permission !== "granted") {
    if (!prompt) return null;
    if (Notification.permission === "denied") throw new Error(blocked);
    // Keep the permission request inside the click, before any network work.
    const permission = await Notification.requestPermission().catch(() => "denied");
    if (permission !== "granted") {
      throw new Error(permission === "denied" ? blocked : "Choose Allow when your browser asks to show notifications.");
    }
  }
  const cfg = await api.request<{ vapidPublicKey: string }>("/push/config").catch(() => null);
  if (!cfg) throw new Error(saveError);
  const key = cfg.vapidPublicKey?.trim();
  if (!key || !/^B[A-P][A-Za-z0-9_-]{85}=?$/.test(key)) {
    throw new Error("Web push is unavailable on the server. Check the in-app inbox for updates.");
  }
  const bytes = Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), char => char.charCodeAt(0));
  let registration: ServiceWorkerRegistration;
  try {
    await waitForPush(navigator.serviceWorker.register("/secureher-push.js"));
    registration = await waitForPush(navigator.serviceWorker.ready);
  } catch {
    throw new Error("This browser could not start the notification service. Reload the page and try again.");
  }
  let subscription: PushSubscription | null;
  try {
    subscription = await waitForPush(subscribe(registration, bytes, prompt));
  } catch {
    if (String(Notification.permission) === "denied") throw new Error(blocked);
    const brave = (navigator as Navigator & { brave?: { isBrave(): Promise<boolean> } }).brave;
    throw new Error(await brave?.isBrave?.().catch(() => false) ? braveError : providerError);
  }
  if (!subscription) return null;
  try {
    await api.request<void>("/push/web", { method: "PUT", body: JSON.stringify(subscription.toJSON()) });
  } catch {
    throw new Error(saveError);
  }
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
