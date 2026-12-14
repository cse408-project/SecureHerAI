import { SafeAreaProvider } from "react-native-safe-area-context";
import { useAuth } from "../context/AuthContext";
import { MobileHeader } from "./NotificationCenter";
import type { PropsWithChildren } from "react";

export default function WorkspaceFrame({ children }: PropsWithChildren) {
  const { user } = useAuth();
  return <>{user && <MobileHeader />}<SafeAreaProvider>{children}</SafeAreaProvider></>;
}
