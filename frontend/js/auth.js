/* ==========================================================================
   Clario — Login & Sign Up Page Interactions (Connected to FastAPI Backend)
   Uses free & open-source FastAPI + SQLite + scrypt + JWT + OAuth 2.0
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const isLocalBackendOrigin =
    window.location.protocol.startsWith("http") &&
    ["8000"].includes(window.location.port);
  const API_BASE = isLocalBackendOrigin ? "" : "http://127.0.0.1:8000";

  const loginForm = document.getElementById("loginForm");
  const signupForm = document.getElementById("signupForm");
  const authMessage = document.getElementById("authMessage");
  const toggleBtns = document.querySelectorAll(".toggle-password-btn");
  const socialBtns = document.querySelectorAll(".social-pill-btn");

  let oauthProviders = { google: false, github: false, phone_password: true, phone_otp: true };

  const showMessage = (text, isError = false) => {
    if (!authMessage) return;
    authMessage.textContent = text;
    authMessage.classList.toggle("is-error", isError);
  };

  const persistSession = (data) => {
    if (!data) return;
    if (data.access_token) {
      localStorage.setItem("clario_token", data.access_token);
    }
    const u = data.user || data;
    localStorage.setItem(
      "clario_user",
      JSON.stringify({
        id: u.id,
        name: u.full_name || u.name || "",
        email: u.email || "",
        phone: u.phone_number || "",
        identifier: u.email || u.phone_number || u.full_name || "",
        providers: u.auth_providers || [],
        loggedInAt: new Date().toISOString(),
      })
    );
  };

  const apiPost = async (path, payload) => {
    const res = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = Array.isArray(data.detail)
        ? data.detail[0]?.msg || "Validation failed"
        : data.detail || "Authentication failed";
      throw new Error(detail);
    }
    return data;
  };

  /* Handle OAuth callback error query params (?error=...&provider=...) */
  const params = new URLSearchParams(window.location.search);
  const oauthErr = params.get("error");
  const oauthProvider = params.get("provider");
  if (oauthErr) {
    const errMap = {
      access_denied: `${oauthProvider || "OAuth"} sign-in was cancelled.`,
      invalid_state: "Security check expired. Please try signing in again.",
      oauth_failed: `${oauthProvider || "OAuth"} authentication failed. Please try again.`,
      provider_not_configured: `${oauthProvider || "OAuth"} is not configured in backend/.env yet.`,
    };
    showMessage(errMap[oauthErr] || "Sign-in failed. Please try again.", true);
  }

  /* Discover which free OAuth providers are configured on backend */
  fetch(`${API_BASE}/api/v1/auth/oauth/providers`, { credentials: "include" })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (data) oauthProviders = data;
    })
    .catch(() => {
      // Backend offline or unreachable
    });

  /* ------------------------------------------------------------------------
     1. Password Visibility Toggle
  ------------------------------------------------------------------------ */
  toggleBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetInput = document.getElementById(btn.dataset.toggleTarget);
      if (!targetInput) return;

      const isPassword = targetInput.type === "password";
      targetInput.type = isPassword ? "text" : "password";
      btn.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
    });
  });

  /* ------------------------------------------------------------------------
     2. Login Form Submission (Email or Phone + Password)
  ------------------------------------------------------------------------ */
  if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const identifier = document.getElementById("loginIdentifier").value.trim();
      const password = document.getElementById("loginPassword").value;

      if (!identifier) {
        showMessage("Please enter your email or phone number.", true);
        return;
      }
      if (!password) {
        showMessage("Please enter your password.", true);
        return;
      }

      const submitBtn = loginForm.querySelector(".auth-submit-btn");
      if (submitBtn) submitBtn.disabled = true;
      showMessage("Signing in...");

      try {
        const data = await apiPost("/api/v1/auth/login", { identifier, password });
        persistSession(data);
        const displayName =
          data.user?.full_name || data.user?.email || data.user?.phone_number || identifier;
        showMessage(`Welcome back, ${displayName}! Opening your dashboard...`);
        setTimeout(() => {
          window.location.href = "home.html";
        }, 450);
      } catch (err) {
        if (err.name === "TypeError") {
          showMessage(
            "Cannot reach backend server. Start FastAPI at http://127.0.0.1:8000.",
            true
          );
        } else {
          showMessage(err.message || "Incorrect email or password.", true);
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. Sign Up Form Submission
  ------------------------------------------------------------------------ */
  if (signupForm) {
    signupForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const fullName = document.getElementById("signupName").value.trim();
      const email = document.getElementById("signupEmail").value.trim();
      const password = document.getElementById("signupPassword").value;
      const confirm = document.getElementById("signupConfirm").value;

      if (fullName.length < 2) {
        showMessage("Please enter your full name.", true);
        return;
      }
      if (!email || !email.includes("@")) {
        showMessage("Please enter a valid email address.", true);
        return;
      }
      if (password.length < 8) {
        showMessage("Password must be at least 8 characters.", true);
        return;
      }
      if (password !== confirm) {
        showMessage("Passwords do not match.", true);
        return;
      }

      const submitBtn = signupForm.querySelector(".auth-submit-btn");
      if (submitBtn) submitBtn.disabled = true;
      showMessage("Creating your account...");

      try {
        const data = await apiPost("/api/v1/auth/signup", {
          full_name: fullName,
          email,
          password,
        });
        persistSession(data);
        showMessage("Account created! Opening your dashboard...");
        setTimeout(() => {
          window.location.href = "home.html";
        }, 500);
      } catch (err) {
        if (err.name === "TypeError") {
          showMessage(
            "Cannot reach backend server. Start FastAPI at http://127.0.0.1:8000.",
            true
          );
        } else {
          showMessage(err.message || "Could not create account.", true);
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  /* ------------------------------------------------------------------------
     4. Inline Phone OTP Panel (Free/OSS Console Mode via Backend)
  ------------------------------------------------------------------------ */
  const authCard = document.querySelector(".auth-card");
  let phonePanel = null;

  const openPhoneOtpPanel = () => {
    if (!authCard) return;
    if (phonePanel) {
      phonePanel.hidden = !phonePanel.hidden;
      return;
    }

    phonePanel = document.createElement("div");
    phonePanel.className = "phone-otp-panel";
    phonePanel.style.marginTop = "14px";
    phonePanel.style.paddingTop = "14px";
    phonePanel.style.borderTop = "1px solid rgba(255,255,255,0.12)";
    phonePanel.innerHTML = `
      <div class="field-group" style="margin-bottom:10px;">
        <input type="tel" id="otpPhoneInput" class="field-input" placeholder="+91 98765 43210" aria-label="Phone number" />
      </div>
      <div style="display:flex;gap:8px;margin-bottom:10px;">
        <button type="button" id="requestOtpBtn" class="auth-submit-btn" style="flex:1;height:42px;font-size:0.86rem;">Send OTP</button>
      </div>
      <div id="otpVerifyRow" hidden>
        <div class="field-group" style="margin-bottom:10px;">
          <input type="text" id="otpCodeInput" class="field-input" placeholder="6-DIGIT OTP" maxlength="6" aria-label="OTP Code" />
        </div>
        <button type="button" id="verifyOtpBtn" class="auth-submit-btn" style="height:42px;font-size:0.86rem;">Verify &amp; Log in</button>
      </div>
    `;
    authCard.appendChild(phonePanel);

    const otpPhoneInput = phonePanel.querySelector("#otpPhoneInput");
    const requestOtpBtn = phonePanel.querySelector("#requestOtpBtn");
    const otpVerifyRow = phonePanel.querySelector("#otpVerifyRow");
    const otpCodeInput = phonePanel.querySelector("#otpCodeInput");
    const verifyOtpBtn = phonePanel.querySelector("#verifyOtpBtn");

    requestOtpBtn.addEventListener("click", async () => {
      const phone = otpPhoneInput.value.trim();
      if (!phone) {
        showMessage("Please enter your phone number (e.g. +919876543210).", true);
        return;
      }
      requestOtpBtn.disabled = true;
      try {
        const res = await apiPost("/api/v1/auth/phone/otp/request", {
          phone_number: phone,
        });
        otpVerifyRow.hidden = false;
        showMessage(
          res.dev_otp
            ? `Dev OTP: ${res.dev_otp} (valid ${res.expires_in_seconds}s)`
            : "OTP generated! Check backend server console logs (free OSS dev mode)."
        );
      } catch (err) {
        showMessage(err.message || "Could not request OTP.", true);
      } finally {
        requestOtpBtn.disabled = false;
      }
    });

    verifyOtpBtn.addEventListener("click", async () => {
      const phone = otpPhoneInput.value.trim();
      const code = otpCodeInput.value.trim();
      if (!code) {
        showMessage("Please enter the 6-digit OTP code.", true);
        return;
      }
      verifyOtpBtn.disabled = true;
      try {
        const data = await apiPost("/api/v1/auth/phone/otp/verify", {
          phone_number: phone,
          code,
          auto_signup: true,
        });
        persistSession(data);
        showMessage("Phone verified! Opening your dashboard...");
        setTimeout(() => {
          window.location.href = "home.html";
        }, 450);
      } catch (err) {
        showMessage(err.message || "Incorrect OTP code.", true);
      } finally {
        verifyOtpBtn.disabled = false;
      }
    });
  };

  /* ------------------------------------------------------------------------
     5. Social Auth Buttons (Google OAuth, GitHub OAuth, Phone OTP)
  ------------------------------------------------------------------------ */
  socialBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const provider = (btn.dataset.provider || "").toLowerCase();
      if (provider === "phone") {
        openPhoneOtpPanel();
        showMessage("Enter your phone number to receive a dev OTP (or sign in with Phone + Password above).");
        return;
      }
      if (provider === "google") {
        if (!oauthProviders.google) {
          showMessage(
            "Google OAuth isn't configured yet. Add free GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in backend/.env.",
            true
          );
          return;
        }
        window.location.href = `${API_BASE}/api/v1/auth/oauth/google/login`;
        return;
      }
      if (provider === "github") {
        if (!oauthProviders.github) {
          showMessage(
            "GitHub OAuth isn't configured yet. Add free GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET in backend/.env.",
            true
          );
          return;
        }
        window.location.href = `${API_BASE}/api/v1/auth/oauth/github/login`;
      }
    });
  });
});
