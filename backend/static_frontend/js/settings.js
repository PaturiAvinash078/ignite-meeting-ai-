/* ==========================================================================
   Clario — Settings Page Interactive Engine (Pure JavaScript)
   Backend-ready structure: syncs to FastAPI when API_BASE is configured,
   with temporary localStorage persistence for frontend preferences.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", async () => {
  const SETTINGS_KEY = "clario_settings_v1";
  const USER_KEY = "clario_user";
  const API = window.ClarioAPI;

  const authedUser = API?.requireAuth ? await API.requireAuth() : null;
  if (API?.requireAuth && !authedUser) return;

  const DEFAULT_SETTINGS = {
    profile: {
      fullName: authedUser?.full_name || authedUser?.name || "Workspace User",
      email: authedUser?.email || "",
      avatarDataUrl: authedUser?.avatar_url || "",
    },
    notifications: {
      meetingSummary: true,
      taskAssignment: true,
      taskDeadline: true,
      meetingFollowup: true,
    },
    preferences: {
      theme: "dark",
      language: "English",
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata",
    },
    ai: {
      summaryLength: "detailed",
      autoTaskExtraction: true,
      speakerIdentification: true,
      defaultExportFormat: "txt",
      dataRetention: "forever",
    },
  };

  /* ------------------------------------------------------------------------
     Load & Save Helpers
  ------------------------------------------------------------------------ */
  const loadSettings = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      const savedUser = JSON.parse(localStorage.getItem(USER_KEY) || "null");

      const merged = {
        profile: { ...DEFAULT_SETTINGS.profile, ...(saved?.profile || {}) },
        notifications: { ...DEFAULT_SETTINGS.notifications, ...(saved?.notifications || {}) },
        preferences: { ...DEFAULT_SETTINGS.preferences, ...(saved?.preferences || {}) },
        ai: { ...DEFAULT_SETTINGS.ai, ...(saved?.ai || {}) },
      };

      if (!saved && savedUser) {
        if (savedUser.name) merged.profile.fullName = savedUser.name;
        if (savedUser.email) merged.profile.email = savedUser.email;
        else if (savedUser.identifier && savedUser.identifier.includes("@")) {
          merged.profile.email = savedUser.identifier;
        }
      }
      return merged;
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
  };

  let settings = loadSettings();

  const persistSettings = async (toastMsg = "") => {
    if (API) {
      try {
        const updated = await API.apiFetch("/settings", {
          method: "PUT",
          body: JSON.stringify(settings),
        });
        if (updated) {
          settings = {
            profile: { ...settings.profile, ...(updated.profile || {}) },
            notifications: { ...settings.notifications, ...(updated.notifications || {}) },
            preferences: { ...settings.preferences, ...(updated.preferences || {}) },
            ai: { ...settings.ai, ...(updated.ai || {}) },
          };
        }
      } catch (err) {
        showToast(err.message || "Could not save settings to server.");
        return false;
      }
    }

    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

    // Keep clario_user synced so Home greeting reflects updated profile name & email
    try {
      const existingUser = JSON.parse(localStorage.getItem(USER_KEY) || "{}");
      localStorage.setItem(
        USER_KEY,
        JSON.stringify({
          ...existingUser,
          name: settings.profile.fullName,
          full_name: settings.profile.fullName,
          email: settings.profile.email,
        })
      );
    } catch {
      // Ignore storage parse error
    }

    if (toastMsg) showToast(toastMsg);
    return true;
  };

  /* ------------------------------------------------------------------------
     Toast Helper
  ------------------------------------------------------------------------ */
  const toastBanner = document.getElementById("toastBanner");
  let toastTimer = null;
  const showToast = (msg) => {
    if (!toastBanner) return;
    toastBanner.textContent = msg;
    toastBanner.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBanner.hidden = true;
    }, 3000);
  };

  /* ------------------------------------------------------------------------
     Elements
  ------------------------------------------------------------------------ */
  const profileAvatarPreview = document.getElementById("profileAvatarPreview");
  const avatarUploadInput = document.getElementById("avatarUploadInput");
  const removeAvatarBtn = document.getElementById("removeAvatarBtn");
  const profileFullName = document.getElementById("profileFullName");
  const profileEmail = document.getElementById("profileEmail");
  const editProfileBtn = document.getElementById("editProfileBtn");
  const saveProfileBtn = document.getElementById("saveProfileBtn");
  const saveAllSettingsBtn = document.getElementById("saveAllSettingsBtn");

  const notifSummary = document.getElementById("notifSummary");
  const notifTaskAssign = document.getElementById("notifTaskAssign");
  const notifDeadline = document.getElementById("notifDeadline");
  const notifFollowup = document.getElementById("notifFollowup");

  const themeBtns = document.querySelectorAll("[data-theme-choice]");
  const prefLanguage = document.getElementById("prefLanguage");
  const prefTimezone = document.getElementById("prefTimezone");
  const autoDetectTzBtn = document.getElementById("autoDetectTzBtn");

  const summaryLengthBtns = document.querySelectorAll("[data-summary-length]");
  const aiAutoTasks = document.getElementById("aiAutoTasks");
  const aiSpeakerId = document.getElementById("aiSpeakerId");
  const aiExportFormat = document.getElementById("aiExportFormat");
  const aiRetention = document.getElementById("aiRetention");

  /* ------------------------------------------------------------------------
     Render UI From Settings State
  ------------------------------------------------------------------------ */
  const getInitials = (name) => {
    const parts = (name || "CL").trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (parts[0] || "CL").slice(0, 2).toUpperCase();
  };

  const resolveAvatarSrc = (url) => {
    if (!url) return "";
    if (url.startsWith("data:") || url.startsWith("http")) return url;
    return API ? `${API.API_BASE}${url}` : url;
  };

  const renderAvatar = () => {
    const src = resolveAvatarSrc(settings.profile.avatarDataUrl);
    if (src) {
      profileAvatarPreview.innerHTML = `<img src="${src}" alt="Profile avatar" />`;
    } else {
      profileAvatarPreview.textContent = getInitials(settings.profile.fullName);
    }
  };

  const applyTheme = (theme) => {
    if (window.ClarioTheme) {
      window.ClarioTheme.applyTheme(theme);
    } else {
      document.documentElement.setAttribute("data-theme", theme === "light" ? "light" : "dark");
    }
    themeBtns.forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.themeChoice === theme)
    );
  };

  const ensureTimezoneOption = (tz) => {
    if (!tz) return;
    const exists = Array.from(prefTimezone.options).some((opt) => opt.value === tz);
    if (!exists) {
      const opt = document.createElement("option");
      opt.value = tz;
      opt.textContent = `${tz} (Detected)`;
      prefTimezone.prepend(opt);
    }
    prefTimezone.value = tz;
  };

  const hydrateUI = () => {
    profileFullName.value = settings.profile.fullName;
    profileEmail.value = settings.profile.email;
    renderAvatar();

    notifSummary.checked = settings.notifications.meetingSummary;
    notifTaskAssign.checked = settings.notifications.taskAssignment;
    notifDeadline.checked = settings.notifications.taskDeadline;
    notifFollowup.checked = settings.notifications.meetingFollowup;

    applyTheme(settings.preferences.theme);
    prefLanguage.value = settings.preferences.language;
    ensureTimezoneOption(settings.preferences.timezone);

    summaryLengthBtns.forEach((btn) =>
      btn.classList.toggle("active", btn.dataset.summaryLength === settings.ai.summaryLength)
    );
    aiAutoTasks.checked = settings.ai.autoTaskExtraction;
    aiSpeakerId.checked = settings.ai.speakerIdentification;
    aiExportFormat.value = settings.ai.defaultExportFormat;
    aiRetention.value = settings.ai.dataRetention;
  };

  hydrateUI();

  // Sync settings & profile from live backend GET /api/v1/settings
  if (API) {
    API.apiFetch("/settings", { method: "GET" })
      .then((remote) => {
        if (!remote) return;
        settings = {
          profile: { ...settings.profile, ...(remote.profile || {}) },
          notifications: { ...settings.notifications, ...(remote.notifications || {}) },
          preferences: { ...settings.preferences, ...(remote.preferences || {}) },
          ai: { ...settings.ai, ...(remote.ai || {}) },
        };
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        hydrateUI();
      })
      .catch(() => {});
  }

  /* ------------------------------------------------------------------------
     1. Profile Interactions
  ------------------------------------------------------------------------ */
  let isEditingProfile = false;

  const setProfileEditMode = (editing) => {
    isEditingProfile = editing;
    profileFullName.disabled = !editing;
    profileEmail.disabled = !editing;
    editProfileBtn.textContent = editing ? "Cancel Edit" : "Edit Profile";
    if (editing) profileFullName.focus();
  };

  editProfileBtn.addEventListener("click", () => {
    if (isEditingProfile) {
      profileFullName.value = settings.profile.fullName;
      profileEmail.value = settings.profile.email;
      setProfileEditMode(false);
    } else {
      setProfileEditMode(true);
    }
  });

  const saveProfileChanges = async () => {
    const name = profileFullName.value.trim();
    const email = profileEmail.value.trim();

    if (name.length < 2) {
      showToast("Please enter a valid full name.");
      return false;
    }
    if (!email || !email.includes("@")) {
      showToast("Please enter a valid email address.");
      return false;
    }

    const prevName = settings.profile.fullName;
    const prevEmail = settings.profile.email;
    settings.profile.fullName = name;
    settings.profile.email = email;
    const saved = await persistSettings("Profile changes saved.");
    if (!saved) {
      settings.profile.fullName = prevName;
      settings.profile.email = prevEmail;
      return false;
    }
    renderAvatar();
    setProfileEditMode(false);
    return true;
  };

  saveProfileBtn.addEventListener("click", saveProfileChanges);
  saveAllSettingsBtn.addEventListener("click", async () => {
    if (isEditingProfile) {
      await saveProfileChanges();
    } else {
      await persistSettings("All settings saved.");
    }
  });

  avatarUploadInput.addEventListener("change", async () => {
    const file = avatarUploadInput.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast("Please choose an image smaller than 5 MB.");
      return;
    }

    // Immediate local preview
    const reader = new FileReader();
    reader.onload = () => {
      profileAvatarPreview.innerHTML = `<img src="${String(reader.result || "")}" alt="Profile avatar" />`;
    };
    reader.readAsDataURL(file);

    if (API) {
      try {
        const fd = new FormData();
        fd.append("file", file);
        const resp = await API.apiFetch("/settings/avatar", {
          method: "POST",
          body: fd,
        });
        settings.profile.avatarDataUrl = resp.avatarUrl;
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
        renderAvatar();
        showToast("✓ Profile picture uploaded and saved!");
        return;
      } catch (err) {
        showToast(err.message || "Could not upload profile image to server.");
        return;
      }
    }

    const fallbackReader = new FileReader();
    fallbackReader.onload = () => {
      settings.profile.avatarDataUrl = String(fallbackReader.result || "");
      renderAvatar();
      persistSettings("Profile picture updated.");
    };
    fallbackReader.readAsDataURL(file);
  });

  removeAvatarBtn.addEventListener("click", async () => {
    try {
      removeAvatarBtn.disabled = true;
      if (API) {
        await API.apiFetch("/settings/avatar", { method: "DELETE" });
      }
      settings.profile.avatarDataUrl = "";
      if (settings.preferences && "avatarUrl" in settings.preferences) {
        delete settings.preferences.avatarUrl;
      }
      avatarUploadInput.value = "";
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      renderAvatar();
      showToast("✓ Profile picture removed.");
    } catch (err) {
      showToast(err.message || "Could not remove profile picture.");
    } finally {
      removeAvatarBtn.disabled = false;
    }
  });

  /* ------------------------------------------------------------------------
     2. Notification Toggles
  ------------------------------------------------------------------------ */
  const bindToggle = (el, key, label) => {
    el.addEventListener("change", () => {
      settings.notifications[key] = el.checked;
      persistSettings(`${label} ${el.checked ? "enabled" : "disabled"}.`);
    });
  };

  bindToggle(notifSummary, "meetingSummary", "Meeting Summary Notifications");
  bindToggle(notifTaskAssign, "taskAssignment", "Task Assignment Notifications");
  bindToggle(notifDeadline, "taskDeadline", "Task Deadline Reminders");
  bindToggle(notifFollowup, "meetingFollowup", "Meeting Follow-up Notifications");

  /* ------------------------------------------------------------------------
     3. General Preferences (Theme, Language, Time Zone)
  ------------------------------------------------------------------------ */
  themeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const chosen = btn.dataset.themeChoice;
      settings.preferences.theme = chosen;
      applyTheme(chosen);
      persistSettings(`Theme switched to ${chosen === "light" ? "Light" : "Dark"} mode.`);
    });
  });

  prefLanguage.addEventListener("change", () => {
    settings.preferences.language = prefLanguage.value;
    persistSettings(`Language set to ${prefLanguage.value}.`);
  });

  prefTimezone.addEventListener("change", () => {
    settings.preferences.timezone = prefTimezone.value;
    persistSettings(`Time zone updated to ${prefTimezone.value}.`);
  });

  autoDetectTzBtn.addEventListener("click", () => {
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    settings.preferences.timezone = detected;
    ensureTimezoneOption(detected);
    persistSettings(`Detected time zone: ${detected}`);
  });

  /* ------------------------------------------------------------------------
     4. AI Preferences
  ------------------------------------------------------------------------ */
  summaryLengthBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const len = btn.dataset.summaryLength;
      settings.ai.summaryLength = len;
      summaryLengthBtns.forEach((b) => b.classList.toggle("active", b === btn));
      persistSettings(`AI summary length set to ${len === "short" ? "Short" : "Detailed"}.`);
    });
  });

  aiAutoTasks.addEventListener("change", () => {
    settings.ai.autoTaskExtraction = aiAutoTasks.checked;
    persistSettings(`Automatic Task Extraction turned ${aiAutoTasks.checked ? "ON" : "OFF"}.`);
  });

  aiSpeakerId.addEventListener("change", () => {
    settings.ai.speakerIdentification = aiSpeakerId.checked;
    persistSettings(`Speaker Identification turned ${aiSpeakerId.checked ? "ON" : "OFF"}.`);
  });

  aiExportFormat.addEventListener("change", () => {
    settings.ai.defaultExportFormat = aiExportFormat.value;
    persistSettings(`Default export format set to .${aiExportFormat.value}`);
  });

  aiRetention.addEventListener("change", () => {
    settings.ai.dataRetention = aiRetention.value;
    persistSettings("Meeting data retention policy updated.");
  });

  /* ------------------------------------------------------------------------
     5. Security (Change Password, Log Out, Delete Account Confirmation)
  ------------------------------------------------------------------------ */
  const passwordModalBackdrop = document.getElementById("passwordModalBackdrop");
  const changePasswordForm = document.getElementById("changePasswordForm");
  const pwdErrorMsg = document.getElementById("pwdErrorMsg");
  const pwdSuccessMsg = document.getElementById("pwdSuccessMsg");

  const closePwdModal = () => {
    passwordModalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
    changePasswordForm.reset();
    pwdErrorMsg.textContent = "";
    if (pwdSuccessMsg) {
      pwdSuccessMsg.hidden = true;
      pwdSuccessMsg.textContent = "";
    }
  };

  document.getElementById("openChangePwdBtn").addEventListener("click", () => {
    pwdErrorMsg.textContent = "";
    if (pwdSuccessMsg) {
      pwdSuccessMsg.hidden = true;
      pwdSuccessMsg.textContent = "";
    }
    passwordModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  });
  document.getElementById("closePwdModalBtn").addEventListener("click", closePwdModal);
  document.getElementById("cancelPwdBtn").addEventListener("click", closePwdModal);
  passwordModalBackdrop.addEventListener("click", (e) => {
    if (e.target === passwordModalBackdrop) closePwdModal();
  });

  changePasswordForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    pwdErrorMsg.textContent = "";
    if (pwdSuccessMsg) {
      pwdSuccessMsg.hidden = true;
      pwdSuccessMsg.textContent = "";
    }

    const currentPwd = document.getElementById("currentPwd").value;
    const newPwd = document.getElementById("newPwd").value;
    const confirmNewPwd = document.getElementById("confirmNewPwd").value;

    if (!currentPwd) {
      pwdErrorMsg.textContent = "Please enter your current password.";
      return;
    }

    const missing = [];
    if (newPwd.length < 8) missing.push("at least 8 characters");
    if (!/[A-Z]/.test(newPwd)) missing.push("1 capital letter");
    if (!/[0-9]/.test(newPwd)) missing.push("1 digit");
    if (!/[^A-Za-z0-9]/.test(newPwd)) missing.push("1 special character");
    if (missing.length > 0) {
      pwdErrorMsg.textContent = `New password must contain ${missing.join(", ")}.`;
      return;
    }

    if (newPwd !== confirmNewPwd) {
      pwdErrorMsg.textContent = "New passwords do not match.";
      return;
    }

    if (API) {
      try {
        await API.apiFetch("/auth/change-password", {
          method: "POST",
          body: JSON.stringify({ current_password: currentPwd, new_password: newPwd }),
        });
      } catch (err) {
        pwdErrorMsg.textContent = err.message || "Password verification failed on server.";
        return;
      }
    }

    if (pwdSuccessMsg) {
      pwdSuccessMsg.textContent = "✓ Password changed successfully!";
      pwdSuccessMsg.hidden = false;
    }
    showToast("✓ Password changed successfully!");
    setTimeout(() => {
      closePwdModal();
    }, 1500);
  });

  // Log Out (Calls real FastAPI POST /api/v1/auth/logout + clears local token/session)
  document.getElementById("logoutBtn").addEventListener("click", async () => {
    if (window.ClarioAPI) {
      await window.ClarioAPI.logoutUser();
    } else {
      localStorage.removeItem(USER_KEY);
      sessionStorage.clear();
    }
    showToast("Logged out. Redirecting to login...");
    setTimeout(() => {
      window.location.href = "login.html";
    }, 650);
  });

  // Delete Account with Explicit Confirmation Dialog
  const deleteModalBackdrop = document.getElementById("deleteModalBackdrop");
  const deleteConfirmInput = document.getElementById("deleteConfirmInput");
  const deleteErrorMsg = document.getElementById("deleteErrorMsg");

  const closeDeleteModal = () => {
    deleteModalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
    deleteConfirmInput.value = "";
    deleteErrorMsg.textContent = "";
  };

  document.getElementById("openDeleteAccountBtn").addEventListener("click", () => {
    deleteErrorMsg.textContent = "";
    deleteModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
    deleteConfirmInput.focus();
  });
  document.getElementById("closeDeleteModalBtn").addEventListener("click", closeDeleteModal);
  document.getElementById("cancelDeleteBtn").addEventListener("click", closeDeleteModal);
  deleteModalBackdrop.addEventListener("click", (e) => {
    if (e.target === deleteModalBackdrop) closeDeleteModal();
  });

  const confirmDeleteAccountBtn = document.getElementById("confirmDeleteAccountBtn");
  const executeDeleteAccount = async () => {
    deleteErrorMsg.textContent = "";
    if (deleteConfirmInput.value.trim().toUpperCase() !== "DELETE") {
      deleteErrorMsg.textContent = 'Please type "DELETE" to confirm account deletion.';
      deleteConfirmInput.focus();
      return;
    }

    try {
      confirmDeleteAccountBtn.disabled = true;
      confirmDeleteAccountBtn.textContent = "Deleting...";

      if (API) {
        await API.apiFetch("/auth/account", { method: "DELETE" });
      }

      if (API) API.clearSession();
      else localStorage.removeItem(USER_KEY);
      localStorage.removeItem(SETTINGS_KEY);
      localStorage.removeItem("clario_meetings_v1");
      sessionStorage.clear();

      closeDeleteModal();
      showToast("✓ Account deleted permanently! Redirecting...");
      const homeLandingUrl = new URL("index.html", window.location.href).href;
      setTimeout(() => {
        window.location.href = homeLandingUrl;
      }, 500);
    } catch (err) {
      if (err.status === 401) {
        // Session already expired or user not logged in — clear local state cleanly
        if (API) API.clearSession();
        localStorage.removeItem(SETTINGS_KEY);
        localStorage.removeItem("clario_meetings_v1");
        deleteErrorMsg.textContent = "Your session expired. Please log in again before deleting your account.";
        setTimeout(() => {
          window.location.href = new URL("login.html", window.location.href).href;
        }, 1200);
      } else {
        deleteErrorMsg.textContent = err.message || "Could not delete account. Please try again.";
      }
      confirmDeleteAccountBtn.disabled = false;
      confirmDeleteAccountBtn.textContent = "Delete Permanently";
    }
  };

  confirmDeleteAccountBtn.addEventListener("click", executeDeleteAccount);
  deleteConfirmInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      executeDeleteAccount();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!passwordModalBackdrop.hidden) closePwdModal();
    else if (!deleteModalBackdrop.hidden) closeDeleteModal();
  });
});
