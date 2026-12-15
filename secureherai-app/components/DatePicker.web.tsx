import { View } from "../display/Primitives";
import { localDate, type DatePickerProps } from "./dateFields";
import { palette } from "./SafetyUI";

export default function DatePicker({ value, onDateChange, label, required, allowFutureDates, minDate, maxDate }: DatePickerProps) {
  const upper = maxDate ?? (allowFutureDates ? undefined : new Date());
  return <View style={{ gap: 6 }}>
    <label style={{ color: palette.ink, fontSize: 14, fontWeight: 700 }}>
      {label}{required ? " *" : ""}
      <input type="date" value={value} onChange={(event) => onDateChange(event.currentTarget.value)}
        min={minDate ? localDate(minDate) : undefined} max={upper ? localDate(upper) : undefined}
        style={{ display: "block", marginTop: 6, minHeight: 46, padding: "10px 12px", width: "100%",
          color: palette.ink, backgroundColor: palette.paper, border: `1px solid ${palette.line}`,
          borderRadius: 8, font: "400 16px system-ui", boxSizing: "border-box" }} />
    </label>
  </View>;
}
