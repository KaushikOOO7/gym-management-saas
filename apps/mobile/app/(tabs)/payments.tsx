import { QueryState } from "../../src/QueryState";
import { Image, Alert, Linking, TouchableOpacity, RefreshControl, View, Text, ScrollView, StyleSheet, SafeAreaView } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { mobileFetch } from "../../src/lib/api";

export default function MemberPaymentsScreen() {
  const { data, error, refetch, isRefetching } = useQuery({
    queryKey: ["member-payments"],
    queryFn: () => mobileFetch<{ data: any[] }>("/api/member-portal/payments")
  });
  if (!data || error) return <QueryState error={error} retry={refetch} />;

  const payments = data?.data || [];

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />} contentContainerStyle={styles.scroll}>
        <Text style={styles.title}>Payments & Receipts</Text>
        {payments.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>No payments recorded yet.</Text>
          </View>
        ) : (
          payments.map((p) => (
            <View key={p.id} style={styles.card}>
              <View style={styles.row}>
                <Text style={styles.plan}>{p.membership?.plan?.name || "Membership"}</Text>
                <Text style={styles.amount}>₹{Number(p.amount)}</Text>
              </View>
              <Text style={styles.meta}>
                {p.status} · {p.receipt?.receiptNumber ? `Receipt ${p.receipt.receiptNumber}` : "No receipt"}
              </Text>
              {p.status === "PENDING" && p.upi && <>
                {p.upi.upiUri?.startsWith("upi://pay?") ?
                  <TouchableOpacity style={{ padding: 14, backgroundColor: "#A1EAD2", borderRadius: 12, marginTop: 12 }}
                    onPress={() => Linking.openURL(p.upi.upiUri).catch(() => Alert.alert("Could not open a UPI app."))}>
                    <Text style={{ fontWeight: "800" }}>Pay ₹{p.amount} via UPI</Text>
                  </TouchableOpacity> : p.upi.configuredQrImageUrl ?
                    <Image source={{ uri: p.upi.configuredQrImageUrl }} style={{ width: 200, height: 200 }} /> : null}
                <Text style={styles.meta}>Share your transaction reference with your gym for verification.</Text>
              </>}
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F9F9F7" },
  scroll: { padding: 20, paddingBottom: 110 },
  title: { fontSize: 24, fontWeight: "800", color: "#101329", marginBottom: 16 },
  empty: { backgroundColor: "#FFFFFF", borderRadius: 20, padding: 20, borderWidth: 1.5, borderColor: "#101329" },
  emptyText: { fontWeight: "600", color: "#5B607A" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 16,
    borderWidth: 1.5,
    borderColor: "#101329",
    marginBottom: 12
  },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  plan: { fontSize: 16, fontWeight: "800", color: "#101329" },
  amount: { fontSize: 18, fontWeight: "800", color: "#3838F5" },
  meta: { fontSize: 12, fontWeight: "600", color: "#5B607A", marginTop: 4 }
});
