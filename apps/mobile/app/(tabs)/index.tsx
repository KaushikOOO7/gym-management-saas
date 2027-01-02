import { Dumbbell } from "lucide-react-native";
import { QueryState } from "../../src/QueryState";
import { View, Text, ScrollView, StyleSheet, SafeAreaView, RefreshControl } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { mobileFetch } from "../../src/lib/api";

export default function MemberHomeScreen() {
  const { data, error, isRefetching, refetch } = useQuery({
    queryKey: ["member-home"],
    queryFn: () => mobileFetch<{ data: any }>("/api/member-portal/me")
  });
  if (!data || error) return <QueryState error={error} retry={refetch} />;

  const info = data?.data;
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const todayIdx = (new Date().getDay() + 6) % 7;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
      >
        <Text style={styles.greeting}>Hello, {info?.member?.name || "Athlete"}</Text>
        <Text style={styles.gymName}>{info?.gym?.name || "GymFlow Member"}</Text>

        {/* Lavender Hero Banner */}
        <View style={styles.heroCard}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={styles.heroLabel}>{info.membership?.status || "NO CURRENT"} MEMBERSHIP</Text>
            <Dumbbell color="#101329" size={32} style={{ transform: [{ rotate: "-18deg" }] }} />
          </View>
          <Text style={styles.heroTitle}>{info?.membership?.plan?.name || "No Active Plan"}</Text>
          <Text style={styles.heroSub}>
            {info.membership ? info.membership.startDate.slice(0, 10) + " – " + info.membership.endDate.slice(0, 10) : "Ask your gym about available plans."}
          </Text>
        </View>

        {/* Calendar Strip */}
        <View style={styles.calendarRow}>
          {days.map((d, idx) => (
            <View key={d} style={[styles.dayPill, idx === todayIdx && styles.dayPillActive]}>
              <Text style={[styles.dayText, idx === todayIdx && styles.dayTextActive]}>{d}</Text>
            </View>
          ))}
        </View>

        {/* Pastel Stat Cards */}
        <View style={styles.grid}>
          <View style={[styles.statCard, { backgroundColor: "#FFD76A" }]}>
            <Text style={styles.statLabel}>Recent visits</Text>
            <Text style={styles.statValue}>{info?.recentAttendance?.length ?? 0}</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: "#AFE1FF" }]}>
            <Text style={styles.statLabel}>Pending Dues</Text>
            <Text style={styles.statValue}>{info?.pendingPaymentsCount ?? 0}</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: "#A1EAD2" }]}>
            <Text style={styles.statLabel}>Status</Text>
            <Text style={styles.statValue}>{info?.membership?.status || "—"}</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: "#FFADAD" }]}>
            <Text style={styles.statLabel}>Days Left</Text>
            <Text style={styles.statValue}>{info?.remainingDays ?? 0}</Text>
          </View>
        </View>
        <Text style={{ fontSize: 18, fontWeight: "800", marginVertical: 14 }}>Recent attendance</Text>
        {!info.recentAttendance.length && <Text>No check-ins yet.</Text>}
        {info.recentAttendance.map((entry: { id: string; checkIn: string; method: string }) =>
          <Text key={entry.id} style={{ marginBottom: 8 }}>{new Date(entry.checkIn).toLocaleString()} · {entry.method}</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F9F9F7" },
  scroll: { padding: 20, paddingBottom: 110 },
  greeting: { fontSize: 28, fontWeight: "800", color: "#101329" },
  gymName: { fontSize: 14, fontWeight: "600", color: "#5B607A", marginBottom: 18 },
  heroCard: {
    backgroundColor: "#C8C1FF",
    borderRadius: 24,
    padding: 22,
    borderWidth: 1.5,
    borderColor: "#101329",
    marginBottom: 18
  },
  heroLabel: { fontSize: 11, fontWeight: "800", color: "#101329", letterSpacing: 1 },
  heroTitle: { fontSize: 24, fontWeight: "800", color: "#101329", marginTop: 6 },
  heroSub: { fontSize: 15, fontWeight: "700", color: "#3838F5", marginTop: 4 },
  calendarRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 18 },
  dayPill: {
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: "#FFFFFF"
  },
  dayPillActive: { backgroundColor: "#101329" },
  dayText: { fontSize: 12, fontWeight: "700", color: "#101329" },
  dayTextActive: { color: "#FFFFFF" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  statCard: {
    width: "48%",
    borderRadius: 22,
    padding: 18,
    borderWidth: 1.5,
    borderColor: "#101329"
  },
  statLabel: { fontSize: 12, fontWeight: "700", color: "#101329" },
  statValue: { fontSize: 22, fontWeight: "800", color: "#101329", marginTop: 6 }
});
