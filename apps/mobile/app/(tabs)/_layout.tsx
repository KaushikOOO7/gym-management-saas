import { useEffect, useState } from "react";
import { ActivityIndicator, Text } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { getMemberToken, subscribe } from "../../src/lib/api";
import { Tabs, Redirect } from "expo-router";
import { View, StyleSheet } from "react-native";
import { Home, QrCode, CreditCard, User } from "lucide-react-native";

export default function TabsLayout() {
  const client = useQueryClient();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [storageError, setStorageError] = useState(false);
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribe(value => {
      if (!value) client.clear();
      setSignedIn(value);
    });
    getMemberToken().then(token => { if (active) setSignedIn(!!token); })
      .catch(() => { if (active) setStorageError(true); });
    return () => { active = false; unsubscribe(); };
  }, [client]);
  if (storageError) return <Text accessibilityRole="alert">Unable to access secure storage. Unlock your device and reopen GymFlow.</Text>;
  if (signedIn === null) return <ActivityIndicator style={{ flex: 1 }} />;
  if (!signedIn) return <Redirect href="/login" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarShowLabel: false,
        tabBarStyle: styles.tabBar
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconWrap, focused && styles.activeCircle]}>
              <Home size={20} color={focused ? "#101329" : "#FFFFFF"} />
            </View>
          )
        }}
      />
      <Tabs.Screen
        name="pass"
        options={{
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconWrap, focused && styles.activeCircle]}>
              <QrCode size={20} color={focused ? "#101329" : "#FFFFFF"} />
            </View>
          )
        }}
      />
      <Tabs.Screen
        name="payments"
        options={{
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconWrap, focused && styles.activeCircle]}>
              <CreditCard size={20} color={focused ? "#101329" : "#FFFFFF"} />
            </View>
          )
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          tabBarIcon: ({ focused }) => (
            <View style={[styles.iconWrap, focused && styles.activeCircle]}>
              <User size={20} color={focused ? "#101329" : "#FFFFFF"} />
            </View>
          )
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    position: "absolute",
    bottom: 18,
    left: 20,
    right: 20,
    height: 66,
    borderRadius: 33,
    backgroundColor: "#101329",
    borderTopWidth: 0,
    elevation: 8,
    paddingHorizontal: 10
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center"
  },
  activeCircle: {
    backgroundColor: "#FFFFFF"
  }
});
