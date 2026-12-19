import React, { createContext, useContext, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { useAuth } from "../context/AuthContext";
import { demo } from "../services/demo";
import { VoiceSession, capturing, idle, type Watch } from "../services/voiceWatch";

const Control = createContext<{ session?: VoiceSession; watch: Watch }>({ watch: idle });
export const useHandsFree = () => useContext(Control);

export function HandsFreeProvider({ children }: React.PropsWithChildren) {
  const { user } = useAuth();
  const [value, setValue] = useState<React.ContextType<typeof Control>>({ watch: idle });
  const owner = user?.userId;
  useEffect(() => {
    if (!owner || demo) return;
    let mounted = true;
    let interval: ReturnType<typeof setTimeout>;
    let current = idle;
    const session = new VoiceSession(owner, watch => {
      if (!mounted) return;
      current = watch;
      setValue({ session, watch });
    });
    const poll = async (initial = false) => {
      await session.refresh(initial);
      if (mounted) interval = setTimeout(() => { void poll(); },
        Platform.OS === "android" && capturing(current.state) && current.state !== "armed" ? 300 : current.safety ? 2000 : 3500);
    };
    void poll(true);
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void session.refresh();
    });
    return () => {
      mounted = false;
      subscription.remove();
      clearTimeout(interval);
      session.dispose();
    };
  },[owner]);
  return <Control.Provider value={value.session?.owner === owner ? value : { watch: idle }}>{children}</Control.Provider>;
}
