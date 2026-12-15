import { Text, View } from "../display/Primitives";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Action, styles } from "./SafetyUI";
import { localDate, type DatePickerProps } from "./dateFields";

export default function DatePicker({ value, onDateChange, placeholder = "Select date", label, required,
  allowFutureDates, minDate, maxDate }: DatePickerProps) {
  function pick() {
    DateTimePickerAndroid.open({
      value: value ? new Date(value + "T12:00:00") : new Date(),
      mode: "date",
      minimumDate: minDate,
      maximumDate: maxDate ?? (allowFutureDates ? undefined : new Date()),
      onChange: (event, date) => {
        if (event.type === "set" && date) onDateChange(localDate(date));
      },
    });
  }
  return <View style={{ gap: 6 }}>
    <Text copy style={styles.label}>{label}{required ? " *" : ""}</Text>
    <Action title={value || placeholder} icon="event" onPress={pick} />
  </View>;
}
