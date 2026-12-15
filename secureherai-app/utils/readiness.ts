export type Setup = {
  homeId: string | null;
  homeName: string | null;
  hasContact: boolean;
  reviewed: boolean;
  emailVerified: boolean;
  hasPhone: boolean;
  step: number;
  voiceConfigured: boolean;
  pushEnabled: boolean;
  textsEnabled: boolean;
  hasTextRecipient: boolean;
};

export function readiness(setup: Setup, pushRegistered: boolean, phoneReady: boolean, simulation: boolean) {
  const personal = [
    { label: "Email verified", done: setup.emailVerified },
    { label: "Phone number added", done: setup.hasPhone },
    { label: "Home saved", done: !!setup.homeId },
  ];
  const emergency = [
    { label: "Trusted contact added", done: setup.hasContact },
    { label: "Profile reviewed", done: setup.reviewed },
  ];
  const features = [
    ...simulation ? [] : [
      { label: "Notifications on this device", done: setup.pushEnabled && pushRegistered },
      { label: "SOS texts configured", done: setup.textsEnabled && setup.hasTextRecipient && phoneReady },
    ],
    { label: "Voice phrase saved", done: setup.voiceConfigured },
  ];
  const steps = [personal, emergency, features];
  const checks = steps.flat();
  const count = checks.filter(item => item.done).length;
  const percent = Math.round(100 * count / checks.length);
  const next = steps.findIndex(items => items.some(item => !item.done)) + 1;
  return { steps, count, total: checks.length, percent, next };
}
