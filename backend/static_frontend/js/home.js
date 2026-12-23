/* ==========================================================================
   Clario — Home Dashboard Interactive Logic (Live Backend Connected)
   Every action persists to FastAPI + SQLite in real time via ClarioStore.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const Store = window.ClarioStore;
  let meetings = Store.loadMeetings();
  let activeReviewMeetingId = null;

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
    }, 3400);
  };

  /* ------------------------------------------------------------------------
     1. Personalize Greeting from Live Backend /api/v1/auth/me
  ------------------------------------------------------------------------ */
  const welcomeUserName = document.getElementById("welcomeUserName");
  const applyGreetingFromUser = (savedUser) => {
    if (!savedUser || !welcomeUserName) return;
    const rawName = (savedUser.name || savedUser.full_name || savedUser.identifier || "").trim();
    if (!rawName) return;
    const displayName = rawName.includes("@") ? rawName.split("@")[0] : rawName.split(" ")[0];
    const formatted = displayName.charAt(0).toUpperCase() + displayName.slice(1);
    welcomeUserName.textContent = `${formatted}!`;
  };

  try {
    applyGreetingFromUser(JSON.parse(localStorage.getItem("clario_user") || "null"));
  } catch {
    // Keep default greeting
  }

  if (window.ClarioAPI) {
    window.ClarioAPI.syncCurrentUser().then(applyGreetingFromUser);
  }

  /* ------------------------------------------------------------------------
     2. Top Search Bar -> Directs to Meetings Page & Searches There
  ------------------------------------------------------------------------ */
  const topSearchForm = document.getElementById("topSearchForm");
  const topSearchInput = document.getElementById("topSearchInput");

  if (topSearchForm) {
    topSearchForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const query = topSearchInput.value.trim();
      window.location.href = query
        ? `meetings.html?q=${encodeURIComponent(query)}`
        : "meetings.html";
    });
  }

  /* ------------------------------------------------------------------------
     3. Render Recent Meetings Panel (Real-Time SQLite Data)
  ------------------------------------------------------------------------ */
  const recentMeetingsList = document.getElementById("recentMeetingsList");

  const renderRecentMeetings = () => {
    if (!recentMeetingsList) return;
    recentMeetingsList.innerHTML = "";

    const visibleItems = meetings.filter((m) => m.status !== "Upcoming").slice(0, 5);
    if (visibleItems.length === 0) {
      recentMeetingsList.innerHTML =
        '<p style="padding:18px 8px;font-size:0.9rem;color:#222;">No meetings yet. Import a recording or start live recording above!</p>';
      return;
    }

    visibleItems.forEach((mtg) => {
      const row = document.createElement("div");
      row.className = "meeting-row";
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");

      const isCompleted = mtg.status === "Completed";
      const badgeClass = isCompleted ? "is-completed" : "is-pending";

      row.innerHTML = `
        <span class="meeting-avatar" aria-hidden="true">${(mtg.format || "AI").slice(0, 3)}</span>
        <div class="meeting-meta">
          <h3></h3>
          <p></p>
        </div>
        <button type="button" class="status-pill-badge ${badgeClass}">${mtg.status}</button>
      `;

      row.querySelector("h3").textContent = mtg.title;
      row.querySelector("p").textContent = mtg.dateLabel;

      const openRow = () => openReviewModal(mtg.id);
      row.addEventListener("click", openRow);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openRow();
        }
      });

      recentMeetingsList.appendChild(row);
    });
  };

  const refreshMeetingsFromBackend = async () => {
    meetings = await Store.fetchMeetings();
    renderRecentMeetings();
  };

  renderRecentMeetings();
  refreshMeetingsFromBackend();

  /* ------------------------------------------------------------------------
     4. Unified Import Audio/Video + Live Recording Engine
  ------------------------------------------------------------------------ */
  if (window.ClarioCapture) {
    window.ClarioCapture.init({
      onMeetingSaved: refreshMeetingsFromBackend,
      showToast,
    });
  }

  /* ------------------------------------------------------------------------
     5. Recent Meetings Review & Pending Generation Modal
  ------------------------------------------------------------------------ */
  const reviewModalBackdrop = document.getElementById("reviewModalBackdrop");
  const closeReviewModalBtn = document.getElementById("closeReviewModalBtn");
  const reviewModalTitle = document.getElementById("reviewModalTitle");
  const reviewModalMeta = document.getElementById("reviewModalMeta");
  const reviewCompletedView = document.getElementById("reviewCompletedView");
  const reviewPendingView = document.getElementById("reviewPendingView");
  const reviewDocTextarea = document.getElementById("reviewDocTextarea");
  const copyReviewDocBtn = document.getElementById("copyReviewDocBtn");
  const downloadReviewDocBtn = document.getElementById("downloadReviewDocBtn");
  const generatePendingNowBtn = document.getElementById("generatePendingNowBtn");

  const openReviewModal = (meetingId) => {
    const mtg = meetings.find((m) => m.id === meetingId);
    if (!mtg) return;
    activeReviewMeetingId = meetingId;
    reviewModalTitle.textContent = mtg.title;
    reviewModalMeta.textContent = `${mtg.dateLabel} • ${mtg.format || "AI"} • ${mtg.status}`;
    const fullDetailLink = document.getElementById("openFullDetailLink");
    if (fullDetailLink) {
      fullDetailLink.href = `meeting-detail.html?id=${encodeURIComponent(mtg.id)}`;
    }

    if (mtg.status === "Completed") {
      reviewDocTextarea.value = mtg.summaryText || Store.buildPlainTextReport(mtg);
      reviewCompletedView.hidden = false;
      reviewPendingView.hidden = true;
    } else {
      reviewCompletedView.hidden = true;
      reviewPendingView.hidden = false;
    }

    reviewModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  };

  const closeReviewModal = () => {
    reviewModalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
    activeReviewMeetingId = null;
  };

  closeReviewModalBtn?.addEventListener("click", closeReviewModal);
  reviewModalBackdrop?.addEventListener("click", (e) => {
    if (e.target === reviewModalBackdrop) closeReviewModal();
  });

  copyReviewDocBtn?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(reviewDocTextarea.value);
      showToast("Copied meeting text document.");
    } catch {
      showToast("Copy unavailable in this browser context.");
    }
  });

  downloadReviewDocBtn?.addEventListener("click", () => {
    const mtg = meetings.find((m) => m.id === activeReviewMeetingId);
    if (!mtg) return;
    Store.downloadTextFile(mtg.title, reviewDocTextarea.value);
  });

  generatePendingNowBtn?.addEventListener("click", async () => {
    if (!activeReviewMeetingId) return;
    try {
      generatePendingNowBtn.disabled = true;
      generatePendingNowBtn.textContent = "Generating...";
      const updated = await Store.summarizeExistingMeeting(activeReviewMeetingId);
      await refreshMeetingsFromBackend();
      openReviewModal(updated.id);
      showToast(`Generated summary for "${updated.title}" — marked Completed.`);
    } catch (err) {
      showToast(err.message || "Could not generate summary.");
    } finally {
      generatePendingNowBtn.disabled = false;
      generatePendingNowBtn.textContent = "Generate Text Summary Now";
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && reviewModalBackdrop && !reviewModalBackdrop.hidden) {
      closeReviewModal();
    }
  });
});
