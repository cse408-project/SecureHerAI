import translations from "./bn.json";

const labels = new Map(Object.entries(translations));
export const digits = (value: string) => value.replace(/[0-9]/g, n => "০১২৩৪৫৬৭৮৯"[Number(n)]);

export function bangla(value: string): string {
  const key = value.trim();
  const localized = labels.get(key);
  if (localized) return value.replace(key, () => localized);
  if (key.startsWith("Live location updated ")) return "লাইভ লোকেশন আপডেট হয়েছে " + digits(key.slice(22));
  if (key.startsWith("Last update ")) return "সর্বশেষ আপডেট " + digits(key.slice(12));
  const diagnostic = /^(.+) (\((?:Google|Firebase) [\w/-]+\))$/.exec(key);
  if (diagnostic && labels.has(diagnostic[1])) return labels.get(diagnostic[1]) + " " + diagnostic[2];
  if (/^Welcome, .+\.$/.test(key)) return "স্বাগতম, " + key.slice(9, -1) + "।";
  const phrase = /^Say your phrase “(.+)” after you start listening\.$/.exec(key);
  if (phrase) return "শোনা শুরু হলে “" + phrase[1] + "” বলুন।";
  const phone = /^Call (\+?[0-9]+)$/.exec(key);
  if (phone) return phone[1] + " কল করুন";
  const attachment = /^View attachment (\d+)$/.exec(key);
  if (attachment) return "ফাইল " + digits(attachment[1]) + " দেখুন";
  const route = /^(Walking|Cycling|Driving) · ([\d.]+) km · about (\d+) min$/.exec(key);
  if (route) return bangla(route[1]) + " · " + digits(route[2]) + " কিমি · প্রায় " + digits(route[3]) + " মিনিট";
  const total = /^(\d+) (responders with access|published summaries)$/.exec(key);
  if (total) return digits(total[1]) + " " + bangla(total[2]);
  const forward = /^Forward to (\d+) responders?$/.exec(key);
  if (forward) return digits(forward[1]) + " জন সহায়তাকারীকে পাঠান";
  const notifications = /^Notifications, (\d+) unread$/.exec(key);
  if (notifications) return "বিজ্ঞপ্তি, " + digits(notifications[1]) + "টি পড়া হয়নি";
  return value;
}
