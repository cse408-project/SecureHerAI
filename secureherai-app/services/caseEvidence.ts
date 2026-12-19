import api from "./api";

export type CaseTarget = { alertId: string } | { reportId: string; description?: string };

export async function linkEvidence(target: CaseTarget, reference: string) {
  if ("alertId" in target) {
    await api.request(`/sos/alerts/${target.alertId}/evidence`, {
      method: "POST", body: JSON.stringify({ reference }),
    });
  } else {
    const result = await api.uploadEvidence({ ...target, evidence: [reference] });
    if (!result.success) throw new Error(result.error || "Could not attach evidence.");
  }
}
