import type { NearbyNotice } from "../services/nearby";
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useEffectEvent,
  useRef,
  ReactNode,
} from "react";
import { Platform, AppState, AppStateStatus } from "react-native";
import { router } from "expo-router";
import { useAuth } from "./AuthContext";
import ApiService from "../services/api";
import {
  websocketService,
  NotificationMessage,
  EmergencyAlertMessage,
} from "../services/websocketService";
import { pushNotificationService } from "../services/pushNotificationService";
import {
  Notification,
  AlertNotificationsResponse,
  AcceptEmergencyRequest,
} from "../types/notification";

interface EmergencyAlert extends EmergencyAlertMessage {
  id: string;
  receivedAt: Date;
  acknowledged: boolean;
}

interface NotificationContextType {
  // State
  notifications: Notification[];
  emergencyAlerts: EmergencyAlert[];
  unreadCount: number;
  syncFailed: boolean;
  backgroundReady: boolean;
  enableBackgroundNotifications: () => Promise<boolean>;
  confirmPushRegistration: () => void;
  nearby: NearbyNotice[];
  seen: string[];
  acknowledge: (keys: string[]) => void;
  loading: boolean;
  error: string | null;
  isConnected: boolean;

  // Actions
  fetchNotifications: (page?: number, size?: number) => Promise<void>;
  fetchUnreadNotifications: () => Promise<void>;
  refreshNotificationCount: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<boolean>;
  markAllAsRead: () => Promise<boolean>;
  acceptEmergency: (request: AcceptEmergencyRequest) => Promise<boolean>;
  getAlertNotifications: (
    alertId: string,
  ) => Promise<AlertNotificationsResponse | null>;
  clearError: () => void;
  addNotification: (notification: Notification) => void;

  // Real-time actions
  clearEmergencyAlert: (alertId: number) => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(
  undefined,
);

interface NotificationProviderProps {
  children: ReactNode;
}

export function NotificationProvider({ children }: NotificationProviderProps) {
  const { user } = useAuth();
  return <AccountNotifications key={user?.userId ?? "signed-out"}>{children}</AccountNotifications>;
}

function AccountNotifications({ children }: NotificationProviderProps) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [emergencyAlerts, setEmergencyAlerts] = useState<EmergencyAlert[]>([]);
  const [nearby, setNearby] = useState<NearbyNotice[]>([]);
  const [seen, setSeen] = useState<string[]>([]);
  const [backgroundReady, setBackgroundReady] = useState(false);
  const registration = useRef(0);
  const countRequest = useRef<AbortController | null>(null);
  const [syncFailed, setSyncFailed] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  const appState = useRef(AppState.currentState);
  const { user } = useAuth();

  // Fetch all notifications
  const fetchNotifications = async (page?: number, size?: number) => {
    setLoading(true);
    setError(null);
    try {
      const response = await ApiService.getNotifications(page, size);
      if (response.success && response.data) {
        setNotifications(response.data.notifications || []);
        setUnreadCount(response.data.unreadCount || 0);
      } else {
        setError(response.error || "Failed to fetch notifications");
      }
    } catch (err) {
      setError("Network error while fetching notifications");
      console.error("Error fetching notifications:", err);
    } finally {
      setLoading(false);
    }
  };

  // Fetch unread notifications only
  const fetchUnreadNotifications = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await ApiService.getUnreadNotifications();
      if (response.success && response.data) {
        const unreadNotifications = response.data.notifications || [];
        // Update existing notifications with unread ones
        setNotifications((prev) => {
          const unreadIds = unreadNotifications.map((n: Notification) => n.id);
          const filteredPrev = prev.filter((n) => !unreadIds.includes(n.id));
          return [...unreadNotifications, ...filteredPrev];
        });
        setUnreadCount(unreadNotifications.length);
      } else {
        setError(response.error || "Failed to fetch unread notifications");
      }
    } catch (err) {
      setError("Network error while fetching unread notifications");
      console.error("Error fetching unread notifications:", err);
    } finally {
      setLoading(false);
    }
  };

  const refreshNotificationCount = async () => {
    if (countRequest.current || appState.current === "background") return;
    if (Platform.OS === "web" && navigator.onLine === false) {
      setSyncFailed(true);
      setNearby([]);
      return;
    }
    const request = new AbortController();
    countRequest.current = request;
    try {
      const response = await ApiService.getNotificationCount(request.signal);
      if (request.signal.aborted) return;
      setSyncFailed(!response.success);
      setNearby(response.success ? response.data.nearby ?? [] : []);
      if (response.success) setUnreadCount(response.data.unreadCount);
    } finally {
      if (countRequest.current === request) countRequest.current = null;
    }
  };

  // Mark notification as read
  const markAsRead = async (notificationId: string): Promise<boolean> => {
    try {
      const response = await ApiService.markNotificationAsRead(notificationId);
      if (response.success) {
        // Update local state
        setNotifications((prev) =>
          prev.map((n) =>
            n.id === notificationId ? { ...n, isRead: true } : n,
          ),
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
        void refreshNotificationCount();
        return true;
      } else {
        setError(response.error || "Failed to mark notification as read");
        return false;
      }
    } catch (err) {
      setError("Network error while marking notification as read");
      console.error("Error marking notification as read:", err);
      return false;
    }
  };

  // Mark all notifications as read
  const markAllAsRead = async (): Promise<boolean> => {
    try {
      const response = await ApiService.markAllNotificationsAsRead();
      if (response.success) {
        // Update local state
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
        void refreshNotificationCount();
        return true;
      } else {
        setError(response.error || "Failed to mark all notifications as read");
        return false;
      }
    } catch (err) {
      setError("Network error while marking all notifications as read");
      console.error("Error marking all notifications as read:", err);
      return false;
    }
  };

  // Accept emergency response
  const acceptEmergency = async (
    request: AcceptEmergencyRequest,
  ): Promise<boolean> => {
    try {
      const response = await ApiService.acceptEmergencyResponse(request);
      if (response.success) {
        // Refresh notifications to get updated state
        await fetchNotifications();
        return true;
      } else {
        setError(response.error || "Failed to accept emergency response");
        return false;
      }
    } catch (err) {
      setError("Network error while accepting emergency response");
      console.error("Error accepting emergency response:", err);
      return false;
    }
  };

  // Get notifications for a specific alert
  const getAlertNotifications = async (
    alertId: string,
  ): Promise<AlertNotificationsResponse | null> => {
    try {
      const response = await ApiService.getNotificationsForAlert(alertId);
      if (response.success) {
        return response.data as AlertNotificationsResponse;
      } else {
        setError(response.error || "Failed to fetch alert notifications");
        return null;
      }
    } catch (err) {
      setError("Network error while fetching alert notifications");
      console.error("Error fetching alert notifications:", err);
      return null;
    }
  };

  // Add a new notification (for real-time updates)
  const addNotification = (notification: Notification) => {
    setNotifications((prev) => [notification, ...prev]);
    if (!notification.isRead) {
      setUnreadCount((prev) => prev + 1);
    }
  };

  // Clear error
  const clearError = () => {
    setError(null);
  };

  // =====================
  // Real-time Notification Functions
  // =====================

  // Initialize push notifications
  async function enableBackgroundNotifications() {
    const request = ++registration.current;
    try {
      const enabled = await pushNotificationService.enable();
      if (request === registration.current) setBackgroundReady(enabled);
      return enabled;
    } catch (cause) {
      if (request === registration.current) setBackgroundReady(false);
      throw cause;
    }
  }

  const checkPermission = useEffectEvent(async () => {
    if (!backgroundReady) return;
    const request = registration.current;
    const granted = await pushNotificationService.hasPermission().catch(() => false);
    if (request === registration.current && !granted) setBackgroundReady(false);
  });

  const initializePushNotifications = useEffectEvent(async (isActive: () => boolean) => {
    const request = ++registration.current;
    try {
      const token = await pushNotificationService.initialize();
      if (!isActive()) return;
      const enabled = !!token && (Platform.OS === "web" || await pushNotificationService.registerWithBackend());
      if (!isActive()) return;
      if (request === registration.current) setBackgroundReady(enabled);
      if (Platform.OS === "web") return;
      pushNotificationService.removeListeners();
      pushNotificationService.addNotificationListener(() => { void refreshNotificationCount(); });
      pushNotificationService.addResponseListener(() => router.push({ pathname: "/(tabs)/sos", params: { view: "inbox" } }));
    } catch (err) {
      if (isActive() && request === registration.current) setBackgroundReady(false);
      if (Platform.OS !== "web") console.error("Failed to initialize push notifications:", err);
    }
  });

  // Handle incoming emergency alert
  const handleEmergencyAlert = (alert: EmergencyAlertMessage) => {
    const emergencyAlert: EmergencyAlert = {
      ...alert,
      id: `alert-${alert.alertId}-${Date.now()}`,
      receivedAt: new Date(),
      acknowledged: false,
    };

    setEmergencyAlerts((prev) => {
      // Avoid duplicates
      const exists = prev.some((a) => a.alertId === alert.alertId);
      if (exists) return prev;
      return [emergencyAlert, ...prev];
    });

    void refreshNotificationCount();
  };

  const handleWebSocketMessage = useEffectEvent((message: NotificationMessage) => {
    switch (message.type) {
      case "EMERGENCY_ALERT":
        handleEmergencyAlert(message.payload as EmergencyAlertMessage);
        break;

      case "ALERT_UPDATE":
      case "RESPONDER_UPDATE":
      case "RESPONDER_LOCATION":
      case "VICTIM_LOCATION":
        // Update existing alert status IMMEDIATELY
        const update = message.payload;
        setEmergencyAlerts((prev) => {
          const updated = prev.map((alert) =>
            alert.alertId === update.alertId
              ? { ...alert, ...update, receivedAt: new Date() }
              : alert,
          );
          return updated;
        });
        break;

      case "ALERT_CANCELLED":
        // Remove cancelled alert IMMEDIATELY
        setEmergencyAlerts((prev) =>
          prev.filter((alert) => alert.alertId !== message.payload.alertId),
        );
        break;

      case "SYSTEM":
        void refreshNotificationCount();
        break;
    }
  });

  // Clear a specific emergency alert
  const clearEmergencyAlert = (alertId: number) => {
    setEmergencyAlerts((prev) =>
      prev.filter((alert) => alert.alertId !== alertId),
    );
  };

  useEffect(() => {
    if (!user?.userId) return;

    let active = true;
    const removeMessageListener = websocketService.addMessageListener(message => handleWebSocketMessage(message));
    const removeConnectionListener = websocketService.addConnectionListener(setIsConnected);
    void websocketService.connect();
    const reconnect = () => {
      if (!active) return;
      void websocketService.connect();
      void refreshNotificationCount();
    };
    const pause = () => {
      countRequest.current?.abort();
      countRequest.current = null;
    };
    const offline = () => { pause(); setNearby([]); setSyncFailed(true); };
    if (Platform.OS === "web") {
      window.addEventListener("online", reconnect);
      window.addEventListener("offline", offline);
    }
    const refreshOnStart = setTimeout(() => {
      void initializePushNotifications(() => active);
      void refreshNotificationCount();
    }, 0);
    const timer = setInterval(() => { void refreshNotificationCount(); }, 20000);
    appState.current = AppState.currentState;

    const subscription = AppState.addEventListener(
      "change",
      (nextAppState: AppStateStatus) => {
        appState.current = nextAppState;
        if (nextAppState === "active") {
          reconnect();
          void checkPermission();
        } else pause();
      },
    );

    return () => {
      active = false;
      pause();
      if (Platform.OS === "web") {
        window.removeEventListener("online", reconnect);
        window.removeEventListener("offline", offline);
      }
      clearTimeout(refreshOnStart);
      clearInterval(timer);
      subscription.remove();
      removeMessageListener();
      removeConnectionListener();
      websocketService.disconnect();
      pushNotificationService.removeListeners();
      setIsConnected(false);
    };
  }, [user?.userId]);

  const value: NotificationContextType = {
    notifications,
    emergencyAlerts,
    unreadCount,
    syncFailed,
    backgroundReady, enableBackgroundNotifications,
    confirmPushRegistration: () => {
      registration.current++;
      setBackgroundReady(true);
    },
    nearby, seen,
    acknowledge: keys => setSeen(prev => [...new Set([...prev, ...keys])].slice(-100)),
    loading,
    error,
    isConnected,
    fetchNotifications,
    fetchUnreadNotifications,
    refreshNotificationCount,
    markAsRead,
    markAllAsRead,
    acceptEmergency,
    getAlertNotifications,
    clearError,
    addNotification,
    clearEmergencyAlert,
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (context === undefined) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider",
    );
  }
  return context;
}

export default NotificationContext;
