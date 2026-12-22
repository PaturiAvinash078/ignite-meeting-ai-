/* ==========================================================================
   Clario — Home Dashboard Interactive Logic (Pure JavaScript)
   Features:
   1. Personalized greeting & Top Search redirect -> meetings.html?q=...
   2. Import Recorded Meeting Modal (Drag/Drop + Format Validation + Local Preview)
   3. Summarization Pipeline (Backend API hook + Frontend Demo Fallback)
   4. Complete Text Document Preview Prompt + Confirm & Save to Meetings
   5. Floating Top Live Recorder (Video Area Snapshot Selection + Audio/Tab + Timer + Start/Pause/Stop)
   6. Recent Meetings List (Completed review + Pending generation + Persistence)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  /* ------------------------------------------------------------------------
     Optional Backend API Base URL (update once backend teammate deploys/runs)
  ------------------------------------------------------------------------ */
  const API_BASE = ""; // e.g. "http://127.0.0.1:8000" when FastAPI backend is connected
  const STORAGE_KEY = "clario_meetings_v1";

  const ALLOWED_EXTENSIONS = [
    "mp3",
    "wav",
    "m4a",
    "ogg",
    "mp4",
    "mov",
    "webm",
    "vtt",
    "srt",
    "txt",
  ];
  const MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB

  const DEFAULT_MEETINGS = [
    {
      id: "mtg-101",
      title: "Project Discussion",
      dateLabel: "Nov 26, 2026 • 10:30 AM",
      format: "MP4",
      status: "Completed",
      summaryText: [
        "CLARIO AI — MEETING SUMMARY REPORT",
        "==================================================",
        "Meeting Title : Project Discussion",
        "Date & Time   : Nov 26, 2026 • 10:30 AM",
        "Source Format : MP4 Recording",
        "Status        : Completed & Verified",
        "",
        "EXECUTIVE SUMMARY",
        "--------------------------------------------------",
        "The team finalized the Clario AI architecture for the 25-hour hackathon.",
        "Frontend development will use pure HTML, CSS, and JavaScript while backend",
        "APIs handle speech-to-text transcription and LLM structured extraction.",
        "",
        "KEY DECISIONS",
        "--------------------------------------------------",
        "1. Ship Home Dashboard, Import Flow, and Floating Live Recorder first.",
        "2. Connect FastAPI backend endpoints via REST JSON with CORS enabled.",
        "",
        "ACTION ITEMS",
        "--------------------------------------------------",
        "- [High]   Abhinash : Complete Home & Meetings UI screens (Due: Nov 27)",
        "- [High]   Backend  : Expose /api/meetings/summarize endpoint (Due: Nov 27)",
        "- [Medium] Team     : Prepare 3-minute live demo script (Due: Nov 28)",
      ].join("\n"),
    },
    {
      id: "mtg-102",
      title: "Team Sync",
      dateLabel: "Nov 24, 2026 • 11:00 AM",
      format: "MP3",
      status: "Completed",
      summaryText: [
        "CLARIO AI — MEETING SUMMARY REPORT",
        "==================================================",
        "Meeting Title : Team Sync",
        "Date & Time   : Nov 24, 2026 • 11:00 AM",
        "Source Format : MP3 Audio",
        "Status        : Completed & Verified",
        "",
        "EXECUTIVE SUMMARY",
        "--------------------------------------------------",
        "Reviewed intro screen typography, Help Center knowledge base, and login/signup",
        "screen alignment. Confirmed GitHub branch strategy for parallel team work.",
        "",
        "KEY DECISIONS",
        "--------------------------------------------------",
        "1. Keep monochrome black & silver-gray visual design consistent across all pages.",
        "2. Push feature updates to separate branches before merging into main.",
        "",
        "ACTION ITEMS",
        "--------------------------------------------------",
        "- [High]   Design   : Finalize Dashboard & Tasks screen mockups",
        "- [Medium] QA       : Verify mobile responsiveness and search flow",
      ].join("\n"),
    },
    {
      id: "mtg-103",
      title: "Quarterly Review",
      dateLabel: "Nov 20, 2026 • 03:00 PM",
      format: "WAV",
      status: "Pending",
      summaryText: "",
    },
  ];

  /* ------------------------------------------------------------------------
     State Helpers
  ------------------------------------------------------------------------ */
  const loadMeetings = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_MEETINGS));
        return [...DEFAULT_MEETINGS];
      }
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : [...DEFAULT_MEETINGS];
    } catch {
      return [...DEFAULT_MEETINGS];
    }
  };

  const saveMeetings = (meetings) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(meetings));
  };

  let meetings = loadMeetings();
  let selectedFile = null;
  let localObjectUrl = null;
  let pendingDraftMeeting = null;
  let activeReviewMeetingId = null;

  /* ------------------------------------------------------------------------
     Toast Notification Helper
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
    }, 3200);
  };

  /* ------------------------------------------------------------------------
     1. Personalize Greeting from Logged-In User (Defaults to Abhinash!)
  ------------------------------------------------------------------------ */
  const welcomeUserName = document.getElementById("welcomeUserName");
  try {
    const savedUser = JSON.parse(localStorage.getItem("clario_user") || "null");
    if (savedUser) {
      const rawName = (savedUser.name || savedUser.identifier || "").trim();
      if (rawName) {
        const displayName = rawName.includes("@") ? rawName.split("@")[0] : rawName.split(" ")[0];
        const formatted = displayName.charAt(0).toUpperCase() + displayName.slice(1);
        welcomeUserName.textContent = `${formatted}!`;
      }
    }
  } catch {
    // Keep default "Abhinash!"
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
      const targetUrl = query
        ? `meetings.html?q=${encodeURIComponent(query)}`
        : "meetings.html";
      window.location.href = targetUrl;
    });
  }

  // Coming soon sidebar items feedback
  document.querySelectorAll("[data-coming-soon]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      showToast(`${link.dataset.comingSoon} screen is ready to be developed next!`);
    });
  });

  /* ------------------------------------------------------------------------
     3. Render Recent Meetings Panel (Completed & Pending)
  ------------------------------------------------------------------------ */
  const recentMeetingsList = document.getElementById("recentMeetingsList");

  const formatCurrentDateLabel = () => {
    const now = new Date();
    const datePart = now.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const timePart = now.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${datePart} • ${timePart}`;
  };

  const renderRecentMeetings = () => {
    if (!recentMeetingsList) return;
    recentMeetingsList.innerHTML = "";

    const visibleItems = meetings.slice(0, 5);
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

  renderRecentMeetings();

  /* ------------------------------------------------------------------------
     4. Text Document Generator (Calls Backend API if configured, else Demo)
  ------------------------------------------------------------------------ */
  const generateMeetingTextDocument = async ({ title, fileName, fileFormat, durationLabel }) => {
    // Hook for Backend Integration:
    // When backend FastAPI is live, set API_BASE = "http://127.0.0.1:8000"
    if (API_BASE && selectedFile) {
      try {
        const formData = new FormData();
        formData.append("file", selectedFile);
        formData.append("title", title);
        const response = await fetch(`${API_BASE}/api/meetings/summarize`, {
          method: "POST",
          body: formData,
        });
        if (response.ok) {
          const data = await response.json();
          if (data.summary_text) return data.summary_text;
        }
      } catch {
        // Fallback cleanly to frontend demo output below
      }
    }

    const nowLabel = formatCurrentDateLabel();
    return [
      "CLARIO AI — GENERATED MEETING TEXT DOCUMENT",
      "==================================================",
      `Meeting Title : ${title}`,
      `Generated On  : ${nowLabel}`,
      `Source File   : ${fileName} (${fileFormat})`,
      durationLabel ? `Duration      : ${durationLabel}` : "Source Type   : Uploaded Recording",
      "",
      "1. EXECUTIVE SUMMARY",
      "--------------------------------------------------",
      `Clario AI processed "${title}" and extracted key discussion points,`,
      "confirmed decisions, and clear next steps for your team.",
      "(Frontend preview mode active — connect FastAPI + AI backend for live",
      "speech-to-text transcription and speaker diarization.)",
      "",
      "2. KEY DISCUSSION HIGHLIGHTS",
      "--------------------------------------------------",
      "- [00:15] Reviewed primary objectives and current milestone status.",
      "- [01:40] Identified open blockers and aligned on delivery priorities.",
      "- [03:05] Assigned ownership and target completion timelines.",
      "",
      "3. KEY DECISIONS MADE",
      "--------------------------------------------------",
      "- Confirmed final scope and next review checkpoint.",
      "- Agreed to track all follow-up deliverables inside Clario Tasks.",
      "",
      "4. EXTRACTED ACTION ITEMS",
      "--------------------------------------------------",
      "- [High]   Verify meeting notes and share summary with stakeholders.",
      "- [Medium] Review task deadlines and update progress status.",
      "- [Low]    Schedule follow-up sync for remaining open questions.",
    ].join("\n");
  };

  const downloadTextFile = (title, text) => {
    const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "meeting-summary";
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  /* ------------------------------------------------------------------------
     5. Import Recorded Meeting Modal + Summarization + Preview & Save
  ------------------------------------------------------------------------ */
  const importModalBackdrop = document.getElementById("importModalBackdrop");
  const openImportModalBtn = document.getElementById("openImportModalBtn");
  const closeImportModalBtn = document.getElementById("closeImportModalBtn");
  const importModalTitle = document.getElementById("importModalTitle");
  const importModalSubtitle = document.getElementById("importModalSubtitle");

  const uploadStep = document.getElementById("uploadStep");
  const processingStep = document.getElementById("processingStep");
  const previewStep = document.getElementById("previewStep");

  const fileDropzone = document.getElementById("fileDropzone");
  const meetingFileInput = document.getElementById("meetingFileInput");
  const browseFileBtn = document.getElementById("browseFileBtn");
  const uploadErrorMsg = document.getElementById("uploadErrorMsg");
  const selectedFileCard = document.getElementById("selectedFileCard");
  const selectedFileName = document.getElementById("selectedFileName");
  const selectedFileMeta = document.getElementById("selectedFileMeta");
  const meetingTitleInput = document.getElementById("meetingTitleInput");
  const localMediaPreviewWrap = document.getElementById("localMediaPreviewWrap");
  const clearFileBtn = document.getElementById("clearFileBtn");
  const savePendingBtn = document.getElementById("savePendingBtn");
  const startSummarizeBtn = document.getElementById("startSummarizeBtn");

  const procStep1 = document.getElementById("procStep1");
  const procStep2 = document.getElementById("procStep2");
  const procStep3 = document.getElementById("procStep3");

  const toggleFullDocBtn = document.getElementById("toggleFullDocBtn");
  const fullDocContainer = document.getElementById("fullDocContainer");
  const generatedDocTextarea = document.getElementById("generatedDocTextarea");
  const copyGeneratedDocBtn = document.getElementById("copyGeneratedDocBtn");
  const downloadGeneratedDocBtn = document.getElementById("downloadGeneratedDocBtn");
  const confirmSaveMeetingBtn = document.getElementById("confirmSaveMeetingBtn");

  const showImportStep = (stepName) => {
    uploadStep.hidden = stepName !== "upload";
    processingStep.hidden = stepName !== "processing";
    previewStep.hidden = stepName !== "preview";
  };

  const resetImportModal = () => {
    selectedFile = null;
    pendingDraftMeeting = null;
    uploadErrorMsg.textContent = "";
    meetingFileInput.value = "";
    selectedFileCard.hidden = true;
    fileDropzone.hidden = false;
    fullDocContainer.hidden = true;
    toggleFullDocBtn.textContent = "Preview Complete Text Document";
    localMediaPreviewWrap.innerHTML = "";
    if (localObjectUrl) {
      URL.revokeObjectURL(localObjectUrl);
      localObjectUrl = null;
    }
    importModalTitle.textContent = "Import Recorded Meeting";
    importModalSubtitle.textContent =
      "Drag and drop an audio or video file or select one from your device.";
    showImportStep("upload");
  };

  const openImportModal = () => {
    resetImportModal();
    importModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  };

  const closeImportModal = () => {
    importModalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
  };

  openImportModalBtn.addEventListener("click", openImportModal);
  closeImportModalBtn.addEventListener("click", closeImportModal);
  importModalBackdrop.addEventListener("click", (e) => {
    if (e.target === importModalBackdrop) closeImportModal();
  });

  const formatBytes = (bytes) => {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleSelectedFile = (file, defaultTitle = "") => {
    uploadErrorMsg.textContent = "";
    if (!file) return;

    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      uploadErrorMsg.textContent = `Unsupported format (.${ext}). Allowed: ${ALLOWED_EXTENSIONS.join(", ").toUpperCase()}.`;
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      uploadErrorMsg.textContent = "File exceeds the 200 MB limit. Please upload a smaller recording.";
      return;
    }

    selectedFile = file;
    selectedFileName.textContent = file.name;
    selectedFileMeta.textContent = `${formatBytes(file.size)} • ${ext.toUpperCase()}`;
    meetingTitleInput.value =
      defaultTitle || file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ");

    // Local audio/video preview player
    localMediaPreviewWrap.innerHTML = "";
    if (localObjectUrl) URL.revokeObjectURL(localObjectUrl);

    if (file.type.startsWith("video/") || ["mp4", "mov", "webm"].includes(ext)) {
      localObjectUrl = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.className = "media-preview-player";
      video.controls = true;
      video.src = localObjectUrl;
      localMediaPreviewWrap.appendChild(video);
    } else if (file.type.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg"].includes(ext)) {
      localObjectUrl = URL.createObjectURL(file);
      const audio = document.createElement("audio");
      audio.style.width = "100%";
      audio.controls = true;
      audio.src = localObjectUrl;
      localMediaPreviewWrap.appendChild(audio);
    }

    fileDropzone.hidden = true;
    selectedFileCard.hidden = false;
  };

  browseFileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    meetingFileInput.click();
  });

  fileDropzone.addEventListener("click", () => meetingFileInput.click());
  fileDropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      meetingFileInput.click();
    }
  });

  meetingFileInput.addEventListener("change", () => {
    if (meetingFileInput.files && meetingFileInput.files[0]) {
      handleSelectedFile(meetingFileInput.files[0]);
    }
  });

  ["dragenter", "dragover"].forEach((evt) => {
    fileDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      fileDropzone.classList.add("is-dragover");
    });
  });

  ["dragleave", "drop"].forEach((evt) => {
    fileDropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      fileDropzone.classList.remove("is-dragover");
    });
  });

  fileDropzone.addEventListener("drop", (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleSelectedFile(file);
  });

  clearFileBtn.addEventListener("click", resetImportModal);

  // Save directly as Pending (for later summarization)
  savePendingBtn.addEventListener("click", () => {
    if (!selectedFile) return;
    const ext = (selectedFile.name.split(".").pop() || "FILE").toUpperCase();
    const title = meetingTitleInput.value.trim() || selectedFile.name;

    meetings.unshift({
      id: `mtg-${Date.now()}`,
      title,
      dateLabel: formatCurrentDateLabel(),
      format: ext,
      status: "Pending",
      summaryText: "",
    });
    saveMeetings(meetings);
    renderRecentMeetings();
    closeImportModal();
    showToast(`Saved "${title}" as Pending in Recent Meetings.`);
  });

  // Run Summarization Workflow -> Preview Prompt -> Confirm & Save
  const runSummarizationFlow = async ({ title, fileName, fileFormat, durationLabel = "" }) => {
    importModalTitle.textContent = "Summarizing Meeting";
    importModalSubtitle.textContent = `Processing "${title}" into a complete text document...`;
    showImportStep("processing");

    [procStep1, procStep2, procStep3].forEach((el) => {
      el.classList.remove("is-active", "is-done");
    });

    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    procStep1.classList.add("is-active");
    await wait(550);
    procStep1.classList.remove("is-active");
    procStep1.classList.add("is-done");

    procStep2.classList.add("is-active");
    await wait(700);
    procStep2.classList.remove("is-active");
    procStep2.classList.add("is-done");

    procStep3.classList.add("is-active");
    const generatedText = await generateMeetingTextDocument({
      title,
      fileName,
      fileFormat,
      durationLabel,
    });
    await wait(550);
    procStep3.classList.remove("is-active");
    procStep3.classList.add("is-done");

    pendingDraftMeeting = {
      id: `mtg-${Date.now()}`,
      title,
      dateLabel: formatCurrentDateLabel(),
      format: fileFormat,
      status: "Completed",
      summaryText: generatedText,
    };

    generatedDocTextarea.value = generatedText;
    fullDocContainer.hidden = true;
    toggleFullDocBtn.textContent = "Preview Complete Text Document";

    importModalTitle.textContent = "Summary Generated";
    importModalSubtitle.textContent =
      "Preview the complete text document and confirm to save it to Meetings.";
    showImportStep("preview");
  };

  startSummarizeBtn.addEventListener("click", () => {
    if (!selectedFile) return;
    const ext = (selectedFile.name.split(".").pop() || "FILE").toUpperCase();
    const title = meetingTitleInput.value.trim() || selectedFile.name;
    runSummarizationFlow({
      title,
      fileName: selectedFile.name,
      fileFormat: ext,
    });
  });

  toggleFullDocBtn.addEventListener("click", () => {
    const isHidden = fullDocContainer.hidden;
    fullDocContainer.hidden = !isHidden;
    toggleFullDocBtn.textContent = isHidden
      ? "Hide Text Preview"
      : "Preview Complete Text Document";
  });

  copyGeneratedDocBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(generatedDocTextarea.value);
      showToast("Copied complete text document to clipboard.");
    } catch {
      showToast("Select and copy the text from the preview box.");
    }
  });

  downloadGeneratedDocBtn.addEventListener("click", () => {
    if (!pendingDraftMeeting) return;
    downloadTextFile(pendingDraftMeeting.title, generatedDocTextarea.value);
  });

  confirmSaveMeetingBtn.addEventListener("click", () => {
    if (!pendingDraftMeeting) return;
    pendingDraftMeeting.summaryText = generatedDocTextarea.value;
    meetings.unshift(pendingDraftMeeting);
    saveMeetings(meetings);
    renderRecentMeetings();
    const savedTitle = pendingDraftMeeting.title;
    closeImportModal();
    showToast(`Confirmed & saved "${savedTitle}" to Meetings.`);
  });

  /* ------------------------------------------------------------------------
     6. Recent Meetings Review & Pending Generation Modal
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
      reviewDocTextarea.value = mtg.summaryText || "No text summary available.";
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

  closeReviewModalBtn.addEventListener("click", closeReviewModal);
  reviewModalBackdrop.addEventListener("click", (e) => {
    if (e.target === reviewModalBackdrop) closeReviewModal();
  });

  copyReviewDocBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(reviewDocTextarea.value);
      showToast("Copied meeting text document.");
    } catch {
      showToast("Copy unavailable in this browser context.");
    }
  });

  downloadReviewDocBtn.addEventListener("click", () => {
    const mtg = meetings.find((m) => m.id === activeReviewMeetingId);
    if (!mtg) return;
    downloadTextFile(mtg.title, reviewDocTextarea.value);
  });

  generatePendingNowBtn.addEventListener("click", async () => {
    const mtg = meetings.find((m) => m.id === activeReviewMeetingId);
    if (!mtg) return;

    generatePendingNowBtn.disabled = true;
    generatePendingNowBtn.textContent = "Generating...";

    const generated = await generateMeetingTextDocument({
      title: mtg.title,
      fileName: `${mtg.title.toLowerCase().replace(/\s+/g, "-")}.${(mtg.format || "wav").toLowerCase()}`,
      fileFormat: mtg.format || "WAV",
    });

    mtg.status = "Completed";
    mtg.summaryText = generated;
    saveMeetings(meetings);
    renderRecentMeetings();

    generatePendingNowBtn.disabled = false;
    generatePendingNowBtn.textContent = "Generate Text Summary Now";
    openReviewModal(mtg.id);
    showToast(`Generated summary for "${mtg.title}" — marked Completed.`);
  });

  /* ------------------------------------------------------------------------
     7. Top Floating Live Recorder (Snapshot Area Selection + Audio/Tab + Timer)
  ------------------------------------------------------------------------ */
  const openLiveRecorderBtn = document.getElementById("openLiveRecorderBtn");
  const floatingRecorder = document.getElementById("floatingRecorder");
  const recModeBtns = document.querySelectorAll(".rec-mode-btn");
  const recSourceSelect = document.getElementById("recSourceSelect");
  const selectAreaBtn = document.getElementById("selectAreaBtn");
  const recTimerDisplay = document.getElementById("recTimerDisplay");
  const recStartBtn = document.getElementById("recStartBtn");
  const recPauseBtn = document.getElementById("recPauseBtn");
  const recStopBtn = document.getElementById("recStopBtn");
  const recCloseBtn = document.getElementById("recCloseBtn");
  const recStatusText = document.getElementById("recStatusText");
  const recAreaBadge = document.getElementById("recAreaBadge");

  const areaSelectOverlay = document.getElementById("areaSelectOverlay");
  const areaSelectBox = document.getElementById("areaSelectBox");
  const areaSelectDims = document.getElementById("areaSelectDims");

  let recMode = "video"; // "video" | "audio"
  let selectedAreaRect = null;
  let mediaStream = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let timerInterval = null;
  let elapsedSeconds = 0;

  const formatTimer = (totalSecs) => {
    const hrs = String(Math.floor(totalSecs / 3600)).padStart(2, "0");
    const mins = String(Math.floor((totalSecs % 3600) / 60)).padStart(2, "0");
    const secs = String(totalSecs % 60).padStart(2, "0");
    return `${hrs}:${mins}:${secs}`;
  };

  const startTimer = () => {
    clearInterval(timerInterval);
    timerInterval = setInterval(() => {
      elapsedSeconds += 1;
      recTimerDisplay.textContent = formatTimer(elapsedSeconds);
    }, 1000);
  };

  const stopTimer = () => {
    clearInterval(timerInterval);
    timerInterval = null;
  };

  const stopActiveStreams = () => {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
  };

  const resetRecorderUI = () => {
    stopTimer();
    stopActiveStreams();
    mediaRecorder = null;
    recordedChunks = [];
    elapsedSeconds = 0;
    recTimerDisplay.textContent = "00:00:00";
    floatingRecorder.classList.remove("is-recording", "is-paused");
    recStartBtn.disabled = false;
    recPauseBtn.disabled = true;
    recPauseBtn.textContent = "Pause";
    recStopBtn.disabled = true;
    recStatusText.textContent =
      recMode === "video"
        ? "Select an area or choose a meeting window/tab, then click Start."
        : "Pick your meeting platform/tab or Microphone, then click Start.";
  };

  openLiveRecorderBtn.addEventListener("click", () => {
    floatingRecorder.hidden = false;
    resetRecorderUI();
  });

  recCloseBtn.addEventListener("click", () => {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.onstop = null;
      mediaRecorder.stop();
    }
    resetRecorderUI();
    floatingRecorder.hidden = true;
  });

  recModeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (mediaRecorder && mediaRecorder.state !== "inactive") return;
      recMode = btn.dataset.recMode;
      recModeBtns.forEach((b) => b.classList.toggle("active", b === btn));
      selectAreaBtn.hidden = recMode !== "video";
      recAreaBadge.textContent =
        recMode === "video"
          ? selectedAreaRect
            ? `Area: ${selectedAreaRect.width}×${selectedAreaRect.height}px`
            : "Area: Full Capture"
          : `Audio: ${recSourceSelect.value}`;
      recStatusText.textContent =
        recMode === "video"
          ? "Snapshot-style video mode: click Select Area or Start to capture a window/tab."
          : "Audio mode: choose a meeting tab/platform or Microphone, then click Start.";
    });
  });

  recSourceSelect.addEventListener("change", () => {
    if (recMode === "audio") {
      recAreaBadge.textContent = `Audio: ${recSourceSelect.value}`;
    }
  });

  /* Snapshot-Style Area Drag Selection */
  let isDraggingArea = false;
  let dragStartX = 0;
  let dragStartY = 0;

  selectAreaBtn.addEventListener("click", () => {
    areaSelectOverlay.hidden = false;
    areaSelectBox.hidden = true;
  });

  areaSelectOverlay.addEventListener("mousedown", (e) => {
    isDraggingArea = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    areaSelectBox.hidden = false;
    areaSelectBox.style.left = `${dragStartX}px`;
    areaSelectBox.style.top = `${dragStartY}px`;
    areaSelectBox.style.width = "0px";
    areaSelectBox.style.height = "0px";
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDraggingArea) return;
    const x = Math.min(dragStartX, e.clientX);
    const y = Math.min(dragStartY, e.clientY);
    const w = Math.abs(e.clientX - dragStartX);
    const h = Math.abs(e.clientY - dragStartY);
    areaSelectBox.style.left = `${x}px`;
    areaSelectBox.style.top = `${y}px`;
    areaSelectBox.style.width = `${w}px`;
    areaSelectBox.style.height = `${h}px`;
    areaSelectDims.textContent = `${w} × ${h} px`;
  });

  window.addEventListener("mouseup", (e) => {
    if (!isDraggingArea) return;
    isDraggingArea = false;
    const w = Math.abs(e.clientX - dragStartX);
    const h = Math.abs(e.clientY - dragStartY);
    areaSelectOverlay.hidden = true;

    if (w >= 40 && h >= 40) {
      selectedAreaRect = {
        x: Math.min(dragStartX, e.clientX),
        y: Math.min(dragStartY, e.clientY),
        width: w,
        height: h,
      };
      recAreaBadge.textContent = `Area: ${w}×${h}px`;
      recStatusText.textContent = `Selected capture region (${w}×${h}px). Click Start to record.`;
    }
  });

  /* Start / Pause / Stop Real Browser MediaRecorder */
  recStartBtn.addEventListener("click", async () => {
    try {
      const sourceLabel = recSourceSelect.value;
      recordedChunks = [];

      if (recMode === "audio" && sourceLabel === "Microphone Only") {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else if (recMode === "audio") {
        // Tab / Platform audio capture via browser picker (falls back to mic if no tab audio)
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        const audioTracks = displayStream.getAudioTracks();
        displayStream.getVideoTracks().forEach((t) => t.stop());

        if (audioTracks.length > 0) {
          mediaStream = new MediaStream(audioTracks);
        } else {
          recStatusText.textContent = "No tab audio shared — switched to Microphone capture.";
          mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }
      } else {
        // Video + Audio screen/tab/window capture
        mediaStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
      }

      const mimeType =
        recMode === "audio"
          ? MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : ""
          : MediaRecorder.isTypeSupported("video/webm")
            ? "video/webm"
            : "";

      mediaRecorder = mimeType
        ? new MediaRecorder(mediaStream, { mimeType })
        : new MediaRecorder(mediaStream);

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedChunks.push(event.data);
        }
      };

      mediaRecorder.onstop = () => {
        const finalDuration = formatTimer(elapsedSeconds);
        const blobType = recMode === "audio" ? "audio/webm" : "video/webm";
        const ext = "webm";
        const blob = new Blob(recordedChunks, { type: blobType });
        const recordedTitle = `Live ${recSourceSelect.value} Recording`;
        const file = new File([blob], `live-recording-${Date.now()}.${ext}`, { type: blobType });

        resetRecorderUI();
        floatingRecorder.hidden = true;

        // Open the Import/Summary modal directly with the captured recording ready
        openImportModal();
        handleSelectedFile(file, recordedTitle);
        showToast(`Captured ${finalDuration} recording — click Start Summarizing to generate text.`);
      };

      // Handle user stopping share from browser native stop bar
      mediaStream.getTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (mediaRecorder && mediaRecorder.state !== "inactive") {
            mediaRecorder.stop();
          }
        });
      });

      mediaRecorder.start(500);
      elapsedSeconds = 0;
      recTimerDisplay.textContent = "00:00:00";
      startTimer();

      floatingRecorder.classList.add("is-recording");
      floatingRecorder.classList.remove("is-paused");
      recStartBtn.disabled = true;
      recPauseBtn.disabled = false;
      recPauseBtn.textContent = "Pause";
      recStopBtn.disabled = false;
      recStatusText.textContent = `Recording live (${recMode.toUpperCase()} • ${sourceLabel})...`;
    } catch (err) {
      resetRecorderUI();
      recStatusText.textContent =
        err?.name === "NotAllowedError"
          ? "Recording permission was cancelled or denied. Allow mic/screen access to record."
          : "Unable to start recording in this browser. Check microphone/screen permissions.";
    }
  });

  recPauseBtn.addEventListener("click", () => {
    if (!mediaRecorder) return;

    if (mediaRecorder.state === "recording") {
      mediaRecorder.pause();
      stopTimer();
      floatingRecorder.classList.remove("is-recording");
      floatingRecorder.classList.add("is-paused");
      recPauseBtn.textContent = "Resume";
      recStatusText.textContent = "Recording paused. Click Resume to continue or Stop to finish.";
    } else if (mediaRecorder.state === "paused") {
      mediaRecorder.resume();
      startTimer();
      floatingRecorder.classList.add("is-recording");
      floatingRecorder.classList.remove("is-paused");
      recPauseBtn.textContent = "Pause";
      recStatusText.textContent = "Recording resumed...";
    }
  });

  recStopBtn.addEventListener("click", () => {
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
  });

  /* Global Escape Handler */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!areaSelectOverlay.hidden) {
      areaSelectOverlay.hidden = true;
      isDraggingArea = false;
    } else if (!importModalBackdrop.hidden) {
      closeImportModal();
    } else if (!reviewModalBackdrop.hidden) {
      closeReviewModal();
    }
  });
});
