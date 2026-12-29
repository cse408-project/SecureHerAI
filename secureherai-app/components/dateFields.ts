export interface DatePickerProps {
  value: string;
  onDateChange: (date: string) => void;
  label: string;
  required?: boolean;
  placeholder?: string;
  allowFutureDates?: boolean;
  minDate?: Date;
  maxDate?: Date;
}

export function localDate(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")].join("-");
}

// The report API stores UTC but serializes LocalDateTime without its offset.
export function incidentDate(value: string) {
  return new Date(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value) ? value + "Z" : value);
}
