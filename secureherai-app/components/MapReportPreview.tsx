import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import type { ReportDetails } from "../types/report";
import api from "../services/api";
import { getIncidentTypeIcon } from "../utils/incidentHelpers";
import { Action, IconTile, styles } from "./SafetyUI";

export function incidentLabel(value: string) {
  return value ? value[0].toUpperCase() + value.slice(1).replaceAll("_", " ") : "Incident";
}

export default function MapReportPreview({ reportId, type }: { reportId: string; type: string }) {
  const [report, setReport] = useState<ReportDetails>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void api.request<{ report?: ReportDetails }>(`/report/details?reportId=${encodeURIComponent(reportId)}`, { signal: request.signal })
      .then(({ report: result }) => {
        if (request.signal.aborted) return;
        if (result) setReport(result);
        else setFailed(true);
      }).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [reportId]);

  return <>
    <View style={styles.row}>
      <IconTile icon={getIncidentTypeIcon(type)} danger />
      <View style={{ flexShrink: 1 }}>
        <Text accessibilityRole="header" style={styles.heading}>{incidentLabel(type)} report</Text>
        {report ? <Text style={styles.body}>{new Date(report.incidentTime).toLocaleDateString()} · {incidentLabel(report.status)}</Text> : null}
      </View>
    </View>
    <Text style={styles.body} numberOfLines={3} accessibilityLiveRegion="polite">
      {report?.description || (failed ? "Summary is unavailable." : "Loading report summary...")}
    </Text>
    <Action title="View full report" icon="arrow-forward" onPress={() => router.push({ pathname: "/reports/details", params: { id: reportId } })} />
  </>;
}
