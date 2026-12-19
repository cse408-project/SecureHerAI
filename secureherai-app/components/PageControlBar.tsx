import { useDisplay } from "../display/Preferences";
import { MaterialIcons, Pressable, TextInput, View } from "../display/Primitives";
import { Action, Panel, palette, styles, useDesktopWeb } from "./SafetyUI";

interface PageControlBarProps {
  viewMode: "my" | "all";
  onViewModeChange: (mode: "my" | "all") => void;
  myLabel: string;
  allLabel: string;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  searchPlaceholder: string;
  onFilterPress: () => void;
  onAddPress?: () => void;
  hasActiveFilter?: boolean;
}

export function SearchField({ value, onChange, placeholder }: {
  value: string; onChange: (text: string) => void; placeholder: string;
}) {
  const { t } = useDisplay();
  return <View style={{ width: "100%", justifyContent: "center" }}>
    <TextInput accessibilityLabel={placeholder} placeholder={placeholder} value={value}
      placeholderTextColor={palette.muted} onChangeText={onChange} autoCapitalize="none"
      autoCorrect={false} returnKeyType="search" style={[styles.field, { paddingLeft: 40, paddingRight: 44, minHeight: 46 }]} />
    <View pointerEvents="none" style={{ position: "absolute", left: 12 }}>
      <MaterialIcons aria-hidden name="search" size={21} color={palette.muted} />
    </View>
    {!!value && <Pressable accessibilityRole="button" accessibilityLabel={t("Clear search")}
      onPress={() => onChange("")} style={{ position: "absolute", right: 0, width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <MaterialIcons aria-hidden name="close" size={21} color={palette.accent} />
    </Pressable>}
  </View>;
}

export default function PageControlBar({
  viewMode, onViewModeChange, myLabel, allLabel, searchQuery, onSearchChange,
  searchPlaceholder, onFilterPress, onAddPress, hasActiveFilter,
}: PageControlBarProps) {
  const desktop = useDesktopWeb();
  return <Panel style={{ padding: 12 }}>
    <View style={desktop ? [styles.row, { gap: 10 }] : { gap: 10 }}>
      <View style={styles.row}>
        <Action title={myLabel} selected={viewMode === "my"} onPress={() => onViewModeChange("my")} />
        <Action title={allLabel} selected={viewMode === "all"} onPress={() => onViewModeChange("all")} />
      </View>
      <View style={desktop ? { flexGrow: 1, flexBasis: 235, minWidth: 200 } : { width: "100%" }}>
        <SearchField value={searchQuery} placeholder={searchPlaceholder} onChange={onSearchChange} />
      </View>
      <View style={styles.row}>
        <Action title="Filters" icon="filter-list" selected={hasActiveFilter} onPress={onFilterPress} />
        {onAddPress ? <Action title="New report" icon="add" primary onPress={onAddPress} /> : null}
      </View>
    </View>
  </Panel>;
}
