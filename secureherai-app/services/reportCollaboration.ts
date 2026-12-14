import api from "./api";

export type ClaimStatus = "PENDING" | "APPROVED" | "DECLINED" | "WITHDRAWN" | "REMOVED" | "LEFT";
export type ClaimAction = "APPROVE" | "DECLINE" | "WITHDRAW" | "REMOVE" | "LEAVE" | "MUTE" | "UNMUTE" | "FLAG"
  | "OFFER_TRANSFER" | "CANCEL_TRANSFER" | "ACCEPT_TRANSFER";
export type ReportClaim = {
  id: string; reportId: string; incidentType: string | null; note: string; status: ClaimStatus;
  muted: boolean; flagged: boolean; transferOffered: boolean; updatedAt: string;
};
export type Collaboration = {
  primary: boolean; canClaim: boolean; canTransfer: boolean; attributed: boolean;
  myClaim: ReportClaim | null; claims: ReportClaim[]; attribution: string[];
};

const path = "/report/collaboration";

export const claimLabels: Record<ClaimStatus, string> = {
  PENDING: "Pending review", APPROVED: "Co-author", DECLINED: "Declined", WITHDRAWN: "Withdrawn",
  REMOVED: "Access removed", LEFT: "Co-authorship ended",
};

export function getReportClaims() {
  return api.request<{ received: ReportClaim[]; sent: ReportClaim[] }>(path);
}

export function getCollaboration(reportId: string) {
  return api.request<Collaboration>(`${path}/${reportId}`);
}

export function claimReport(reportId: string, note: string, attributed: boolean) {
  return api.request<Collaboration>(`${path}/${reportId}`, { method: "POST", body: JSON.stringify({ note, attributed }) });
}

export function changeClaim(claim: ReportClaim, action: ClaimAction) {
  return api.request<void>(`${path}/${claim.reportId}/${claim.id}`, { method: "PATCH", body: JSON.stringify({ action }) });
}

export function setReportAttribution(reportId: string, attributed: boolean) {
  return api.request<void>(`${path}/${reportId}/attribution`, { method: "PUT", body: JSON.stringify({ attributed }) });
}
