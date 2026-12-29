import { incidentDate } from "./dateFields";
import { Reveal } from "./Motion";
import { Text, View } from "../display/Primitives";
import { useEffect, useState } from "react";
import { router } from "expo-router";
import type { ReportDetails } from "../types/report";
import GeneratedFlag from "./GeneratedFlag";
import api from "../services/api";
import { getIncidentTypeIcon } from "../utils/incidentHelpers";
import { Action, IconTile, styles } from "./SafetyUI";

export function incidentLabel(value: string) {
  return value ? value[0].toUpperCase() + value.slice(1).replaceAll("_", " ") : "Incident";
}

type PreviewProps = {
  reportId: string; type: string; generated?: boolean; onZoom: () => void;
};

export default function MapReportPreview(props: PreviewProps) {
  return <ReportSummary key={props.reportId} {...props} />;
}

function ReportSummary({ reportId, type, generated, onZoom }: PreviewProps) {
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

  return <Reveal><View style={{ gap: 12 }}>
    <View style={styles.row}>
      {(generated || report?.generated) && <GeneratedFlag />}
      <IconTile icon={getIncidentTypeIcon(type)} danger />
      <View style={{ flexShrink: 1 }}>
        <Text accessibilityRole="header" style={styles.heading}>{incidentLabel(type)} report</Text>
        {report ? <Text style={styles.body}>{incidentDate(report.incidentTime).toLocaleDateString()} · {incidentLabel(report.status)}</Text> : null}
      </View>
    </View>
    <Text copy style={styles.body} numberOfLines={3} accessibilityLiveRegion="polite">
      {report?.description || (failed ? "Summary is unavailable." : "Loading report summary...")}
    </Text>
    <View style={styles.row}>
      <Action title="View full report" icon="arrow-forward" onPress={() => router.push({ pathname: "/reports/details", params: { id: reportId } })} />
      <Action title="Zoom in" variant="quiet" onPress={onZoom} />
    </View>
  </View></Reveal>;
}
