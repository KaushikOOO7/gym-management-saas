import { QueryState } from "../../src/QueryState";
import { Image, View, Text, TouchableOpacity, StyleSheet, SafeAreaView } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { mobileFetch } from "../../src/lib/api";

export default function DigitalPassScreen() {
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: ["member-pass"],
    refetchInterval: 90000,
    gcTime: 0,
    queryFn: () => mobileFetch<{ data: any }>("/api/member-portal/pass")
  });
  if (!data || error) return <QueryState error={error} retry={refetch} />;

  const pass = data?.data;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.card}>
        <Text style={styles.title}>Digital Gym Pass</Text>
        <Text style={styles.sub}>{pass?.gymName || "GymFlow"} · {pass?.memberName || "Member"}</Text>

        <View style={styles.qrBox}>
          <Image accessibilityLabel="Membership QR code" resizeMode="contain"
            style={{ width: "100%", aspectRatio: 1, maxHeight: 310 }} source={{ uri: pass.qrImageDataUrl }} />
          <Text style={styles.expiry}>
            {pass?.expiresAt ? `Expires: ${new Date(pass.expiresAt).toLocaleTimeString()}` : ""}
          </Text>
        </View>

        <TouchableOpacity style={styles.button} onPress={() => refetch()} disabled={isFetching}>
          <Text style={styles.buttonText}>{isFetching ? "Refreshing..." : "Refresh Pass"}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F9F9F7", padding: 20, justifyContent: "center" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 24,
    borderWidth: 1.5,
    borderColor: "#101329"
  },
  title: { fontSize: 24, fontWeight: "800", color: "#101329" },
  sub: { fontSize: 14, fontWeight: "600", color: "#5B607A", marginBottom: 20 },
  qrBox: {
    backgroundColor: "#C8C1FF",
    borderRadius: 20,
    padding: 20,
    borderWidth: 1.5,
    borderColor: "#101329",
    marginBottom: 18
  },
  expiry: { fontSize: 12, fontWeight: "700", color: "#3838F5", marginTop: 10 },
  button: { backgroundColor: "#3838F5", borderRadius: 14, padding: 14, alignItems: "center" },
  buttonText: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 }
});
