import { NotificationBell, MobileHeader } from "./NotificationCenter";
import type { ComponentPropsWithRef, CSSProperties, MouseEventHandler, PropsWithChildren } from "react";
import { Image } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import { Link, usePathname, type Href } from "expo-router";
import { useAuth } from "../context/AuthContext";
import { DisplayControls, useDisplay } from "../display/Preferences";
import { useDesktopWeb, type SafetyIcon } from "./SafetyUI";
import { roleName } from "./AccountRole";
import "./workspace.css";

const links: { label: string; href: Href; icon: SafetyIcon; active: (path: string) => boolean }[] = [
  { label: "Overview", href: "/(tabs)", icon: "dashboard", active: (path) => path === "/" },
  { label: "Alerts", href: "/(tabs)/sos", icon: "emergency", active: (path) => path === "/sos" || path.startsWith("/navigation") || path === "/sos-evidence" },
  { label: "Contacts", href: "/(tabs)/contacts", icon: "people-outline", active: (path) => path === "/contacts" },
  { label: "Safety map", href: "/(tabs)/map", icon: "map", active: (path) => path === "/map" || path.startsWith("/places") },
  { label: "Reports", href: "/(tabs)/reports", icon: "description", active: (path) => path.startsWith("/reports") || path === "/archive" },
];

function WorkspaceAnchor({ onPress, onClick, ...props }: ComponentPropsWithRef<"a"> & {
  onPress?: MouseEventHandler<HTMLAnchorElement>;
}) {
  return <a {...props} onClick={onClick ?? onPress} />;
}

export default function WorkspaceFrame({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const pathname = usePathname();
  const desktop = useDesktopWeb();
  const { t, colors: palette } = useDisplay();
  const theme = {
    "--workspace-background": palette.background, "--workspace-paper": palette.paper,
    "--workspace-ink": palette.ink, "--workspace-muted": palette.muted, "--workspace-line": palette.line,
    "--workspace-accent": palette.accent, "--workspace-pale": palette.pale,
  } as CSSProperties;

  const nav = [...links];
  if (user?.role === "ADMIN") nav.push({ label: "Admin", href: "/admin", icon: "admin-panel-settings", active: path => path === "/admin" });
  if (user?.role === "RESPONDER") nav[1] = { ...nav[1], label: "Response", icon: "badge", href: { pathname: "/(tabs)/sos", params: {view:"response"} } };
  const account = user?.fullName?.trim() || user?.email || "Account";
  const editing = ["/reports/submit", "/reports/evidence", "/places/edit"].includes(pathname);
  const brand = <>
    <Image source={require("../assets/images/secureherai_logo.png")} style={{ width: 34, height: 34 }} resizeMode="contain" />
    SecureHerAI
  </>;

  return <div className="workspace-frame" style={theme}>
    {desktop && user ? <header className="workspace-header">
      <div className="workspace-header-inner">
        {editing ? <span className="workspace-brand">{brand}</span> : <>
        <Link href="/(tabs)" asChild><WorkspaceAnchor className="workspace-brand">{brand}</WorkspaceAnchor></Link>
        <nav aria-label={t("Main navigation")} className="workspace-nav">
          {nav.map(({ label, href, icon, active }) => <Link key={t(label)} href={href} asChild>
            <WorkspaceAnchor aria-current={active(pathname) ? "page" : undefined}>
              <MaterialIcons aria-hidden name={icon} size={18} color="currentColor" />
              {t(label)}
            </WorkspaceAnchor>
          </Link>)}
        </nav>
        <DisplayControls />
        <NotificationBell />
        <Link href="/(tabs)/settings" asChild>
          <WorkspaceAnchor className="workspace-account" aria-label={t("Settings")} aria-current={pathname === "/settings" || pathname === "/responder-access" ? "page" : undefined}>
            <span aria-hidden="true" className="workspace-avatar">{account.charAt(0).toUpperCase()}</span>
            <span className="account-caption"><strong>{t("Settings")}</strong><small>{t(roleName(user.role))}</small></span>
          </WorkspaceAnchor>
        </Link>
        </>}
        {editing && <><DisplayControls /><NotificationBell /></>}
      </div>
    </header> : user ? <MobileHeader /> : null}
    <main className="workspace-main">{children}</main>
  </div>;
}
