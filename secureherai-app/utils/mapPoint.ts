// Ordinary place names go to address search. Invalid numeric pairs stay on the device.
export function parseMapPoint(input: string) {
  const text = input.trim().replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
  if (!text.includes(",") || !/^[+\-.,\d\s]+$/.test(text)) return undefined;
  const parts = text.split(",").map(value => value.trim());
  if (parts.length !== 2 || !parts.every(value => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value))) return null;
  const [latitude, longitude] = parts.map(Number);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}
