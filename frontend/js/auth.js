/* ==========================================================================
   Clario — Login, Sign Up, Phone OTP & OAuth Backend Integration (Pure JS)
   Connected directly to FastAPI /api/v1/auth/* endpoints
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const API = window.ClarioAPI;

  const loginForm = document.getElementById("loginForm");
  const signupForm = document.getElementById("signupForm");
  const authMessage = document.getElementById("authMessage");
  const toggleBtns = document.querySelectorAll(".toggle-password-btn");
  const socialBtns = document.querySelectorAll(".social-pill-btn");

  const phoneOtpModal = document.getElementById("phoneOtpModal");
  const closePhoneModalBtn = document.getElementById("closePhoneModalBtn");
  const phoneRequestForm = document.getElementById("phoneRequestForm");
  const phoneVerifyForm = document.getElementById("phoneVerifyForm");
  const otpPhoneInput = document.getElementById("otpPhoneInput");
  const otpCodeInput = document.getElementById("otpCodeInput");
  const otpNameInput = document.getElementById("otpNameInput");
  const phoneModalMessage = document.getElementById("phoneModalMessage");
  const phoneVerifyMessage = document.getElementById("phoneVerifyMessage");
  const devOtpBanner = document.getElementById("devOtpBanner");
  const backToPhoneBtn = document.getElementById("backToPhoneBtn");
  const sendOtpBtn = document.getElementById("sendOtpBtn");
  const verifyOtpBtn = document.getElementById("verifyOtpBtn");

  let activeOtpPhone = "";
  let oauthProviders = { google: false, github: false, phone_otp: true };

  const setMsg = (el, text, isError = false) => {
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("is-error", isError);
  };

  const showMessage = (text, isError = false) => setMsg(authMessage, text, isError);

  /* ------------------------------------------------------------------------
     0. Check OAuth Callback Error Params & Load Backend OAuth Provider Status
  ------------------------------------------------------------------------ */
  const urlParams = new URLSearchParams(window.location.search);
  const oauthError = urlParams.get("error");
  const oauthProvider = urlParams.get("provider");
  if (oauthError) {
    const providerName = oauthProvider
      ? oauthProvider.charAt(0).toUpperCase() + oauthProvider.slice(1)
      : "OAuth";
    showMessage(`${providerName} sign-in failed (${oauthError.replace(/_/g, " ")}). Please try again.`, true);
  }

  const loadOAuthProviders = async () => {
    if (!API) return;
    try {
      oauthProviders = await API.apiFetch("/auth/oauth/providers", { method: "GET" });
    } catch {
      // Backend may not be started yet; handled cleanly on click
    }
  };
  loadOAuthProviders();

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
     2. Unified Login (Email or Phone + Password -> POST /api/v1/auth/login)
  ------------------------------------------------------------------------ */
  if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const identifier = document.getElementById("loginIdentifier").value.trim();
      const password = document.getElementById("loginPassword").value;
      const submitBtn = loginForm.querySelector('button[type="submit"]');

      if (!identifier) {
        showMessage("Please enter your email or phone number.", true);
        return;
      }

      if (!password) {
        showMessage("Please enter your password.", true);
        return;
      }

      try {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Logging in...";
        }
        showMessage("");

        const authResp = await API.apiFetch("/auth/login", {
          method: "POST",
          body: JSON.stringify({ identifier, password }),
        });

        const savedUser = API.saveAuthSession(authResp);
        showMessage(`Welcome back, ${savedUser?.name || identifier}! Opening dashboard...`);
        setTimeout(() => {
          window.location.href = "home.html";
        }, 500);
      } catch (err) {
        showMessage(err.message || "Login failed. Please check your credentials.", true);
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Log in";
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. Sign Up (POST /api/v1/auth/signup)
  ------------------------------------------------------------------------ */
  if (signupForm) {
    signupForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const fullName = document.getElementById("signupName").value.trim();
      const email = document.getElementById("signupEmail").value.trim();
      const password = document.getElementById("signupPassword").value;
      const confirm = document.getElementById("signupConfirm").value;
      const submitBtn = signupForm.querySelector('button[type="submit"]');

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

      try {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Creating...";
        }
        showMessage("");

        const authResp = await API.apiFetch("/auth/signup", {
          method: "POST",
          body: JSON.stringify({
            full_name: fullName,
            email,
            password,
          }),
        });

        API.saveAuthSession(authResp);
        showMessage("Account created! Opening your dashboard...");
        setTimeout(() => {
          window.location.href = "home.html";
        }, 550);
      } catch (err) {
        showMessage(err.message || "Sign up failed. Please try again.", true);
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Sign up";
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     4. Phone OTP Modal Flow (/auth/phone/otp/request & /auth/phone/otp/verify)
  ------------------------------------------------------------------------ */
  const openPhoneModal = () => {
    if (!phoneOtpModal) return;
    activeOtpPhone = "";
    phoneRequestForm.hidden = false;
    phoneVerifyForm.hidden = true;
    devOtpBanner.hidden = true;
    devOtpBanner.textContent = "";
    setMsg(phoneModalMessage, "");
    setMsg(phoneVerifyMessage, "");
    otpPhoneInput.value = "";
    otpCodeInput.value = "";
    if (otpNameInput && signupForm) {
      otpNameInput.value = document.getElementById("signupName")?.value.trim() || "";
    }
    phoneOtpModal.hidden = false;
    otpPhoneInput.focus();
  };

  const closePhoneModal = () => {
    if (phoneOtpModal) phoneOtpModal.hidden = true;
  };

  if (closePhoneModalBtn) closePhoneModalBtn.addEventListener("click", closePhoneModal);
  if (phoneOtpModal) {
    phoneOtpModal.addEventListener("click", (e) => {
      if (e.target === phoneOtpModal) closePhoneModal();
    });
  }
  if (backToPhoneBtn) {
    backToPhoneBtn.addEventListener("click", () => {
      phoneVerifyForm.hidden = true;
      phoneRequestForm.hidden = false;
      setMsg(phoneVerifyMessage, "");
    });
  }

  if (phoneRequestForm) {
    phoneRequestForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const phone = otpPhoneInput.value.trim();
      if (phone.length < 7) {
        setMsg(phoneModalMessage, "Please enter a valid phone number (e.g., +919876543210).", true);
        return;
      }

      try {
        sendOtpBtn.disabled = true;
        sendOtpBtn.textContent = "Sending...";
        setMsg(phoneModalMessage, "");

        const resp = await API.apiFetch("/auth/phone/otp/request", {
          method: "POST",
          body: JSON.stringify({ phone_number: phone }),
        });

        activeOtpPhone = resp.phone_number || phone;
        phoneRequestForm.hidden = true;
        phoneVerifyForm.hidden = false;

        if (resp.dev_otp) {
          devOtpBanner.hidden = false;
          devOtpBanner.textContent = `Dev OTP Code: ${resp.dev_otp} (valid ${Math.round(
            (resp.expires_in_seconds || 300) / 60
          )} min)`;
          otpCodeInput.value = resp.dev_otp;
        } else {
          devOtpBanner.hidden = false;
          devOtpBanner.textContent =
            "OTP generated! Check your FastAPI server terminal console for the 6-digit code.";
        }
        otpCodeInput.focus();
      } catch (err) {
        setMsg(phoneModalMessage, err.message || "Could not send OTP.", true);
      } finally {
        sendOtpBtn.disabled = false;
        sendOtpBtn.textContent = "Send OTP";
      }
    });
  }

  if (phoneVerifyForm) {
    phoneVerifyForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const code = otpCodeInput.value.trim();
      const fullName = otpNameInput ? otpNameInput.value.trim() : "";

      if (code.length < 4) {
        setMsg(phoneVerifyMessage, "Please enter the OTP code.", true);
        return;
      }

      try {
        verifyOtpBtn.disabled = true;
        verifyOtpBtn.textContent = "Verifying...";
        setMsg(phoneVerifyMessage, "");

        const authResp = await API.apiFetch("/auth/phone/otp/verify", {
          method: "POST",
          body: JSON.stringify({
            phone_number: activeOtpPhone,
            code,
            full_name: fullName || null,
            auto_signup: true,
          }),
        });

        API.saveAuthSession(authResp);
        setMsg(phoneVerifyMessage, "Phone verified! Opening dashboard...");
        setTimeout(() => {
          window.location.href = "home.html";
        }, 500);
      } catch (err) {
        setMsg(phoneVerifyMessage, err.message || "Invalid or expired OTP.", true);
      } finally {
        verifyOtpBtn.disabled = false;
        verifyOtpBtn.textContent = signupForm ? "Verify & Sign up" : "Verify & Log in";
      }
    });
  }

  /* ------------------------------------------------------------------------
     5. Social Auth Buttons (Google OAuth, GitHub OAuth, Phone OTP)
  ------------------------------------------------------------------------ */
  socialBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const provider = (btn.dataset.provider || "").toLowerCase();

      if (provider === "phone") {
        openPhoneModal();
        return;
      }

      if (provider === "google" || provider === "github") {
        // Re-check live provider configuration from backend before redirecting
        try {
          oauthProviders = await API.apiFetch("/auth/oauth/providers", { method: "GET" });
        } catch (err) {
          showMessage(err.message || "Start the FastAPI backend on port 8000 first.", true);
          return;
        }

        if (provider === "google") {
          if (!oauthProviders.google) {
            showMessage(
              "Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in backend/.env.",
              true
            );
            return;
          }
          window.location.href = `${API.API_V1}/auth/oauth/google/login`;
          return;
        }

        if (provider === "github") {
          if (!oauthProviders.github) {
            showMessage(
              "GitHub OAuth is not configured yet. Add GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET in backend/.env.",
              true
            );
            return;
          }
          window.location.href = `${API.API_V1}/auth/oauth/github/login`;
        }
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && phoneOtpModal && !phoneOtpModal.hidden) {
      closePhoneModal();
    }
  });
});
