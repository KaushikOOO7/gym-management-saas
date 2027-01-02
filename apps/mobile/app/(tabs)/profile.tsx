import { QueryState } from "../../src/QueryState";
import { Alert, View, Text, TouchableOpacity, StyleSheet, SafeAreaView } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { mobileFetch, setMemberToken } from "../../src/lib/api";

export default function MemberProfileScreen() {
  const { data, error, refetch } = useQuery({
    queryKey: ["member-home"],
    queryFn: () => mobileFetch<{ data: any }>("/api/member-portal/me")
  });
  if (!data || error) return <QueryState error={error} retry={refetch} />;

  const member = data?.data?.member;

  const onLogout = async () => {
    try { await setMemberToken(null); }
    catch { Alert.alert("Could not sign out. Please retry."); }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.card}>
        <Text style={styles.title}>{member?.name || "Member Profile"}</Text>
        <Text style={styles.meta}>{member?.email || "No email"}</Text>
        <Text style={styles.meta}>{member?.phone || "No phone"}</Text>

        <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
          <Text style={styles.logoutText}>Sign Out</Text>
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
  title: { fontSize: 24, fontWeight: "800", color: "#101329", marginBottom: 8 },
  meta: { fontSize: 14, fontWeight: "600", color: "#5B607A", marginBottom: 4 },
  logoutBtn: {
    marginTop: 20,
    backgroundColor: "#FFADAD",
    borderRadius: 14,
    padding: 14,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#101329"
  },
  logoutText: { fontWeight: "800", color: "#101329" }
});
