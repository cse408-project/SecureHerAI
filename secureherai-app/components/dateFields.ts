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
