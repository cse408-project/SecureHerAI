import { Client, type IMessage } from "@stomp/stompjs";
import { Platform } from "react-native";
import { readBearer } from "./session";
import api from "./api";

// Event types for WebSocket messages
export interface EmergencyAlertMessage {
  alertId: number;
  victimName: string;
  victimPhone?: string;
  emergencyType: string;
  location: {
    latitude: number;
    longitude: number;
    address?: string;
  };
  distanceKm: number;
  timestamp: string;
  escalationLevel: number;
  batchNumber: number;
  message?: string;
}

export interface AlertUpdateMessage {
  alertId: number;
  status: string;
  updatedBy?: string;
  timestamp: string;
}

export interface NotificationMessage {
  type:
    | "EMERGENCY_ALERT"
    | "ALERT_UPDATE"
    | "ALERT_CANCELLED"
    | "SYSTEM"
    | "RESPONDER_LOCATION"
    | "RESPONDER_UPDATE"
    | "VICTIM_LOCATION";
  payload: EmergencyAlertMessage | AlertUpdateMessage | any;
}

type MessageCallback = (message: NotificationMessage) => void;
type ConnectionCallback = (connected: boolean) => void;

/**
 * WebSocket service for real-time emergency notifications
 */
class WebSocketService {
  private client: Client | null = null;
  private messageCallbacks: Set<MessageCallback> = new Set();
  private connectionCallbacks: Set<ConnectionCallback> = new Set();
  private connecting = false;
  private generation = 0;

  /**
   * Initialize and connect WebSocket
   */
  async connect(): Promise<boolean> {
    if (this.connecting || this.client?.active) return true;

    const generation = ++this.generation;
    this.connecting = true;

    try {
      const token = await readBearer();
      if (this.generation !== generation || (!token && Platform.OS !== "web")) return false;

      const client = new Client({
        brokerURL: api.getWebSocketUrl(),
        connectHeaders: token ? { Authorization: `Bearer ${token}` } : {},
        connectionTimeout: 10000,
        reconnectDelay: 3000,
        heartbeatIncoming: 2000,
        heartbeatOutgoing: 2000,
        onConnect: () => {
          if (this.client !== client) return;
          client.subscribe("/user/queue/emergency-alerts", (message) => this.handleMessage(message, "EMERGENCY_ALERT"));
          client.subscribe("/user/queue/emergency-updates", (message) => this.handleMessage(message, "ALERT_UPDATE"));
          client.subscribe("/user/queue/notifications", (message) => this.handleMessage(message, "SYSTEM"));
          this.connectionCallbacks.forEach((callback) => callback(true));
        },
        onWebSocketClose: () => {
          if (this.client === client) this.connectionCallbacks.forEach((callback) => callback(false));
        },
        onStompError: () => {
          if (this.client !== client) return;
          this.disconnect();
          console.warn("The realtime notification connection was rejected.");
        },
      });

      this.client = client;
      client.activate();
      return true;
    } catch (error) {
      if (this.generation === generation) {
        this.disconnect();
        console.warn("Could not start the realtime notification connection.", error);
      }
      return false;
    } finally {
      if (this.generation === generation) this.connecting = false;
    }
  }
  /**
   * Handle incoming WebSocket message
   */
  private handleMessage(message: IMessage, defaultType: string): void {
    try {
      const body = JSON.parse(message.body);
      const notification: NotificationMessage = {
        type: body.type || defaultType,
        payload: body.payload || body,
      };

      // Notify all registered callbacks IMMEDIATELY
      // Use setTimeout 0 to ensure UI updates don't block processing
      setTimeout(() => {
        this.messageCallbacks.forEach((callback) => {
          try {
            callback(notification);
          } catch (error) {
            console.error("WebSocket: Error in message callback:", error);
          }
        });
      }, 0);
    } catch (error) {
      console.error("WebSocket: Error parsing message:", error);
    }
  }

  /**
   * Disconnect WebSocket
   */
  disconnect(): void {
    this.generation++;
    this.connecting = false;
    const client = this.client;
    this.client = null;
    if (!client) return;
    void client.deactivate().catch(() => {});
    this.connectionCallbacks.forEach((callback) => callback(false));
  }

  /**
   * Check if WebSocket is connected
   */
  isConnected(): boolean {
    return this.client?.connected ?? false;
  }

  /**
   * Add listener for incoming messages
   */
  addMessageListener(callback: MessageCallback): () => void {
    this.messageCallbacks.add(callback);
    return () => this.messageCallbacks.delete(callback);
  }

  /**
   * Add listener for connection status changes
   */
  addConnectionListener(callback: ConnectionCallback): () => void {
    this.connectionCallbacks.add(callback);
    // Immediately notify of current status
    callback(this.isConnected());
    return () => this.connectionCallbacks.delete(callback);
  }

}

export const websocketService = new WebSocketService();
export default websocketService;
