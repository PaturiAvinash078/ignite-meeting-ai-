/* ==========================================================================
   Clario — Global Theme Bootstrap (Dark / Light Mode Across Entire Website)
   Loaded in <head> before paint to prevent theme flash across all 9 pages.
   ========================================================================== */

(function (window) {
  const SETTINGS_KEY = "clario_settings_v1";

  const getSavedTheme = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      const theme = raw && raw.preferences && raw.preferences.theme;
      return theme === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  };

  const applyTheme = (theme) => {
    const mode = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", mode);
    return mode;
  };

  const setTheme = (theme) => {
    const mode = applyTheme(theme);
    try {
      const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") || {};
      raw.preferences = { ...(raw.preferences || {}), theme: mode };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(raw));
    } catch {
      // Ignore storage errors
    }
    return mode;
  };

  // Apply immediately on script load
  applyTheme(getSavedTheme());

  // Sync live across browser tabs if changed in Settings
  window.addEventListener("storage", (event) => {
    if (event.key === SETTINGS_KEY) {
      applyTheme(getSavedTheme());
    }
  });

  window.ClarioTheme = {
    getTheme: getSavedTheme,
    applyTheme,
    setTheme,
  };
})(window);
