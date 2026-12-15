export interface User {
  userId: string;
  fullName: string;
  email: string;
  emailVerified?: boolean;
  googleLinked?: boolean | null;
  occupation?: string;
  suggestedService?: "POLICE" | "MEDICAL" | "FIRE" | "SECURITY";
  workAddress?: string;
  workLatitude?: number;
  workLongitude?: number;
  phoneNumber?: string;
  profilePicture?: string;
  dateOfBirth?: string;
  role: "USER" | "RESPONDER" | "ADMIN";
  // Current location fields (now directly on User entity)
  currentLatitude?: number;
  currentLongitude?: number;
  lastLocationUpdate?: string;
  notificationPreferences?: {
    emailAlerts: boolean;
    smsAlerts: boolean;
    pushNotifications: boolean;
  };
  responderInfo?: {
    responderType: "POLICE" | "MEDICAL" | "FIRE" | "SECURITY" | "OTHER";
    badgeNumber: string;
    branchName?: string;
    address?: string;
    workLatitude?: number;
    workLongitude?: number;
    status: "AVAILABLE" | "BUSY" | "OFF_DUTY";
    lastStatusUpdate: string;
    active: boolean;
  };
}

export interface AuthResponse {
  success: boolean;
  token?: string;
  userId?: string;
  fullName?: string;
  role?: string;
  message?: string;
  error?: string;
  needsProfileCompletion?: boolean;
  signedIn?: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface VerifyLoginCodeRequest {
  email: string;
  loginCode: string;
}

export interface RegisterRequest {
  fullName: string;
  email: string;
  password: string;
  phoneNumber: string;
  dateOfBirth: string;
  role: "USER" | "RESPONDER";
  responderType?: "POLICE" | "MEDICAL" | "FIRE";
  badgeNumber?: string;
  branchName?: string;
  address?: string;
  // currentLatitude and currentLongitude removed - location will be handled separately
}

export interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  firebaseEnabled: boolean;
  emailCodeEnabled: boolean;
  login: (email: string, password: string, useEmailCode?: boolean) => Promise<AuthResponse>;
  verifyLoginCode: (email: string, code: string) => Promise<AuthResponse>;
  register: (data: RegisterRequest) => Promise<AuthResponse>;
  initiateGoogleLogin: (link?: boolean) => Promise<boolean>;
  forgotPassword: (email: string, useEmailCode?: boolean) => Promise<AuthResponse>;
  resetPassword: (token: string, newPassword: string) => Promise<AuthResponse>;
  logout: () => Promise<void>;
  setToken: (token: string) => Promise<void>;
  checkAuthState: () => Promise<void>;
}

export interface UpdateProfileRequest {
  fullName?: string;
  phoneNumber?: string;
  profilePicture?: string;
  dateOfBirth?: string;
  emailAlerts?: boolean;
  smsAlerts?: boolean;
  pushNotifications?: boolean;
  status?: "AVAILABLE" | "BUSY" | "OFF_DUTY";
  responderType?: "POLICE" | "MEDICAL" | "FIRE";
  badgeNumber?: string;
  branchName?: string;
  address?: string;
  // Current location fields (now directly on User entity)
  currentLatitude?: number;
  currentLongitude?: number;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}
