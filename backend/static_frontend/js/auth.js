/* ==========================================================================
   Clario — Login, Sign Up, Phone OTP & OAuth Backend Integration (Pure JS)
   Instant Per-Field Live Validation + Signup Success -> Login Redirect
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

  /* ------------------------------------------------------------------------
     Validation Helpers (Instant Live Validation)
  ------------------------------------------------------------------------ */
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const PHONE_REGEX = /^\+?\d[\d\s-]{6,18}$/;
  const NAME_ALNUM_REGEX = /^[A-Za-z0-9 ]+$/;

  const isValidEmail = (val) => EMAIL_REGEX.test(val.trim());
  const isPhoneLike = (val) => PHONE_REGEX.test(val.trim());

  const validateStrongPassword = (password) => {
    const missing = [];
    if (password.length < 8) missing.push("8+ chars");
    if (!/[A-Z]/.test(password)) missing.push("1 capital letter");
    if (!/[0-9]/.test(password)) missing.push("1 digit");
    if (!/[^A-Za-z0-9]/.test(password)) missing.push("1 special character");
    if (missing.length > 0) {
      return `Password needs: ${missing.join(", ")}.`;
    }
    return "";
  };

  const setFieldFeedback = (inputEl, errorEl, message, isOk = false) => {
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.classList.toggle("is-ok", isOk && Boolean(message));
    }
    if (inputEl) {
      inputEl.classList.toggle("is-invalid", Boolean(message) && !isOk);
      inputEl.classList.toggle("is-valid", isOk);
    }
  };

  const setMsg = (el, text, isError = false) => {
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("is-error", isError);
  };

  const showMessage = (text, isError = false) => setMsg(authMessage, text, isError);

  /* ------------------------------------------------------------------------
     0. URL Query Feedback (Signup Success Redirect OR OAuth Error)
  ------------------------------------------------------------------------ */
  const urlParams = new URLSearchParams(window.location.search);
  const oauthError = urlParams.get("error");
  const oauthProvider = urlParams.get("provider");
  const registeredFlag = urlParams.get("registered");
  const prefillEmail = urlParams.get("email");
  const rawNext = (urlParams.get("next") || "").trim();
  const safePostLoginUrl =
    /^[a-zA-Z0-9_-]+\.html(\?[a-zA-Z0-9_=&%-]*)?$/.test(rawNext) &&
    !rawNext.startsWith("login.html") &&
    !rawNext.startsWith("signup.html")
      ? rawNext
      : "home.html";

  if (loginForm && registeredFlag === "1") {
    if (prefillEmail) {
      const idInput = document.getElementById("loginIdentifier");
      if (idInput) idInput.value = prefillEmail;
    }
    showMessage("✓ Account created successfully! Please log in with your credentials.", false);
  } else if (oauthError) {
    const providerName = oauthProvider
      ? oauthProvider.charAt(0).toUpperCase() + oauthProvider.slice(1)
      : "OAuth";
    showMessage(
      `${providerName} sign-in failed (${oauthError.replace(/_/g, " ")}). Please try again.`,
      true
    );
  }

  const loadOAuthProviders = async () => {
    if (!API) return;
    try {
      oauthProviders = await API.apiFetch("/auth/oauth/providers", { method: "GET" });
    } catch {
      // Handled cleanly on click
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
     2. LOGIN PAGE — Instant Field Validation + Submit
  ------------------------------------------------------------------------ */
  if (loginForm) {
    const loginIdInput = document.getElementById("loginIdentifier");
    const loginPwdInput = document.getElementById("loginPassword");
    const loginIdErr = document.getElementById("loginIdentifierError");
    const loginPwdErr = document.getElementById("loginPasswordError");

    const checkLoginIdentifier = () => {
      const val = loginIdInput.value.trim();
      if (!val) {
        setFieldFeedback(loginIdInput, loginIdErr, "Please enter a valid email address.", false);
        return false;
      }
      if (!isPhoneLike(val) && !isValidEmail(val)) {
        setFieldFeedback(loginIdInput, loginIdErr, "Please enter a valid email address.", false);
        return false;
      }
      setFieldFeedback(loginIdInput, loginIdErr, "", true);
      return true;
    };

    const checkLoginPassword = () => {
      const val = loginPwdInput.value;
      if (!val) {
        setFieldFeedback(loginPwdInput, loginPwdErr, "Please enter your password.", false);
        return false;
      }
      const err = validateStrongPassword(val);
      if (err) {
        setFieldFeedback(loginPwdInput, loginPwdErr, err, false);
        return false;
      }
      setFieldFeedback(loginPwdInput, loginPwdErr, "✓ Strong password format", true);
      return true;
    };

    loginIdInput.addEventListener("input", checkLoginIdentifier);
    loginIdInput.addEventListener("blur", checkLoginIdentifier);
    loginPwdInput.addEventListener("input", checkLoginPassword);
    loginPwdInput.addEventListener("blur", checkLoginPassword);

    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const okId = checkLoginIdentifier();
      const okPwd = checkLoginPassword();
      if (!okId || !okPwd) {
        showMessage("Please fix the highlighted errors above.", true);
        return;
      }

      const identifier = loginIdInput.value.trim();
      const password = loginPwdInput.value;
      const submitBtn = loginForm.querySelector('button[type="submit"]');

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
        showMessage(`✓ Welcome back, ${savedUser?.name || identifier}! Opening dashboard...`);
        setTimeout(() => {
          window.location.href = safePostLoginUrl;
        }, 450);
      } catch (err) {
        const rawMsg = (err.message || "").toLowerCase();
        if (
          rawMsg.includes("incorrect email") ||
          rawMsg.includes("incorrect phone") ||
          rawMsg.includes("not found")
        ) {
          const msg = "Account not found. Please create an account using 'Sign up free'.";
          setFieldFeedback(loginIdInput, loginIdErr, msg, false);
          showMessage(msg, true);
        } else if (rawMsg.includes("incorrect password")) {
          const msg = "Incorrect password. Please try again.";
          setFieldFeedback(loginPwdInput, loginPwdErr, msg, false);
          showMessage(msg, true);
        } else {
          showMessage(err.message || "Login failed. Please check your credentials.", true);
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Log in";
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     3. SIGN UP PAGE — Instant Field Validation + Success -> Login Redirect
  ------------------------------------------------------------------------ */
  if (signupForm) {
    const nameInput = document.getElementById("signupName");
    const emailInput = document.getElementById("signupEmail");
    const pwdInput = document.getElementById("signupPassword");
    const confirmInput = document.getElementById("signupConfirm");

    const nameErr = document.getElementById("signupNameError");
    const emailErr = document.getElementById("signupEmailError");
    const pwdErr = document.getElementById("signupPasswordError");
    const confirmErr = document.getElementById("signupConfirmError");

    const checkName = () => {
      const val = nameInput.value.trim();
      if (!val) {
        setFieldFeedback(nameInput, nameErr, "Please enter your full name.", false);
        return false;
      }
      if (!NAME_ALNUM_REGEX.test(val)) {
        setFieldFeedback(
          nameInput,
          nameErr,
          "Only letters and numbers allowed (no special characters).",
          false
        );
        return false;
      }
      if (val.length < 2) {
        setFieldFeedback(nameInput, nameErr, "Name must be at least 2 characters.", false);
        return false;
      }
      setFieldFeedback(nameInput, nameErr, "✓ Valid name", true);
      return true;
    };

    const checkEmail = () => {
      const val = emailInput.value.trim();
      if (!val || !isValidEmail(val)) {
        setFieldFeedback(emailInput, emailErr, "Please enter a valid email address.", false);
        return false;
      }
      setFieldFeedback(emailInput, emailErr, "✓ Valid email", true);
      return true;
    };

    const checkPassword = () => {
      const val = pwdInput.value;
      const err = validateStrongPassword(val);
      if (err) {
        setFieldFeedback(pwdInput, pwdErr, err, false);
        if (confirmInput.value) checkConfirm();
        return false;
      }
      setFieldFeedback(pwdInput, pwdErr, "✓ Strong password", true);
      if (confirmInput.value) checkConfirm();
      return true;
    };

    const checkConfirm = () => {
      const val = confirmInput.value;
      if (!val) {
        setFieldFeedback(confirmInput, confirmErr, "Please confirm your password.", false);
        return false;
      }
      if (val !== pwdInput.value) {
        setFieldFeedback(confirmInput, confirmErr, "Passwords do not match.", false);
        return false;
      }
      setFieldFeedback(confirmInput, confirmErr, "✓ Passwords match", true);
      return true;
    };

    nameInput.addEventListener("input", checkName);
    nameInput.addEventListener("blur", checkName);
    emailInput.addEventListener("input", checkEmail);
    emailInput.addEventListener("blur", checkEmail);
    pwdInput.addEventListener("input", checkPassword);
    pwdInput.addEventListener("blur", checkPassword);
    confirmInput.addEventListener("input", checkConfirm);
    confirmInput.addEventListener("blur", checkConfirm);

    signupForm.addEventListener("submit", async (event) => {
      event.preventDefault();

      const okName = checkName();
      const okEmail = checkEmail();
      const okPwd = checkPassword();
      const okConfirm = checkConfirm();

      if (!okName || !okEmail || !okPwd || !okConfirm) {
        showMessage("Please fix the errors highlighted above.", true);
        return;
      }

      const fullName = nameInput.value.trim();
      const email = emailInput.value.trim();
      const password = pwdInput.value;
      const submitBtn = signupForm.querySelector('button[type="submit"]');

      try {
        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.textContent = "Creating...";
        }
        showMessage("");

        await API.apiFetch("/auth/signup?auto_login=false", {
          method: "POST",
          body: JSON.stringify({
            full_name: fullName,
            email,
            password,
          }),
        });

        // Clear any old session so the user signs in fresh on the Login page
        API.clearSession();

        showMessage("✓ Account created successfully! Redirecting to Login...", false);
        const loginUrl = new URL(
          `login.html?registered=1&email=${encodeURIComponent(email)}`,
          window.location.href
        ).href;
        setTimeout(() => {
          window.location.href = loginUrl;
        }, 700);
      } catch (err) {
        showMessage(err.message || "Sign up failed. Please try again.", true);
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
      if (!isPhoneLike(phone)) {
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
            resp.message ||
            "OTP generated. Configure an SMS provider or enable OTP debug mode in deployment settings.";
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

      if (fullName && !NAME_ALNUM_REGEX.test(fullName)) {
        setMsg(phoneVerifyMessage, "Name can only contain letters and numbers.", true);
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
        setMsg(phoneVerifyMessage, "✓ Phone verified! Opening dashboard...");
        setTimeout(() => {
          window.location.href = safePostLoginUrl;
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
        try {
          oauthProviders = await API.apiFetch("/auth/oauth/providers", { method: "GET" });
        } catch (err) {
          showMessage(err.message || "Unable to connect to authentication service. Please refresh and try again.", true);
          return;
        }

        if (provider === "google") {
          if (!oauthProviders.google) {
            showMessage(
              "Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET in your deployment environment variables.",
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
              "GitHub Sign-In is not configured yet. Add GITHUB_CLIENT_ID & GITHUB_CLIENT_SECRET in your deployment environment variables.",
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
