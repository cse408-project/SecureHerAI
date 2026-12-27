import { bangla } from "../../display/bangla";
import messages from "../../display/bn.json";

test("localizes responder route estimates and admin totals", () => {
  expect(bangla("Driving · 2.3 km · about 6 min")).toContain("২.৩ কিমি · প্রায় ৬ মিনিট");
  expect(bangla("25 responders with access")).toBe("২৫ অনুমোদিত সহায়তাকারী");
  expect(bangla("12 published summaries")).toBe("১২ প্রকাশিত সারসংক্ষেপ");
});

test("English emergency actions stay distinct in Bangla", () => {
  expect(bangla("Call 999")).toBe("999 কল করুন");
  expect(bangla("Send SOS")).toBe("SOS পাঠান");
  expect(bangla("Cancel SOS")).toBe("SOS বাতিল করুন");
  expect(bangla("I'm safe")).toBe("আমি নিরাপদে আছি");
  expect(bangla("Practice phrase")).not.toEqual(bangla("Start listening"));
});

test("the original name and spoken phrase are preserved", () => {
  expect(bangla("Welcome, Home.")).toBe("স্বাগতম, Home।");
  expect(bangla("Say your phrase “Send SOS” after you start listening.")).toContain("“Send SOS”");
  expect(bangla("নাম — 123")).toBe("নাম — 123");
  expect(bangla("Notifications, 23 unread")).toContain("২৩");
});

test("all translated strings are readable and keep whitespace", () => {
  expect(bangla(" Back ")).toBe(" ফিরুন ");
  for (const [source, target] of Object.entries(messages)) {
    expect(bangla(source)).toEqual(target);
    expect(target).toMatch(/[অ-৿]/);
  }
});
