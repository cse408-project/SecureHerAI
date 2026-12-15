import { TextInput, View } from "../display/Primitives";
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

export default function PageControlBar({
  viewMode, onViewModeChange, myLabel, allLabel, searchQuery, onSearchChange,
  searchPlaceholder, onFilterPress, onAddPress, hasActiveFilter,
}: PageControlBarProps) {
  const desktop = useDesktopWeb();
  return <Panel style={{ padding: 12 }}>
    <View style={[styles.row, { gap: 10 }]}>
      <Action title={myLabel} selected={viewMode === "my"} onPress={() => onViewModeChange("my")} />
      <Action title={allLabel} selected={viewMode === "all"} onPress={() => onViewModeChange("all")} />
      <TextInput accessibilityLabel={searchPlaceholder} placeholder={searchPlaceholder} value={searchQuery}
        placeholderTextColor={palette.muted} onChangeText={onSearchChange} autoCapitalize="none"
        style={[styles.field, { flexGrow: 1, flexBasis: desktop ? 215 : "100%", minWidth: 0, flexShrink: 1 }]} />
      {searchQuery ? <Action title="Clear search" variant="quiet" onPress={() => onSearchChange("")} /> : null}
      <Action title="Filters" icon="filter-list" selected={hasActiveFilter} onPress={onFilterPress} />
      {onAddPress ? <Action title="New report" icon="add" primary onPress={onAddPress} /> : null}
    </View>
  </Panel>;
}
