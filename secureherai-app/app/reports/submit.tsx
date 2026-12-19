import LinkedEvidence from "../../components/LinkedEvidence";
import { Text, View } from "../../display/Primitives";
import { useRef, useState } from "react";
import { Switch } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import DatePicker from "../../components/DatePicker";
import { localDate } from "../../components/dateFields";
import ReportAttachments, { useReportAttachments } from "../../components/ReportAttachments";
import LocationSelectionModal, { type SelectedLocation } from "../../components/LocationSelectionModal";
import { Action, Field, PageTitle, Panel, SafetyScreen, palette, styles, useDesktopWeb } from "../../components/SafetyUI";
import api from "../../services/api";
import { reportTypes, reportVisibilities, type SubmitReportRequest } from "../../types/report";

export default function SubmitReportScreen() {
  const desktop = useDesktopWeb();
  const params = useLocalSearchParams<{ alertId?: string; responder?: string; location?: string; address?: string; details?: string; triggeredAt?: string }>();
  const responding = !!params.alertId && params.responder === "1";
  const initialCoordinates = params.location?.split(",").map((value) => value.trim()) ?? [];
  const [lat, lng] = initialCoordinates;
  const fromAlert = Boolean(params.alertId && lat && lng && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180);
  const [location, setLocation] = useState<SelectedLocation | undefined>(() => fromAlert ? {
    latitude: Number(lat), longitude: Number(lng), address: params.address,
  } : undefined);
  const [address, setAddress] = useState(fromAlert ? params.address ?? "" : "");
  const [incidentType, setIncidentType] = useState<SubmitReportRequest["incidentType"]>(params.alertId ? "emergency" : "harassment");
  const [description, setDescription] = useState(params.details ?? "");
  const [date] = useState(() => {
    const recorded = params.triggeredAt ? new Date(params.triggeredAt) : new Date();
    return Number.isNaN(recorded.getTime()) ? new Date() : recorded;
  });
  const [day, setDay] = useState(() => localDate(date));
  const [time, setTime] = useState(() => date.toTimeString().slice(0, 5));
  const [visibility, setVisibility] = useState<SubmitReportRequest["visibility"]>("private");
  const [anonymous, setAnonymous] = useState(false);
  const [involved, setInvolved] = useState("");
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const attachments = useReportAttachments(`new-report:${params.alertId ?? "standalone"}`);

  async function goBack() {
    if (inFlight.current) return;
    await attachments.discard();
    if (params.alertId && router.canGoBack()) router.back();
    else router.dismissTo("/(tabs)/reports");
  }

  async function submit() {
    if (inFlight.current || attachments.capturing || attachments.picking) return;
    const instant = new Date(`${day}T${time}`);
    if (description.trim().length < 10) { setError("Enter at least 10 characters describing the incident."); return; }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || Number.isNaN(instant.getTime()) || localDate(instant) !== day) {
      setError("Enter a valid incident date and a time in 24-hour format.");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const evidence = await attachments.upload();
      const result = await api.submitReport({
        incidentType, description: description.trim(), incidentTime: instant.toISOString(), visibility, anonymous,
        alertId: params.alertId, address: address.trim() || undefined, evidence, involvedParties: involved.trim() || undefined,
        location: location ? { latitude: String(location.latitude), longitude: String(location.longitude) } : undefined,
      });
      if (!result.success) throw new Error(result.error ?? "Could not submit the report.");
      router.replace(result.reportId ? { pathname: "/reports/details", params: { id: result.reportId } } : "/(tabs)/reports");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not submit the report.");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return <SafetyScreen>
    <PageTitle title="File an incident report" description={params.alertId ? "This report shares evidence with the SOS." : "Describe the incident and choose who can see the report."}
      action={<Action title="Back" icon="arrow-back" disabled={busy || attachments.picking} onPress={() => { void goBack(); }} />} />
    <View style={{ flexDirection: desktop ? "row" : "column", gap: 16, alignItems: desktop ? "flex-start" : "stretch" }}>
      <View style={{ flex: desktop ? 1.6 : undefined, minWidth: 0, gap: 16 }}>
        <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Incident details</Text>
          <Text copy style={styles.label}>Incident type</Text>
          <View style={styles.row}>
            {reportTypes.map(([value, label]) => <Action key={value} title={label} selected={incidentType === value}
              disabled={busy} onPress={() => setIncidentType(value)} />)}
          </View>
          <Field label="Description" multiline style={{ minHeight: 116, textAlignVertical: "top" }}
            placeholder="Describe what happened in at least 10 characters." maxLength={2000} value={description}
            onChangeText={setDescription} editable={!busy} />
          <DatePicker label="Incident date" value={day} required onDateChange={(value) => { if (!busy) setDay(value); }} />
          <Field label="Incident time (24-hour)" placeholder="HH:MM" maxLength={5} value={time} onChangeText={setTime} editable={!busy} />
          <Field label="People involved (optional)" multiline value={involved} onChangeText={setInvolved} editable={!busy} />
        </Panel>
        <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Location (optional)</Text>
          {location ? <Text style={styles.body}>{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</Text> : null}
          <View style={styles.row}>
            <Action title={location ? "Change location" : "Choose location"} icon="place" disabled={busy || fromAlert} onPress={() => setPicking(true)} />
            {location && !fromAlert ? <Action title="Clear location" variant="quiet" disabled={busy}
              onPress={() => { setLocation(undefined); setAddress(""); }} /> : null}
          </View>
          {fromAlert ? <Text copy style={styles.body}>Location came from the SOS alert.</Text> : null}
          <Field label="Address or landmark (optional)" value={address} onChangeText={setAddress} editable={!busy && !fromAlert} />
        </Panel>
      </View>
      <View style={{ flex: desktop ? 1 : undefined, minWidth: 0, gap: 16 }}>
        {responding ? <Panel><Text copy style={styles.body}>Only the SOS owner can publish this report.</Text></Panel> : <Panel>
          <Text copy accessibilityRole="header" aria-level={2} style={styles.heading}>Visibility</Text>
          <View style={styles.row}>
            {reportVisibilities.map(([value, label]) => <Action key={value} title={label} selected={visibility === value}
              disabled={busy} onPress={() => setVisibility(value)} />)}
          </View>
          <Text style={styles.body}>{reportVisibilities.find(([value]) => value === visibility)?.[2]}</Text>
          <View style={styles.pageTitle}>
            <Text copy style={styles.label}>Report anonymously</Text>
            <Switch accessibilityLabel="Report anonymously" value={anonymous} onValueChange={setAnonymous} disabled={busy}
              trackColor={{ false: palette.line, true: palette.controlTrack }} thumbColor={anonymous ? palette.accent : palette.muted} />
          </View>
        </Panel>}
        {!!params.alertId && <LinkedEvidence key={params.alertId} id={params.alertId} />}
        <ReportAttachments attachments={attachments} disabled={busy} optional />
        {error ? <Text copy accessibilityLiveRegion="assertive" style={styles.error}>{error}</Text> : null}
        <Action loading={Boolean(busy)} title={busy ? "Submitting report..." : "Submit report"} icon="send" primary disabled={busy || attachments.capturing || attachments.picking}
          onPress={() => { void submit(); }} />
      </View>
    </View>
    <LocationSelectionModal visible={picking} initialLocation={location} onClose={() => setPicking(false)}
      onLocationSelect={(point) => { setLocation(point); setAddress(point.address ?? ""); }} />
  </SafetyScreen>;
}
