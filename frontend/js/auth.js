/* ==========================================================================
   Clario — Login & Sign Up Page Interactions (Pure JavaScript)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const loginForm = document.getElementById("loginForm");
  const signupForm = document.getElementById("signupForm");
  const authMessage = document.getElementById("authMessage");
  const toggleBtns = document.querySelectorAll(".toggle-password-btn");
  const socialBtns = document.querySelectorAll(".social-pill-btn");

  const showMessage = (text, isError = false) => {
    if (!authMessage) return;
    authMessage.textContent = text;
    authMessage.classList.toggle("is-error", isError);
  };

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
     2. Login Form Submission
  ------------------------------------------------------------------------ */
  if (loginForm) {
    loginForm.addEventListener("submit", (event) => {
      event.preventDefault();

      const identifier = document.getElementById("loginIdentifier").value.trim();
      const password = document.getElementById("loginPassword").value;

      if (!identifier) {
        showMessage("Please enter your login email or username.", true);
        return;
      }

      if (password.length < 4) {
        showMessage("Please enter a valid password.", true);
        return;
      }

      localStorage.setItem(
        "clario_user",
        JSON.stringify({ identifier, loggedInAt: new Date().toISOString() })
      );

      showMessage(`Welcome back, ${identifier}! Ready for your dashboard.`);
    });
  }

  /* ------------------------------------------------------------------------
     3. Sign Up Form Submission
  ------------------------------------------------------------------------ */
  if (signupForm) {
    signupForm.addEventListener("submit", (event) => {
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

      if (password.length < 6) {
        showMessage("Password must be at least 6 characters.", true);
        return;
      }

      if (password !== confirm) {
        showMessage("Passwords do not match.", true);
        return;
      }

      localStorage.setItem(
        "clario_user",
        JSON.stringify({ name: fullName, email, createdAt: new Date().toISOString() })
      );

      showMessage("Account created! Redirecting to login...");
      setTimeout(() => {
        window.location.href = "login.html";
      }, 1100);
    });
  }

  /* ------------------------------------------------------------------------
     4. Social Auth Buttons (Google, GitHub, Phone)
  ------------------------------------------------------------------------ */
  socialBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const provider = btn.dataset.provider || "Provider";
      showMessage(`Continuing with ${provider}... (ready to connect OAuth backend)`);
    });
  });
});
