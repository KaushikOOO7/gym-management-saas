type Storage = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

const TOKEN_KEY = "gymflow_member_token";

export function createMemberClient(base: string, store: Storage) {
  const listeners = new Set<(signedIn: boolean) => void>();
  const getMemberToken = () => store.getItemAsync(TOKEN_KEY);
  async function setMemberToken(token: string | null) {
    if (token) await store.setItemAsync(TOKEN_KEY, token);
    else await store.deleteItemAsync(TOKEN_KEY);
    listeners.forEach(listener => listener(!!token));
  }
  function subscribe(listener: (signedIn: boolean) => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }
  async function mobileFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
    const login = path === "/api/auth/member-login";
    const token = login ? null : await getMemberToken();
    if (!login && !token) throw new Error("Sign in to continue.");
    const headers = new Headers(options.headers);
    headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", "Bearer " + token);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(base + path, { ...options, headers, signal: controller.signal });
      if ((res.status === 401 || res.status === 403) && token && token === await getMemberToken()) {
        await setMemberToken(null);
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) throw new Error(data?.message || "Could not load gym data. Please retry.");
      return data as T;
    } catch (error) {
      if (error instanceof TypeError || controller.signal.aborted) {
        throw new Error("Could not reach GymFlow. Check your connection and retry.");
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  async function login(email: string, password: string) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()) || !password) {
      throw new Error("Enter a valid email and password.");
    }
    const result = await mobileFetch<{ data: { token: string; user: { role: string } } }>("/api/auth/member-login", {
      method: "POST", body: JSON.stringify({ email: email.trim(), password })
    });
    if (result.data.user?.role !== "MEMBER" || !result.data.token) throw new Error("Member login required.");
    await setMemberToken(result.data.token);
  }
  return { getMemberToken, setMemberToken, subscribe, mobileFetch, login };
}
