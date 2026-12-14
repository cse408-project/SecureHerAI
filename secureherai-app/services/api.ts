import { Platform } from "react-native";
import { readBearer } from "./session";
import {
  SubmitReportRequest,
  GenericReportResponse,
  UserReportsResponse,
  ReportDetailsResponse,
  UploadEvidenceRequest,
  UpdateReportRequest,
} from "../types/report";

const serviceUrl = (process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Platform.OS === "android" ? "http://10.0.2.2:8080" : "http://localhost:8080")).replace(/\/+$/, "");
export const API_BASE_URL = serviceUrl.endsWith("/api") ? serviceUrl : serviceUrl + "/api";

const fetch = (url: string, options: RequestInit = {}) => {
  const headers = new Headers(options.headers);
  if (Platform.OS === "web") headers.set("X-SecureHer-Client", "web");
  return globalThis.fetch(url, { credentials: "include", ...options, headers });
};

type AuthListener = (event: { endpoint: string }) => void;
const authListeners = new Set<AuthListener>();
export const AUTH_EVENTS = { UNAUTHORIZED: "unauthorized" } as const;
export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export const authEvents = {
  on(_event: "unauthorized", listener: AuthListener) { authListeners.add(listener); },
  removeListener(_event: "unauthorized", listener: AuthListener) { authListeners.delete(listener); },
  emit(_event: "unauthorized", details: { endpoint: string }) { authListeners.forEach((listener) => listener(details)); },
};

class ApiService {
  // Track if we're already handling a 401 to prevent multiple logouts
  private isHandling401 = false;

  // Handle 401 response - emit event for AuthContext to handle
  // ONLY triggers logout if user was actually logged in (had a token)
  private async handle401Response(endpoint: string): Promise<void> {
    if (this.isHandling401) {
      return;
    }

    // Check if there's actually a token stored - if not, user isn't logged in yet
    // This prevents logout during OAuth flow before token is saved
    const token = await readBearer();
    if (!token && Platform.OS !== "web") {
      return;
    }

    this.isHandling401 = true;

    // Emit unauthorized event for AuthContext to handle
    authEvents.emit(AUTH_EVENTS.UNAUTHORIZED, { endpoint });

    // Reset the flag after a short delay to allow re-triggering if needed
    setTimeout(() => {
      this.isHandling401 = false;
    }, 5000);
  }

  // Helper method to check response and handle 401
  private async handleResponse<T>(
    response: Response,
    endpoint: string,
    skipAuthCheck: boolean = false,
  ): Promise<{ ok: boolean; data?: T; status: number }> {
    if (response.status === 401 && !skipAuthCheck) {
      await this.handle401Response(endpoint);
      return { ok: false, status: 401 };
    }
    return { ok: response.ok, status: response.status };
  }

  private async getHeaders(
    includeAuth: boolean = false,
  ): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    if (includeAuth) {
      const token = await readBearer();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    return headers;
  }

  // Authenticated fetch that handles 401 automatically
  private async authenticatedFetch(
    url: string,
    options: RequestInit = {},
    endpoint: string,
  ): Promise<Response> {
    const response = await fetch(url, {
      ...options,
      headers: await this.getHeaders(true),
    });

    // Handle 401 Unauthorized - trigger logout
    if (response.status === 401) {
      await this.handle401Response(endpoint);
    }

    return response;
  }

  async logoutSession() {
    await this.request<void>("/auth/logout", { method: "POST" });
  }

  async request<T>(path: string, { timeoutMs, ...options }: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
    const headers = new Headers(options.headers);
    const explicitAuthorization = headers.get("Authorization");
    const token = await readBearer();
    if (token && !headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
    if (typeof options.body === "string") headers.set("Content-Type", "application/json");
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (options.signal?.aborted) abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, timeoutMs ?? (options.body instanceof FormData ? 30000 : 12000));
    try {
      const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, signal: controller.signal });
      if (!response.ok) {
        if (response.status === 401 && !path.startsWith("/auth/") &&
            (!explicitAuthorization || explicitAuthorization === `Bearer ${await readBearer()}`)) {
          await this.handle401Response(path);
        }
        const data = await response.json().catch(() => ({}));
        throw new ApiRequestError(data.detail || data.error || data.message || `Request failed (${response.status})`, response.status);
      }
      if (response.status === 204) return undefined as T;
      return await response.json() as T;
    } finally {
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
    }
  }

  // Regular Authentication Methods
  async login(email: string, password: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: "POST",
        headers: await this.getHeaders(),
        body: JSON.stringify({ email, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        // Return the actual error message from the server
        return {
          success: false,
          error:
            data.error ||
            data.message ||
            `Server returned ${response.status}: ${response.statusText}`,
        };
      }

      return data;
    } catch (error) {
      console.error("API: Network error during login:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async verifyLoginCode(email: string, loginCode: string) {
    try {

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

      const response = await fetch(`${API_BASE_URL}/auth/verify-login-code`, {
        method: "POST",
        headers: await this.getHeaders(),
        body: JSON.stringify({ email, loginCode }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const data = await response.json();

      if (!response.ok) {
        // Return the actual error message from the server
        return {
          success: false,
          error:
            data.error ||
            data.message ||
            `Server returned ${response.status}: ${response.statusText}`,
        };
      }

      return data;
    } catch (error: any) {
      console.error("API: Network error during verification:", error);

      if (error.name === "AbortError") {
        return {
          success: false,
          error:
            "Request timed out. Please check your connection and try again.",
        };
      }

      return {
        success: false,
        error: `Network error: ${
          error.message || "Please check your connection and try again."
        }`,
      };
    }
  }

  // Alias for deep link compatibility
  async verifyLogin(data: { email: string; loginCode: string }) {
    return this.verifyLoginCode(data.email, data.loginCode);
  }
  async register(data: any) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/register`, {
        method: "POST",
        headers: await this.getHeaders(),
        body: JSON.stringify(data),
      });

      const responseData = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            responseData.error ||
            responseData.message ||
            `Server returned ${response.status}: ${response.statusText}`,
        };
      }

      return responseData;
    } catch (error) {
      console.error("API: Network error during registration:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async getUserProfile() {
    const response = await fetch(`${API_BASE_URL}/user/profile`, {
      method: "GET",
      headers: await this.getHeaders(true),
    });

    // Handle 401 Unauthorized
    if (response.status === 401) {
      await this.handle401Response("/user/profile");
      return { success: false, error: "User not authenticated" };
    }

    return response.json();
  }

  async getAlertUserDetails(alertId: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/responder/alert-details/${alertId}`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to fetch alert details",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching alert details:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async updateProfile(data: any) {
    const response = await fetch(`${API_BASE_URL}/user/profile`, {
      method: "PUT",
      headers: await this.getHeaders(true),
      body: JSON.stringify(data),
    });

    return response.json();
  }

  async getAlertParticipantLocation(alertId: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/sos/alerts/${alertId}/participant-location`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );

      const result = await response.json();

      if (response.ok) {
        return {
          success: true,
          participantLocation: result.participantLocation,
          participantInfo: result.participantInfo, // name, role, etc.
        };
      } else {
        return {
          success: false,
          error: result.error || "Failed to get participant location",
        };
      }
    } catch (error) {
      console.error("Get participant location API error:", error);
      return {
        success: false,
        error: error instanceof Error ? error.message : "Network error",
      };
    }
  }

  async forgotPassword(email: string) {
    const response = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
      method: "POST",
      headers: await this.getHeaders(),
      body: JSON.stringify({ email }),
    });

    return response.json();
  }

  async resetPassword(token: string, newPassword: string) {
    const response = await fetch(`${API_BASE_URL}/auth/reset-password`, {
      method: "POST",
      headers: await this.getHeaders(),
      body: JSON.stringify({ token, newPassword }),
    });

    return response.json();
  }

  async healthCheck() {
    const response = await fetch(`${API_BASE_URL}/isOk`, {
      method: "GET",
      headers: await this.getHeaders(),
    });

    return response.json();
  }


  // Trusted Contacts API Methods
  async getTrustedContacts() {
    try {
      const response = await fetch(`${API_BASE_URL}/contacts`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to fetch contacts",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching contacts:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async addTrustedContact(contact: {
    name: string;
    phone: string;
    relationship: string;
    email?: string;
    shareLocation?: boolean;
    smsEnabled?: boolean;
  }) {
    try {
      const response = await fetch(`${API_BASE_URL}/contacts/add`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ contact }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to add contact",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error adding contact:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async updateTrustedContact(
    contactId: string,
    contact: {
      name: string;
      phone: string;
      relationship: string;
      email?: string;
      shareLocation?: boolean;
      smsEnabled?: boolean;
    },
  ) {
    try {
      const response = await fetch(`${API_BASE_URL}/contacts/update`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ contactId, contact }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to update contact",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error updating contact:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async deleteTrustedContact(contactId: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/contacts/delete`, {
        method: "DELETE",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ contactId }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to delete contact",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error deleting contact:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  // Responder-specific contact methods

  // Settings API Methods (including notification preferences and SOS keyword)
  async getSettings() {
    try {
      const response = await fetch(`${API_BASE_URL}/settings`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      // Handle 401 Unauthorized - trigger logout
      if (response.status === 401) {
        await this.handle401Response("/settings");
        return { success: false, error: "User not authenticated" };
      }

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to fetch settings",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching settings:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async updateSettings(settings: {
    emailAlerts?: boolean;
    smsAlerts?: boolean;
    pushNotifications?: boolean;
    sosKeyword?: string;
  }) {
    try {
      const response = await fetch(`${API_BASE_URL}/settings`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify(settings),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to update settings",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error updating settings:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  // Notification Preferences API Methods (backward compatibility)
  async getNotificationPreferences() {
    try {
      const response = await fetch(`${API_BASE_URL}/settings`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error ||
            data.message ||
            "Failed to fetch notification preferences",
        };
      }

      // Return data in the format expected by existing code
      return {
        success: true,
        data: {
          emailAlerts: data.settings.emailAlerts,
          smsAlerts: data.settings.smsAlerts,
          pushNotifications: data.settings.pushNotifications,
        },
      };
    } catch (error) {
      console.error("API: Error fetching notification preferences:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async updateNotificationPreferences(preferences: {
    emailAlerts: boolean;
    smsAlerts: boolean;
    pushNotifications: boolean;
  }) {
    try {
      const response = await fetch(`${API_BASE_URL}/settings/notifications`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ preferences }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error ||
            data.message ||
            "Failed to update notification preferences",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error updating notification preferences:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  // SOS Keyword API Methods
  async getSosKeyword() {
    try {
      const response = await fetch(`${API_BASE_URL}/settings/sos-keyword`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to fetch SOS keyword",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching SOS keyword:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async updateSosKeyword(sosKeyword: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/settings/sos-keyword`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ sosKeyword }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to update SOS keyword",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error updating SOS keyword:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async deleteAccount(password: string, confirmationText: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/delete-account`, {
        method: "DELETE",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ password, confirmationText }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to delete account",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error deleting account:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  // Report API Methods
  async submitReport(
    reportData: SubmitReportRequest,
  ): Promise<GenericReportResponse> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/submit`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify(reportData),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Submit report error:", error);
      return {
        success: false,
        error: "Network error occurred while submitting report",
      };
    }
  }

  async getUserReports(): Promise<UserReportsResponse> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/user-reports`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      // Handle 401 Unauthorized - trigger logout
      if (response.status === 401) {
        await this.handle401Response("/report/user-reports");
        return { success: false, error: "User not authenticated" };
      }

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get user reports error:", error);
      return {
        success: false,
        error: "Network error occurred while fetching reports",
      };
    }
  }

  async getUserReportsByTime(
    start: string,
    end: string,
  ): Promise<UserReportsResponse> {
    try {
      const url = new URL(`${API_BASE_URL}/report/user-reports/time`);
      url.searchParams.append("start", start);
      url.searchParams.append("end", end);

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get user reports error:", error);
      return {
        success: false,
        error: "Network error occurred while fetching reports",
      };
    }
  }

  async getReportDetails(reportId: string): Promise<ReportDetailsResponse> {
    try {
      const response = await fetch(
        `${API_BASE_URL}/report/details?reportId=${reportId}`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get report details error:", error);
      return {
        success: false,
        error: "Network error occurred while fetching report details",
      };
    }
  }

  async getReportByAlertId(alertId: string): Promise<ReportDetailsResponse> {
    try {
      const response = await fetch(
        `${API_BASE_URL}/report/alert-report?alertId=${alertId}`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get report by alert ID error:", error);
      return {
        success: false,
        error: "Network error occurred while fetching report for alert",
      };
    }
  }

  async uploadEvidence(
    evidenceData: UploadEvidenceRequest,
  ): Promise<GenericReportResponse> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/upload-evidence`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify(evidenceData),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Upload evidence error:", error);
      return {
        success: false,
        error: "Network error occurred while uploading evidence",
      };
    }
  }

  async deleteEvidence(
    reportId: string,
    evidenceUrl: string,
  ): Promise<GenericReportResponse> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/delete-evidence`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify({
          reportId,
          evidenceUrl,
        }),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Delete evidence error:", error);
      return {
        success: false,
        error: "Network error occurred while deleting evidence",
      };
    }
  }

  async updateReport(
    updateData: UpdateReportRequest,
  ): Promise<GenericReportResponse> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/update`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify(updateData),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Update report error:", error);
      return {
        success: false,
        error: "Network error occurred while updating report",
      };
    }
  }

  async getPublicReports(): Promise<UserReportsResponse> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/all-reports`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      // Handle 401 Unauthorized - trigger logout
      if (response.status === 401) {
        await this.handle401Response("/report/all-reports");
        return { success: false, error: "User not authenticated" };
      }

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get all reports error:", error);
      return {
        success: false,
        error: "Network error occurred while fetching public reports",
      };
    }
  }

  async searchReports(
    query: string,
    page = 0,
    size = 50,
  ): Promise<UserReportsResponse> {
    try {
      const params = new URLSearchParams({
        query,
        page: page.toString(),
        size: size.toString(),
        sortBy: "createdAt",
        sortDir: "desc",
      });

      const response = await fetch(`${API_BASE_URL}/report/search?${params}`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Search reports error:", error);
      return {
        success: false,
        error: "Network error occurred while searching reports",
      };
    }
  }

  async filterReports(filters: {
    incidentType?: string;
    visibility?: string;
    status?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<UserReportsResponse> {
    try {
      const params = new URLSearchParams();

      Object.entries(filters).forEach(([key, value]) => {
        if (value) {
          params.append(key, value);
        }
      });

      const response = await fetch(`${API_BASE_URL}/report/filter?${params}`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Filter reports error:", error);
      return {
        success: false,
        error: "Network error occurred while filtering reports",
      };
    }
  }

  async getReportCategories(): Promise<{
    success: boolean;
    categories?: string[];
    error?: string;
  }> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/categories`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get report categories error:", error);
      return {
        success: false,
        error: "Network error occurred while fetching categories",
      };
    }
  }

  async getReportStats(): Promise<{
    success: boolean;
    stats?: any;
    error?: string;
  }> {
    try {
      const response = await fetch(`${API_BASE_URL}/report/stats`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get report stats error:", error);
      return {
        success: false,
        error: "Network error occurred while fetching statistics",
      };
    }
  }

  async deleteReport(reportId: string): Promise<GenericReportResponse> {
    try {

      // Check if we have auth token
      const token = await readBearer();
      if (!token) {
        console.error("API: No auth token found");
        return {
          success: false,
          error: "Authentication required. Please log in again.",
        };
      }

      const headers = await this.getHeaders(true);

      const url = `${API_BASE_URL}/report/delete?reportId=${reportId}`;

      const response = await fetch(url, {
        method: "DELETE",
        headers: headers,
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("API: Delete report error response:", errorText);

        if (response.status === 401) {
          return {
            success: false,
            error: "Authentication failed. Please log in again.",
          };
        } else if (response.status === 403) {
          return {
            success: false,
            error: "You don't have permission to delete this report.",
          };
        } else if (response.status === 404) {
          return {
            success: false,
            error: "Report not found.",
          };
        }

        try {
          const errorData = JSON.parse(errorText);
          return {
            success: false,
            error:
              errorData.error ||
              errorData.message ||
              `Server error: ${response.status}`,
          };
        } catch {
          return {
            success: false,
            error: `Server error: ${response.status} - ${errorText}`,
          };
        }
      }

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Delete report error:", error);
      return {
        success: false,
        error: "Network error occurred while deleting report",
      };
    }
  }

  // SOS Alert Methods

  async submitSOSTextCommand(
    message: string,
    keyword: string,
    location: { latitude: number; longitude: number; address: string },
  ) {
    try {
      const response = await fetch(`${API_BASE_URL}/sos/text-command`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify({
          message,
          keyword,
          location,
        }),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: SOS text command error:", error);
      return {
        success: false,
        error: "Network error occurred while submitting SOS text command",
      };
    }
  }

  async getUserAlerts() {
    try {
      const response = await fetch(`${API_BASE_URL}/sos/alerts`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get user alerts error:", error);
      return {
        success: false,
        error: "Network error occurred while getting user alerts",
      };
    }
  }

  /**
   * Get detailed information about a specific alert including responder info if available
   */
  async getAlertDetails(alertId: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/sos/alerts/${alertId}/details`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get alert details error:", error);
      return {
        success: false,
        error: "Network error occurred while getting alert details",
      };
    }
  }

  async getActiveAlerts() {
    try {
      const response = await fetch(`${API_BASE_URL}/sos/active-alerts`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get active alerts error:", error);
      return {
        success: false,
        error: "Network error occurred while getting active alerts",
      };
    }
  }

  /**
   * Get pending alerts for responder (alerts not yet accepted)
   */
  async getPendingAlerts() {
    try {
      const response = await fetch(`${API_BASE_URL}/responder/pending-alerts`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      // Handle 401 Unauthorized - trigger logout
      if (response.status === 401) {
        await this.handle401Response("/responder/pending-alerts");
        return { success: false, error: "User not authenticated" };
      }

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get pending alerts error:", error);
      return {
        success: false,
        error: "Network error occurred while getting pending alerts",
      };
    }
  }

  /**
   * Get accepted alerts for responder (alerts already accepted)
   */
  async getAcceptedAlerts() {
    try {
      const response = await fetch(
        `${API_BASE_URL}/responder/accepted-alerts`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );

      // Handle 401 Unauthorized - trigger logout
      if (response.status === 401) {
        await this.handle401Response("/responder/accepted-alerts");
        return { success: false, error: "User not authenticated" };
      }

      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get accepted alerts error:", error);
      return {
        success: false,
        error: "Network error occurred while getting accepted alerts",
      };
    }
  }

  /**
   * Get responder's historical alerts (excluding ACTIVE and CANCELED)
   */
  async getMyAlerts() {
    try {

      const response = await fetch(`${API_BASE_URL}/responder/my-alerts`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Get my alerts error:", error);
      return {
        success: false,
        error: "Network error occurred while getting my alerts",
      };
    }
  }

  async cancelAlert(alertId: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/sos/cancel`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify({
          alertId,
        }),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Cancel alert error:", error);
      return {
        success: false,
        error: "Network error occurred while canceling alert",
      };
    }
  }

  /**
   * Poke an alert to notify more nearby responders
   * Limited to MAX_POKES (2) per alert
   */
  async pokeAlert(alertId: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/sos/alerts/${alertId}/poke`,
        {
          method: "POST",
          headers: await this.getHeaders(true),
        },
      );
      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to poke alert",
          ...data,
        };
      }

      return data;
    } catch (error) {
      console.error("API: Poke alert error:", error);
      return {
        success: false,
        error: "Network error occurred while poking alert",
      };
    }
  }

  /**
   * Update alert severity
   * @param alertId The alert ID
   * @param severity The new severity (CRITICAL, HIGH, MEDIUM, LOW, FALSE_ALARM)
   */
  async getNotifications(page?: number, size?: number) {
    try {
      let url = `${API_BASE_URL}/notifications`;
      if (page !== undefined && size !== undefined) {
        url += `?page=${page}&size=${size}`;
      }

      const response = await fetch(url, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error: data.error || data.message || "Failed to fetch notifications",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching notifications:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  /**
   * Get unread notifications for the authenticated user
   */
  async getUnreadNotifications() {
    try {
      const response = await fetch(`${API_BASE_URL}/notifications/unread`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error ||
            data.message ||
            "Failed to fetch unread notifications",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching unread notifications:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  /**
   * Get notification count for the authenticated user
   */
  async getNotificationCount() {
    try {
      const response = await fetch(`${API_BASE_URL}/notifications/count`, {
        method: "GET",
        headers: await this.getHeaders(true),
      });

      // Handle 401 Unauthorized - trigger logout
      if (response.status === 401) {
        await this.handle401Response("/notifications/count");
        return { success: false, error: "User not authenticated" };
      }

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error || data.message || "Failed to fetch notification count",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching notification count:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  /**
   * Mark a notification as read
   */
  async markNotificationAsRead(notificationId: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/notifications/mark-read`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ notificationId }),
      });

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error || data.message || "Failed to mark notification as read",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error marking notification as read:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  /**
   * Mark all notifications as read
   */
  async markAllNotificationsAsRead() {
    try {
      const response = await fetch(
        `${API_BASE_URL}/notifications/mark-all-read`,
        {
          method: "POST",
          headers: await this.getHeaders(true),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error ||
            data.message ||
            "Failed to mark all notifications as read",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error marking all notifications as read:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  /**
   * Accept emergency response (for responders)
   */
  async acceptEmergencyResponse(requestData: {
    alertId: string;
    alertUserId: string;
    responderName: string;
    notificationId?: string;
  }) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/notifications/accept-emergency`,
        {
          method: "POST",
          headers: await this.getHeaders(true),
          body: JSON.stringify(requestData),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error || data.message || "Failed to accept emergency response",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error accepting emergency response:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  /**
   * Get all notifications for a specific alert (both in-app and email)
   */
  async getNotificationsForAlert(alertId: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/notifications/alert/${alertId}`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            data.error ||
            data.message ||
            "Failed to fetch notifications for alert",
        };
      }

      return { success: true, data: data };
    } catch (error) {
      console.error("API: Error fetching notifications for alert:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  /**
   * Accept an alert (for responders)
   */
  async acceptAlert(alertId: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/responder/accept-alert`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify({
          alertId,
        }),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Accept alert error:", error);
      return {
        success: false,
        error: "Network error occurred while accepting alert",
      };
    }
  }

  /**
   * Reject an alert (for responders)
   */
  async rejectAlert(alertId: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/responder/reject-alert`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify({
          alertId,
        }),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Reject alert error:", error);
      return {
        success: false,
        error: "Network error occurred while rejecting alert",
      };
    }
  }

  /**
   * Search for responders by badge number, name, or branch (for forward modal)
   */
  async searchResponders(query: string = "") {
    try {
      const queryParam = query ? `?query=${encodeURIComponent(query)}` : "";
      const response = await fetch(
        `${API_BASE_URL}/responder/search${queryParam}`,
        {
          method: "GET",
          headers: await this.getHeaders(true),
        },
      );

      if (response.status === 401) {
        await this.handle401Response("/responder/search");
        return { success: false, error: "User not authenticated" };
      }

      const data = await response.json();
      return data;
    } catch (error) {
      console.error("API: Search responders error:", error);
      return {
        success: false,
        error: "Network error occurred while searching responders",
      };
    }
  }

  /**
   * Forward an alert to one or more responders
   * @param alertId The alert to forward
   * @param responderIds Array of responder user IDs to forward to
   * @param badgeNumber (legacy) Single badge number to forward to
   */
  async forwardAlert(alertId: string, responderIdsOrBadge: string[] | string) {
    try {
      const isArray = Array.isArray(responderIdsOrBadge);

      const body = isArray
        ? { alertId, responderIds: responderIdsOrBadge }
        : { alertId, badgeNumber: responderIdsOrBadge };

      const response = await fetch(`${API_BASE_URL}/responder/forward-alert`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify(body),
      });
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Forward alert error:", error);
      return {
        success: false,
        error: "Network error occurred while forwarding alert",
      };
    }
  }

  /**
   * Cancel responder's response to an alert (responder can no longer respond)
   * This updates AlertResponder status to CANCELED
   */
  async cancelResponderResponse(alertId: string, reason?: string) {
    try {
      const response = await fetch(`${API_BASE_URL}/responder/cancel-alert`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ alertId, reason }),
      });

      const data = await response.json();
      return data;
    } catch (error) {
      console.error("API: Cancel responder response error:", error);
      return {
        success: false,
        error: "Network error occurred while canceling response",
      };
    }
  }

  /**
   * Update responder status for an alert (EN_ROUTE, ARRIVED, RESOLVED)
   */
  async updateResponderStatus(alertId: string, status: string, eta?: number) {
    try {
      const response = await fetch(`${API_BASE_URL}/responder/update-status`, {
        method: "PUT",
        headers: await this.getHeaders(true),
        body: JSON.stringify({ alertId, status, eta }),
      });

      const data = await response.json();
      return data;
    } catch (error) {
      console.error("API: Update responder status error:", error);
      return {
        success: false,
        error: "Network error occurred while updating status",
      };
    }
  }

  /**
   * Update alert status (for responders)
   */
  async updateAlertStatus(alertId: string, status: string, notes?: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/sos/alerts/${alertId}/status`,
        {
          method: "PUT",
          headers: await this.getHeaders(true),
          body: JSON.stringify({
            status,
            notes: notes || "",
          }),
        },
      );
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Update alert status error:", error);
      return {
        success: false,
        error: "Network error occurred while updating alert status",
      };
    }
  }

  /**
   * Update alert severity (for victim or assigned responder)
   */
  async updateAlertSeverity(alertId: string, severity: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/sos/alerts/${alertId}/severity`,
        {
          method: "PUT",
          headers: await this.getHeaders(true),
          body: JSON.stringify({
            severity,
          }),
        },
      );
      const data = await response.json();

      return data;
    } catch (error) {
      console.error("API: Update alert severity error:", error);
      return {
        success: false,
        error: "Network error occurred while updating alert severity",
      };
    }
  }

  async registerDeviceToken(data: {
    token: string;
    tokenType: string;
    platform: string;
    deviceId?: string;
    deviceName?: string;
  }) {
    try {
      const response = await fetch(`${API_BASE_URL}/device-tokens/register`, {
        method: "POST",
        headers: await this.getHeaders(true),
        body: JSON.stringify(data),
      });

      const responseData = await response.json();

      if (!response.ok) {
        return {
          success: false,
          error:
            responseData.error ||
            responseData.message ||
            "Failed to register device token",
        };
      }

      return { success: true, data: responseData };
    } catch (error) {
      console.error("API: Error registering device token:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  async deactivateDeviceToken(token: string) {
    try {
      const response = await fetch(
        `${API_BASE_URL}/device-tokens/deactivate`,
        {
          method: "DELETE",
          headers: await this.getHeaders(true),
          body: JSON.stringify({ token }),
        },
      );

      if (!response.ok) {
        const data = await response.json();
        return {
          success: false,
          error:
            data.error || data.message || "Failed to deactivate device token",
        };
      }

      return { success: true };
    } catch (error) {
      console.error("API: Error deactivating device token:", error);
      return {
        success: false,
        error: "Network error. Please check your connection and try again.",
      };
    }
  }

  // =====================
  // WebSocket URL Helper
  // =====================

  getWebSocketUrl(): string {
    // Convert API URL to WebSocket URL
    const baseUrl = API_BASE_URL.replace(/\/api$/, "");
    return baseUrl.replace(/^http/, "ws") + "/ws/emergency";
  }

  getApiBaseUrl(): string {
    return API_BASE_URL.replace(/\/api$/, "");
  }
}

export default new ApiService();
