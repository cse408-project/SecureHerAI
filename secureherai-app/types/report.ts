export const reportTypes = [
  ["harassment", "Harassment"], ["theft", "Theft"], ["assault", "Assault"],
  ["accident", "Accident"], ["emergency", "Emergency"], ["other", "Other"],
] as const;

export const reportVisibilities = [
  ["private", "Private", "Visible to you, administrators and responders who accepted the linked SOS."],
  ["officials_only", "Approved responders", "Visible to you, administrators and approved responders."],
  ["public", "Public", "Visible to signed-in users. Public map locations are approximate."],
] as const;

export interface Location {
  latitude: string;
  longitude: string;
}

export interface SubmitReportRequest {
  incidentType: "harassment" | "theft" | "assault" | "accident" | "emergency" | "other";
  description: string;
  location?: Location;
  address?: string;
  incidentTime: string; // ISO string
  visibility: "public" | "officials_only" | "private";
  anonymous: boolean;
  alertId?: string;
  evidence?: string[]; // URLs to evidence files
  involvedParties?: string; // JSON string
}

export interface LocationInfo {
  latitude: number;
  longitude: number;
  address?: string;
}

export interface ReportSummary {
  generated?: boolean;
  reportId: string;
  incidentType: string;
  description: string;
  location: LocationInfo;
  incidentTime: string;
  status: string;
  visibility: string;
  anonymous: boolean;
  createdAt: string;
}

export interface ReportDetails {
  generated?: boolean;
  reportId: string;
  userId: string | null;
  alertId?: string;
  incidentType: string;
  description: string;
  location: LocationInfo;
  address?: string;
  incidentTime: string;
  status: string;
  visibility: string;
  anonymous: boolean;
  actionTaken?: string;
  involvedParties?: string;
  evidence: string[];
  publicEvidence?: string[];
  publishableEvidence?: string[];
  voiceEvidence?: string[];
  sosEvidence?: string[];
  createdAt: string;
  updatedAt: string;
  canEdit?: boolean; // Whether the current user can edit this report
  canManageReport?: boolean;
  canAddEvidence?: boolean;
  attachmentSlots?: number;
  narrativeOnly?: boolean;
  removableEvidence?: string[];
}

export interface GenericReportResponse {
  success: boolean;
  message?: string;
  error?: string;
  reportId?: string;
}

export interface UserReportsResponse {
  success: boolean;
  reports?: ReportSummary[];
  error?: string;
}

export interface ReportDetailsResponse {
  success: boolean;
  report?: ReportDetails;
  error?: string;
}

export interface UploadEvidenceRequest {
  reportId: string;
  evidence: string[]; // URLs to uploaded evidence files
  description?: string;
}

export interface DeleteEvidenceRequest {
  reportId: string;
  evidenceUrl: string;
}

export interface UpdateReportRequest {
  reportId: string;
  expectedUpdatedAt?: string;
  incidentType?: "harassment" | "theft" | "assault" | "accident" | "emergency" | "other";
  description?: string;
  location?: Location;
  address?: string;
  incidentTime?: string;
  visibility?: "public" | "officials_only" | "private";
  anonymous?: boolean;
  actionTaken?: string;
  involvedParties?: string;
  status?: "submitted" | "under_review" | "resolved";
}
