import { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, SafeAreaView } from "react-native";
import { useRouter } from "expo-router";
import { login } from "../src/lib/api";

export default function MemberLoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const onLogin = async () => {
    setError("");
    setLoading(true);
    try {
      await login(email, password);
      router.replace("/(tabs)");
    } catch (e: any) {
      setError(e?.message || "Sign in failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.brand}>GymFlow</Text>
        <Text style={styles.subtitle}>Member App</Text>

        {error ? <Text style={styles.error}>{error}</Text> : null}

        <TextInput
          style={styles.input}
          placeholder="Email"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={styles.input}
          placeholder="Password"
          secureTextEntry
          value={password}
          onChangeText={setPassword}
        />

        <TouchableOpacity style={styles.button} onPress={onLogin} disabled={loading}>
          <Text style={styles.buttonText}>{loading ? "Signing in..." : "Sign In"}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F9F9F7", justifyContent: "center", padding: 20 },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 24,
    borderWidth: 1.5,
    borderColor: "#101329"
  },
  brand: { fontSize: 28, fontWeight: "800", color: "#101329" },
  subtitle: { fontSize: 14, fontWeight: "600", color: "#5B607A", marginBottom: 20 },
  error: { backgroundColor: "#FFADAD", padding: 10, borderRadius: 12, marginBottom: 12, fontWeight: "600" },
  input: {
    borderWidth: 1.5,
    borderColor: "#101329",
    borderRadius: 14,
    padding: 14,
    marginBottom: 12,
    fontSize: 15,
    fontWeight: "600"
  },
  button: {
    backgroundColor: "#3838F5",
    borderRadius: 14,
    padding: 15,
    alignItems: "center",
    marginTop: 6
  },
  buttonText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" }
});
