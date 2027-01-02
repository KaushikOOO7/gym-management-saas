import { ActivityIndicator, Text, View, Pressable } from "react-native";

export function QueryState({ error, retry }: { error: Error | null; retry: () => void }) {
  return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 20 }}>
    {error ? <>
      <Text accessibilityRole="alert">{error.message}</Text>
      <Pressable accessibilityRole="button" onPress={retry} style={{ marginTop: 16, padding: 14, borderRadius: 14, backgroundColor: "#C8C1FF" }}>
        <Text style={{ fontWeight: "700" }}>Try again</Text>
      </Pressable>
    </> : <ActivityIndicator color="#3838F5" />}
  </View>;
}
