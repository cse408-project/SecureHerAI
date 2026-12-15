import { Text, View } from "../display/Primitives";
import { router } from "expo-router";
import { Action, IconTile, PageTitle, Panel, SafetyScreen, styles } from "../components/SafetyUI";

export default function PageNotFound() {
  return <SafetyScreen>
    <PageTitle title="Page not found" />
    <Panel>
      <IconTile icon="search-off" />
      <Text copy style={styles.body}>This page may have moved or the link may be incomplete.</Text>
      <View style={styles.row}><Action title="Go to SecureHerAI" icon="home" primary onPress={() => router.replace("/")} /></View>
    </Panel>
  </SafetyScreen>;
}
