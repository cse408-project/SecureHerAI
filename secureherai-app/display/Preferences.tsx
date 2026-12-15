import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import { Platform, Pressable, StatusBar, Text, View } from "react-native";
import { MaterialIcons } from "@expo/vector-icons";
import day from "../constants/palette.json";
import { bangla } from "./bangla";

const nightColors: typeof day = {
  background: "#252338", paper: "#322f49", pale: "#494064", line: "#59546f",
  ink: "#faf7ff", muted: "#d2cbe3", accent: "#d2b8ff", controlTrack: "#8272ad",
  dark: day.dark, verified: "#80e5b5", danger: "#ff9cad", dangerPale: "#452f44",
  dangerLine: "#84536a", dangerTile: "#63374e",
};
const storage = "secureher.display.v1";
const initial = { bn: false, night: false };
const defaults = { ...initial, colors: day, t: (label: string) => label,
  toggle: (() => {}) as (key: keyof typeof initial) => void };
const Preferences = createContext(defaults);
export const useDisplay = () => useContext(Preferences);

export function DisplayProvider({ children }: PropsWithChildren) {
  const [prefs, setPrefs] = useState(initial);
  const changed = useRef(false);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storage).then(value => {
      if (value && active && !changed.current) {
        const data = JSON.parse(value);
        setPrefs({ bn: data.bn === true, night: data.night === true });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (changed.current) void AsyncStorage.setItem(storage, JSON.stringify(prefs)).catch(() => {});
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.documentElement.lang = prefs.bn ? "bn-BD" : "en";
      document.documentElement.style.colorScheme = prefs.night ? "dark" : "light";
      document.body.style.backgroundColor = (prefs.night ? nightColors : day).background;
    }
  }, [prefs]);
  const value = useMemo(() => ({
    ...prefs, colors: prefs.night ? nightColors : day,
    t: prefs.bn ? bangla : defaults.t,
    toggle(key: keyof typeof initial) {
      changed.current = true;
      setPrefs(prev => ({ ...prev, [key]: !prev[key] }));
    },
  }), [prefs]);
  return <Preferences.Provider value={value}>
    <StatusBar barStyle={prefs.night ? "light-content" : "dark-content"} />
    {children}
  </Preferences.Provider>;
}

export function DisplayControls() {
  const { bn, night, toggle, colors } = useDisplay();
  const button = { minWidth: 42, height: 44, alignItems: "center", justifyContent: "center" } as const;
  return <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: colors.pale, borderRadius: 14 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={bn ? "Switch to English" : "বাংলায় দেখুন"}
      onPress={() => toggle("bn")} style={button}>
      <Text style={{ color: colors.accent, fontSize: 15, fontWeight: "700" }}>{bn ? "EN" : "বাংলা"}</Text>
    </Pressable>
    <View style={{ width: 1, height: 19, backgroundColor: colors.controlTrack }} />
    <Pressable accessibilityRole="button" accessibilityLabel={night ? (bn ? "দিনের থিম" : "Light mode") : (bn ? "রাতের থিম" : "Night mode")}
      onPress={() => toggle("night")} style={button}>
      <MaterialIcons name={night ? "light-mode" : "dark-mode"} color={colors.accent} size={20} />
    </Pressable>
  </View>;
}
