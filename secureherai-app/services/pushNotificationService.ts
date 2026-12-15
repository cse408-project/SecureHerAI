import { demo } from "./demo";
import { AndroidImportance, AndroidNotificationVisibility } from "expo-notifications";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import { Platform } from "react-native";
import { disableBrowserPush, enableBrowserPush } from "./browserPush";
import api from "./api";

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async (notification) => ({
    shouldShowAlert: true,
    shouldPlaySound: Boolean(notification.request.content.data?.tripWarning) || !notification.request.content.data?.tripId,
    shouldSetBadge: !notification.request.content.data?.tripId,
    shouldShowBanner: true,
    shouldShowList: true,
    priority: Notifications.AndroidNotificationPriority.MAX,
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
    const cfg = await api.request<{ android: boolean; vapidPublicKey: string }>("/push/config");
    if (Platform.OS === "web") return enableBrowserPush(cfg.vapidPublicKey, prompt);
    if (Platform.OS !== "android" || !cfg.android) return null;
    await this.configureAndroidChannel();
    const permissions = prompt ? await Notifications.requestPermissionsAsync() : await Notifications.getPermissionsAsync();
    if (!permissions.granted) return null;
    const native = await Notifications.getDevicePushTokenAsync();
    this.deviceToken = String(native.data);
    return this.deviceToken;
  }

  async hasPermission(): Promise<boolean> {
    if (Platform.OS === "web") return typeof Notification !== "undefined" && Notification.permission === "granted";
    return (await Notifications.getPermissionsAsync()).granted;
  }

  async enable(): Promise<boolean> {
    const token = await this.initialize(true);
    if (!token) return false;
    return Platform.OS === "web" || this.registerWithBackend();
  }

  /**
   * Configure Android notification channel for emergency alerts
   */
  private async configureAndroidChannel(): Promise<void> {
    await Notifications.setNotificationChannelAsync("emergency-alerts", {
      name: "Emergency Alerts",
      importance: AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#FF0000",
      sound: "default",
      enableLights: true,
      enableVibrate: true,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
      bypassDnd: false,
    });

    await Notifications.setNotificationChannelAsync("general", {
      name: "General Notifications",
      importance: AndroidImportance.DEFAULT,
      sound: "default",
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
      Notifications.addNotificationReceivedListener(callback);
  }

  /**
   * Add listener for notification responses (when user taps notification)
   */
  addResponseListener(
    callback: (response: Notifications.NotificationResponse) => void
  ): void {
    this.responseListener =
      Notifications.addNotificationResponseReceivedListener(callback);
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
    return await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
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
    return await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
        priority: Notifications.AndroidNotificationPriority.HIGH,
        ...(Platform.OS === "android" && { channelId }),
      },
      trigger: null, // Immediate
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
    return await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data,
        sound: true,
        priority: Notifications.AndroidNotificationPriority.MAX,
        ...(Platform.OS === "android" && { channelId: "emergency-alerts" }),
      },
      trigger: null,
    });
  }

  /**
   * Clear all notifications
   */
  async clearAllNotifications(): Promise<void> {
    await Notifications.dismissAllNotificationsAsync();
  }

  /**
   * Get badge count
   */
  async getBadgeCount(): Promise<number> {
    return await Notifications.getBadgeCountAsync();
  }

  /**
   * Set badge count
   */
  async setBadgeCount(count: number): Promise<void> {
    await Notifications.setBadgeCountAsync(count);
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
