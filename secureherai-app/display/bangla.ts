import translations from "./bn.json";

const labels = new Map(Object.entries(translations));
export const digits = (value: string) => value.replace(/[0-9]/g, n => "০১২৩৪৫৬৭৮৯"[Number(n)]);

export function bangla(value: string): string {
  const key = value.trim();
  const localized = labels.get(key);
  if (localized) return value.replace(key, () => localized);
  if (/^Welcome, .+\.$/.test(key)) return "স্বাগতম, " + key.slice(9, -1) + "।";
  const phrase = /^Say your phrase “(.+)” after you start listening\.$/.exec(key);
  if (phrase) return "শোনা শুরু হলে “" + phrase[1] + "” বলুন।";
  const phone = /^Call (\+?[0-9]+)$/.exec(key);
  if (phone) return phone[1] + " কল করুন";
  const attachment = /^View attachment (\d+)$/.exec(key);
  if (attachment) return "ফাইল " + digits(attachment[1]) + " দেখুন";
  const forward = /^Forward to (\d+) responders?$/.exec(key);
  if (forward) return digits(forward[1]) + " জন সহায়তাকারীকে পাঠান";
  const notifications = /^Notifications, (\d+) unread$/.exec(key);
  if (notifications) return "বিজ্ঞপ্তি, " + digits(notifications[1]) + "টি পড়া হয়নি";
  return value;
}
