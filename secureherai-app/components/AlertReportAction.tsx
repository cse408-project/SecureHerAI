import { router } from "expo-router";
import { Action } from "./SafetyUI";

type Link = { id: string; reportId?: string; triggeredAt?: string };

export default function AlertReportAction({ alert, responder, primary }: {
  alert: Link; responder?: boolean; primary?: boolean;
}) {
  const { id, reportId, triggeredAt } = alert;
  return <Action title={reportId ? "Edit report" : "Create report"} icon={reportId ? "edit" : "description"}
    primary={primary} onPress={() => {
      if (reportId) router.push({ pathname: "/reports/details", params: { id: reportId, edit: "1" } });
      else router.push({ pathname: "/reports/submit", params: {
        alertId: id, triggeredAt, ...(responder ? { responder: "1" } : {}),
      } });
    }} />;
}
