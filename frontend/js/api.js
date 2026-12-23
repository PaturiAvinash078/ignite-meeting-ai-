/* ==========================================================================
   Clario — Backend API Client & Auth Session Manager (Pure JavaScript)
   Connects HTML/CSS/JS frontend cleanly to FastAPI (/api/v1/*)
   ========================================================================== */

(function (window) {
  const TOKEN_KEY = "clario_access_token";
  const USER_KEY = "clario_user";
  const SETTINGS_KEY = "clario_settings_v1";

  // Internet-hosting-first: always same-origin on HTTP/HTTPS; localhost fallback only on file:// or local Live Server
  const isDevLiveServer =
    window.location.protocol === "file:" ||
    ["5500", "5501"].includes(window.location.port);
  const host =
    window.location.hostname === "localhost" ? "localhost" : "127.0.0.1";
  const API_BASE =
    window.CLARIO_API_BASE ||
    localStorage.getItem("clario_api_base") ||
    (!isDevLiveServer && window.location.protocol.startsWith("http")
      ? window.location.origin
      : `http://${host}:8000`);
  const API_V1 = `${API_BASE}/api/v1`;

  const getToken = () => localStorage.getItem(TOKEN_KEY) || "";

  const setToken = (token) => {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  };

  const getStoredUser = () => {
    try {
      return JSON.parse(localStorage.getItem(USER_KEY) || "null");
    } catch {
      return null;
    }
  };

  const syncUserToStorage = (userObj) => {
    if (!userObj) return null;
    const normalized = {
      id: userObj.id || "",
      name:
        userObj.full_name ||
        (userObj.email ? userObj.email.split("@")[0] : "") ||
        userObj.phone_number ||
        "User",
      full_name: userObj.full_name || "",
      email: userObj.email || "",
      phone_number: userObj.phone_number || "",
      avatar_url: userObj.avatar_url || "",
      auth_providers: Array.isArray(userObj.auth_providers) ? userObj.auth_providers : [],
      loggedInAt: new Date().toISOString(),
    };
    localStorage.setItem(USER_KEY, JSON.stringify(normalized));

    // Keep Settings profile synced with authenticated backend user
    try {
      const existing = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {};
      existing.profile = {
        ...(existing.profile || {}),
        fullName: normalized.name,
        email: normalized.email || existing.profile?.email || "",
        avatarDataUrl: normalized.avatar_url || existing.profile?.avatarDataUrl || "",
      };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(existing));
    } catch {
      // Ignore storage error
    }
    return normalized;
  };

  const saveAuthSession = (authResponse) => {
    if (!authResponse) return null;
    // Clear any cached meetings/tasks from a previous user on this browser
    localStorage.removeItem("clario_meetings_v1");
    if (authResponse.access_token) {
      setToken(authResponse.access_token);
    }
    return syncUserToStorage(authResponse.user);
  };

  const clearSession = () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem("clario_meetings_v1");
    sessionStorage.clear();
  };

  const parseFastApiError = (payload, fallbackMsg) => {
    if (!payload) return fallbackMsg;
    if (typeof payload.detail === "string") return payload.detail;
    if (Array.isArray(payload.detail) && payload.detail.length > 0) {
      return payload.detail
        .map((err) => {
          const field = Array.isArray(err.loc) ? err.loc[err.loc.length - 1] : "";
          const msg = err.msg || "Invalid value";
          return field && field !== "body" ? `${field}: ${msg}` : msg;
        })
        .join(" • ");
    }
    if (typeof payload.message === "string") return payload.message;
    return fallbackMsg;
  };

  const apiFetch = async (path, options = {}) => {
    const url = path.startsWith("http") ? path : `${API_V1}${path}`;
    const headers = { ...(options.headers || {}) };
    const isFormData = options.body instanceof FormData;

    if (!isFormData && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    const token = getToken();
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers,
        credentials: "include",
      });
    } catch {
      const netErr = new Error(
        `Unable to reach the Clario AI server (${API_BASE}). Please check your internet connection and try again.`
      );
      netErr.isNetworkError = true;
      throw netErr;
    }

    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }

    if (!response.ok) {
      const apiErr = new Error(
        parseFastApiError(data, `Request failed (${response.status})`)
      );
      apiErr.status = response.status;
      apiErr.payload = data;
      throw apiErr;
    }

    return data;
  };

  // Fetch authenticated user from /api/v1/auth/me (supports both Bearer & OAuth cookie!)
  const syncCurrentUser = async () => {
    try {
      const user = await apiFetch("/auth/me", { method: "GET" });
      return syncUserToStorage(user);
    } catch {
      return getStoredUser();
    }
  };

  // Enforce authentication on protected workspace pages; redirect cleanly to login.html when unauthenticated
  const requireAuth = async () => {
    try {
      const user = await apiFetch("/auth/me", { method: "GET" });
      return syncUserToStorage(user);
    } catch (err) {
      if (err && (err.status === 401 || err.status === 403)) {
        clearSession();
        const page = window.location.pathname.split("/").pop() || "home.html";
        const nextTarget = `${page}${window.location.search || ""}`;
        window.location.replace(`login.html?next=${encodeURIComponent(nextTarget)}`);
        return null;
      }
      return getStoredUser();
    }
  };

  const logoutUser = async () => {
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } catch {
      // Clear local session even if backend is temporarily offline
    }
    clearSession();
  };

  window.ClarioAPI = {
    API_BASE,
    API_V1,
    getToken,
    setToken,
    getStoredUser,
    saveAuthSession,
    clearSession,
    apiFetch,
    syncCurrentUser,
    requireAuth,
    logoutUser,
  };
})(window);
