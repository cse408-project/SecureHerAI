import { incidentDate, localDate } from "../../components/dateFields";
import { Text, View } from "../../display/Primitives";
import { useCallback, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { Action, Dialog, EmptyState, IconTile, PageTitle, Panel, SafetyScreen, styles, useDesktopWeb } from "../../components/SafetyUI";
import GeneratedFlag from "../../components/GeneratedFlag";
import DatePicker from "../../components/DatePicker";
import PageControlBar from "../../components/PageControlBar";
import ReportClaimsInbox from "../../components/ReportClaimsInbox";
import api from "../../services/api";
import { reportTypes, reportVisibilities, type ReportSummary, type UserReportsResponse } from "../../types/report";

const blank = { incidentType: "", visibility: "", status: "", start: "", end: "" };
const statuses = [["submitted", "Submitted"], ["under_review", "Under review"], ["resolved", "Resolved"]] as const;
const titleFor = (values: readonly (readonly [string, string, ...string[]])[], value: string) =>
  values.find(([key]) => key === value.toLowerCase())?.[1] ?? value.replaceAll("_", " ");

export default function IncidentReports() {
  const desktop = useDesktopWeb();
  const [scope, setScope] = useState<"my" | "all">("all");
  const [limit, setLimit] = useState(24);
  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(blank);
  const [draft, setDraft] = useState<typeof blank>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useFocusEffect(useCallback(() => {
    let current = true;
    setLoading(true);
    setError("");
    const requests = [api.request<UserReportsResponse>("/report/user-reports")];
    if (scope === "all") requests.push(api.request<UserReportsResponse>("/report/all-reports"));
    void Promise.all(requests).then((results) => {
      if (!current) return;
      const failure = results.find((result) => !result.success);
      if (failure) throw new Error(failure.error ?? "Could not load reports.");
      const unique = new Map(results.slice().reverse().flatMap((result) => result.reports ?? []).map((report) => [report.reportId, report]));
      setReports([...unique.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    }).catch((cause: Error) => { if (current) setError(cause.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [scope]));

  const active = Object.values(filters).some(Boolean);
  const query = search.trim().toLowerCase();
  const visible = reports.filter((report) => {
    const date = localDate(incidentDate(report.incidentTime));
    return (!filters.incidentType || filters.incidentType === report.incidentType.toLowerCase())
      && (!filters.visibility || filters.visibility === report.visibility.toLowerCase())
      && (!filters.status || filters.status === report.status.toLowerCase())
      && (!filters.start || date >= filters.start) && (!filters.end || date <= filters.end)
      && (!query || [report.description, titleFor(reportTypes, report.incidentType), report.location?.address].some((text) => text?.toLowerCase().includes(query)));
  });

  return <SafetyScreen>
    <PageTitle title="Incident reports" description="Review reports and their supporting evidence."
      action={<Action title="District history" icon="history" onPress={() => router.push("/archive")} />} />
    <PageControlBar viewMode={scope} onViewModeChange={setScope} myLabel="My reports" allLabel="All reports"
      searchQuery={search} onSearchChange={setSearch} searchPlaceholder="Search reports"
      onFilterPress={() => setDraft(filters)} hasActiveFilter={active}
      onAddPress={() => router.push("/reports/submit")} />
    {scope === "my" && <ReportClaimsInbox />}
    {error ? <Text copy style={styles.error} accessibilityLiveRegion="assertive">{error}</Text> : null}
    {loading ? <Text copy style={styles.body} accessibilityLiveRegion="polite">Loading reports...</Text>
      : !error && !visible.length ? <EmptyState icon={active || query ? "search-off" : "assignment"}
          title={active || query ? "No matching reports" : "No reports yet"}
          message={active || query ? "Try another search or clear your filters." : scope === "my"
            ? "Reports you file or co-author will appear here." : "Reports shared with you will appear here."}>
        {active || query ? <View style={styles.row}><Action title="Clear filters and search" onPress={() => { setFilters(blank); setSearch(""); }} /></View> : null}
      </EmptyState> : !error ? <>
        <Text copy accessibilityLiveRegion="polite" style={styles.label}>{visible.length} {visible.length === 1 ? "report" : "reports"}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
          {visible.slice(0,limit).map((report) => <Panel key={report.reportId} style={{ flexBasis: desktop ? "47%" : "100%", flexGrow: 1 }}>
            <View style={styles.pageTitle}>
              <View style={[styles.row, { flexShrink: 1 }]}>
                <IconTile icon="description" />
                <View style={{ flexShrink: 1 }}>
                  <Text copy style={styles.heading}>{titleFor(reportTypes, report.incidentType)}</Text>
                  <Text style={styles.body}>{incidentDate(report.incidentTime).toLocaleString()}</Text>
                </View>
              </View>
              <View style={styles.row}>
                {report.generated && <GeneratedFlag />}
                <Text copy style={styles.label}>{titleFor(statuses, report.status)}</Text>
              </View>
            </View>
            {report.location?.address ? <Text style={styles.label}>{report.location.address}</Text> : null}
            <Text style={styles.body} numberOfLines={2}>{report.description}</Text>
            <Text copy style={styles.body}>{titleFor(reportVisibilities, report.visibility)}{report.anonymous ? " · Anonymous" : ""}</Text>
            <View style={styles.row}>
              <Action title="View report" icon="arrow-forward" onPress={() => router.push({ pathname: "/reports/details", params: { id: report.reportId } })} />
              {scope === "my" ? <Action title="Add evidence" icon="attach-file"
                onPress={() => router.push({ pathname: "/reports/evidence", params: { reportId: report.reportId } })} /> : null}
            </View>
          </Panel>)}
        </View>
        {limit < visible.length && <Action title="Show more reports" onPress={() => setLimit(limit+24)} />}
      </> : null}

    {draft ? <Dialog visible title="Filter reports" onClose={() => setDraft(undefined)}>
      <Text copy style={styles.label}>Incident type</Text>
      <View style={styles.row}>{reportTypes.map(([value, label]) => <Action key={value} title={label}
        selected={draft.incidentType === value} onPress={() => setDraft({ ...draft, incidentType: draft.incidentType === value ? "" : value })} />)}</View>
      <Text copy style={styles.label}>Visibility</Text>
      <View style={styles.row}>{reportVisibilities.map(([value, label]) => <Action key={value} title={label}
        selected={draft.visibility === value} onPress={() => setDraft({ ...draft, visibility: draft.visibility === value ? "" : value })} />)}</View>
      <Text copy style={styles.label}>Status</Text>
      <View style={styles.row}>{statuses.map(([value, label]) => <Action key={value} title={label}
        selected={draft.status === value} onPress={() => setDraft({ ...draft, status: draft.status === value ? "" : value })} />)}</View>
      <DatePicker label="From date" value={draft.start} onDateChange={(start) => setDraft({ ...draft, start })} />
      <DatePicker label="Through date" value={draft.end} onDateChange={(end) => setDraft({ ...draft, end })} />
      {draft.start && draft.end && draft.start > draft.end ? <Text copy style={styles.error}>The end date must follow the start date.</Text> : null}
      <View style={styles.row}>
        <Action title="Apply filters" primary disabled={Boolean(draft.start && draft.end && draft.start > draft.end)}
          onPress={() => { setFilters(draft); setDraft(undefined); }} />
        <Action title="Clear filters" onPress={() => { setFilters(blank); setDraft(undefined); }} />
        <Action title="Cancel" onPress={() => setDraft(undefined)} />
      </View>
    </Dialog> : null}
  </SafetyScreen>;
}
