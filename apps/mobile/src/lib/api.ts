import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { createMemberClient } from "./client";

const base = process.env.EXPO_PUBLIC_API_URL ||
  (Platform.OS === "android" ? "http://10.0.2.2:5000" : "http://localhost:5000");

export const { mobileFetch, login, subscribe, getMemberToken, setMemberToken } = createMemberClient(base, SecureStore);
