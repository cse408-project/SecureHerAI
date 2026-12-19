import { demo } from "./demo";
import type * as Notifications from "expo-notifications";
import { nativeNotifications } from "./nativeNotifications";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { disableBrowserPush, enableBrowserPush } from "./browserPush";
import api from "./api";

if (Platform.OS !== "web") nativeNotifications().setNotificationHandler({
  handleNotification: async (notification) => ({
    shouldShowAlert: true,
    shouldPlaySound: Boolean(notification.request.content.data?.tripWarning) || !notification.request.content.data?.tripId,
    shouldSetBadge: !notification.request.content.data?.tripId,
    shouldShowBanner: true,
    shouldShowList: true,
    priority: nativeNotifications().AndroidNotificationPriority.MAX,
  }),
});

/**
 * Service for handling push notifications with Expo
 */
class PushNotificationService {
  private deviceToken: string | null = null;
  private notificationListener: Notifications.Subscription | null = null;
  private responseListener: Notifications.Subscription | null = null;

  async initialize(prompt = false): Promise<string | null> {
    if (demo) return null;
    if (Platform.OS === "android") await this.configureAndroidChannel();
    const cfg = await api.request<{ android: boolean; vapidPublicKey: string }>("/push/config");
    if (Platform.OS === "web") return enableBrowserPush(cfg.vapidPublicKey, prompt);
    if (Platform.OS !== "android" || !cfg.android) return null;
    const permissions = prompt ? await nativeNotifications().requestPermissionsAsync() : await nativeNotifications().getPermissionsAsync();
    if (!permissions.granted) return null;
    const native = await nativeNotifications().getDevicePushTokenAsync();
    this.deviceToken = String(native.data);
    return this.deviceToken;
  }

  async hasPermission(): Promise<boolean> {
    if (Platform.OS === "web") return typeof Notification !== "undefined" && Notification.permission === "granted";
    return (await nativeNotifications().getPermissionsAsync()).granted;
  }

  async enable(): Promise<boolean> {
    const token = await this.initialize(true);
    if (!token) return false;
    return Platform.OS === "web" || this.registerWithBackend();
  }

  private async configureAndroidChannel(): Promise<void> {
    // Omit sound to inherit Android's default. Expo treats strings as bundled filenames.
    await nativeNotifications().setNotificationChannelAsync("emergency-alerts", {
      name: "Emergency Alerts",
      importance: nativeNotifications().AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#FF0000",
      enableLights: true,
      enableVibrate: true,
      lockscreenVisibility: nativeNotifications().AndroidNotificationVisibility.PRIVATE,
      bypassDnd: false,
    });

    await nativeNotifications().setNotificationChannelAsync("general", {
      name: "General Notifications",
      importance: nativeNotifications().AndroidImportance.DEFAULT,
    });
  }

  /**
   * Register push token with backend
   */
  async registerWithBackend(
    deviceId?: string,
    deviceName?: string
  ): Promise<boolean> {
    if (!this.deviceToken) {
      console.log("No push token available to register");
      return false;
    }

    try {
      const result = await api.registerDeviceToken({
        token: this.deviceToken,
        tokenType: "FCM",
        platform: Platform.OS.toUpperCase(),
        deviceId,
        deviceName: deviceName || Device.modelName || "Unknown Device",
      });
      return result.success;
    } catch (error) {
      console.error("Failed to register push token with backend:", error);
      return false;
    }
  }

  /**
   * Add listener for received notifications
   */
  addNotificationListener(
    callback: (notification: Notifications.Notification) => void
  ): void {
    this.notificationListener =
      nativeNotifications().addNotificationReceivedListener(callback);
  }

  /**
   * Add listener for notification responses (when user taps notification)
   */
  addResponseListener(
    callback: (response: Notifications.NotificationResponse) => void
  ): void {
    this.responseListener =
      nativeNotifications().addNotificationResponseReceivedListener(callback);
  }

  /**
   * Remove all listeners
   */
  removeListeners(): void {
    if (this.notificationListener) {
      this.notificationListener.remove();
      this.notificationListener = null;
    }
    if (this.responseListener) {
      this.responseListener.remove();
      this.responseListener = null;
    }
  }

  /**
   * Get current push token
   */
  getPushToken(): string | null {
    return this.deviceToken;
  }

  /**
   * Schedule a local notification
   */
  async scheduleLocalNotification(
    title: string,
    body: string,
    data?: Record<string, unknown>,
    seconds: number = 1
  ): Promise<string> {
    return await nativeNotifications().scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
        priority: nativeNotifications().AndroidNotificationPriority.HIGH,
      },
      trigger: {
        type: nativeNotifications().SchedulableTriggerInputTypes.TIME_INTERVAL,
        ...(Platform.OS === "android" && { channelId: "general" }),
        seconds,
      },
    });
  }

  /**
   * Show immediate notification
   */
  async showNotification(
    title: string,
    body: string,
    data?: Record<string, unknown>,
    channelId: string = "general"
  ): Promise<string> {
    return await nativeNotifications().scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
        priority: nativeNotifications().AndroidNotificationPriority.HIGH,
      },
      trigger: Platform.OS === "android" ? { channelId } : null,
    });
  }

  /**
   * Show emergency notification with high priority
   */
  async showEmergencyNotification(
    title: string,
    body: string,
    data?: Record<string, unknown>
  ): Promise<string> {
    return await nativeNotifications().scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
        priority: nativeNotifications().AndroidNotificationPriority.MAX,
      },
      trigger: Platform.OS === "android" ? { channelId: "emergency-alerts" } : null,
    });
  }

  /**
   * Clear all notifications
   */
  async clearAllNotifications(): Promise<void> {
    await nativeNotifications().dismissAllNotificationsAsync();
  }

  /**
   * Get badge count
   */
  async getBadgeCount(): Promise<number> {
    return await nativeNotifications().getBadgeCountAsync();
  }

  /**
   * Set badge count
   */
  async setBadgeCount(count: number): Promise<void> {
    await nativeNotifications().setBadgeCountAsync(count);
  }

  /**
   * Deactivate token on logout
   */
  async deactivateToken(): Promise<void> {
    if (demo) return;
    if (Platform.OS === "web") { await disableBrowserPush(); return; }
    if (this.deviceToken) {
      try {
        await api.deactivateDeviceToken(this.deviceToken);
        console.log("Push token deactivated");
      } catch (error) {
        console.error("Failed to deactivate push token:", error);
      }
    }
    this.deviceToken = null;
  }
}

export const pushNotificationService = new PushNotificationService();
export default pushNotificationService;
