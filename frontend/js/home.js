/* ==========================================================================
   Clario — Home Dashboard Interactive Logic (Live Backend Connected)
   Every action persists to FastAPI + SQLite in real time via ClarioStore.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const Store = window.ClarioStore;
  let meetings = Store.loadMeetings();
  let selectedFile = null;
  let selectedSourceType = "Uploaded";
  let selectedDurationLabel = "12:30";
  let selectedDurationSeconds = 750;
  let localObjectUrl = null;
  let pendingDraftMeeting = null;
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
    }, 3200);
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
    // Keep default "Abhinash!"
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
     4. Import Recorded Meeting Modal -> Backend Upload -> Preview -> Confirm Save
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
    selectedSourceType = "Uploaded";
    selectedDurationLabel = "12:30";
    selectedDurationSeconds = 750;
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

  const formatBytes = (bytes) =>
    bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  const handleSelectedFile = (
    file,
    defaultTitle = "",
    sourceType = "Uploaded",
    durationLabel = "",
    durationSeconds = 0
  ) => {
    uploadErrorMsg.textContent = "";
    if (!file) return;

    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!Store.ALLOWED_EXTENSIONS.includes(ext)) {
      uploadErrorMsg.textContent = `Unsupported format (.${ext}). Allowed: ${Store.ALLOWED_EXTENSIONS.join(", ").toUpperCase()}.`;
      return;
    }
    if (file.size > Store.MAX_FILE_BYTES) {
      uploadErrorMsg.textContent = "File exceeds the 200 MB limit.";
      return;
    }

    selectedFile = file;
    selectedSourceType = sourceType;
    selectedDurationLabel = durationLabel || "12:30";
    selectedDurationSeconds = durationSeconds || 750;

    selectedFileName.textContent = file.name;
    selectedFileMeta.textContent = `${formatBytes(file.size)} • ${ext.toUpperCase()}`;
    meetingTitleInput.value =
      defaultTitle || file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ");

    localMediaPreviewWrap.innerHTML = "";
    if (localObjectUrl) URL.revokeObjectURL(localObjectUrl);

    const captureRealDuration = (mediaEl) => {
      mediaEl.addEventListener("loadedmetadata", () => {
        if (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
          const secs = Math.round(mediaEl.duration);
          selectedDurationSeconds = secs;
          const m = String(Math.floor(secs / 60)).padStart(2, "0");
          const s = String(secs % 60).padStart(2, "0");
          selectedDurationLabel = `${m}:${s}`;
        }
      });
    };

    if (file.type.startsWith("video/") || ["mp4", "mov", "webm"].includes(ext)) {
      localObjectUrl = URL.createObjectURL(file);
      const video = document.createElement("video");
      video.className = "media-preview-player";
      video.controls = true;
      video.src = localObjectUrl;
      captureRealDuration(video);
      localMediaPreviewWrap.appendChild(video);
    } else if (file.type.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg"].includes(ext)) {
      localObjectUrl = URL.createObjectURL(file);
      const audio = document.createElement("audio");
      audio.style.width = "100%";
      audio.controls = true;
      audio.src = localObjectUrl;
      captureRealDuration(audio);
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
    if (meetingFileInput.files?.[0]) handleSelectedFile(meetingFileInput.files[0]);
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

  // Save directly as Pending to SQLite backend
  savePendingBtn.addEventListener("click", async () => {
    if (!selectedFile) return;
    const title = meetingTitleInput.value.trim() || selectedFile.name;
    try {
      savePendingBtn.disabled = true;
      await Store.uploadPendingFile({
        file: selectedFile,
        title,
        sourceType: selectedSourceType,
      });
      await refreshMeetingsFromBackend();
      closeImportModal();
      showToast(`Saved "${title}" as Pending in database.`);
    } catch (err) {
      uploadErrorMsg.textContent = err.message || "Could not upload pending file.";
    } finally {
      savePendingBtn.disabled = false;
    }
  });

  // Upload & Run Real Backend AI/NLP Summarization -> Preview -> Confirm & Save
  startSummarizeBtn.addEventListener("click", async () => {
    if (!selectedFile) return;
    const title = meetingTitleInput.value.trim() || selectedFile.name;

    importModalTitle.textContent = "Summarizing Meeting";
    importModalSubtitle.textContent = `Uploading & processing "${title}" on Clario backend...`;
    showImportStep("processing");
    [procStep1, procStep2, procStep3].forEach((el) => el.classList.remove("is-active", "is-done"));

    try {
      procStep1.classList.add("is-active");
      await new Promise((r) => setTimeout(r, 250));
      procStep1.classList.replace("is-active", "is-done");
      procStep2.classList.add("is-active");

      const preview = await Store.previewSummarizeFile({
        file: selectedFile,
        title,
        sourceType: selectedSourceType,
        duration: selectedDurationLabel,
        durationSeconds: selectedDurationSeconds,
      });

      procStep2.classList.replace("is-active", "is-done");
      procStep3.classList.add("is-active");
      await new Promise((r) => setTimeout(r, 250));
      procStep3.classList.replace("is-active", "is-done");

      pendingDraftMeeting = preview;
      generatedDocTextarea.value = preview.summaryText;
      fullDocContainer.hidden = true;
      toggleFullDocBtn.textContent = "Preview Complete Text Document";

      importModalTitle.textContent = "Summary Generated";
      importModalSubtitle.textContent =
        "Preview the complete text document and confirm to save it to Meetings.";
      showImportStep("preview");
    } catch (err) {
      showImportStep("upload");
      uploadErrorMsg.textContent = err.message || "Failed to summarize meeting on backend.";
    }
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
    Store.downloadTextFile(pendingDraftMeeting.title, generatedDocTextarea.value);
  });

  confirmSaveMeetingBtn.addEventListener("click", async () => {
    if (!pendingDraftMeeting) return;
    try {
      confirmSaveMeetingBtn.disabled = true;
      pendingDraftMeeting.summaryText = generatedDocTextarea.value;
      const saved = await Store.createMeeting(pendingDraftMeeting);
      await refreshMeetingsFromBackend();
      closeImportModal();
      showToast(`Confirmed & saved "${saved.title}" to Meetings.`);
    } catch (err) {
      showToast(err.message || "Could not save meeting.");
    } finally {
      confirmSaveMeetingBtn.disabled = false;
    }
  });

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
    Store.downloadTextFile(mtg.title, reviewDocTextarea.value);
  });

  generatePendingNowBtn.addEventListener("click", async () => {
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

  /* ------------------------------------------------------------------------
     6. Top Floating Live Recorder (Snapshot Area Selection + Audio/Tab + Timer)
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

  let recMode = "video";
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

  const stopTimer = () => {
    clearInterval(timerInterval);
    timerInterval = null;
  };
  const startTimer = () => {
    stopTimer();
    timerInterval = setInterval(() => {
      elapsedSeconds += 1;
      recTimerDisplay.textContent = formatTimer(elapsedSeconds);
    }, 1000);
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
    });
  });

  recSourceSelect.addEventListener("change", () => {
    if (recMode === "audio") recAreaBadge.textContent = `Audio: ${recSourceSelect.value}`;
  });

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
      selectedAreaRect = { width: w, height: h };
      recAreaBadge.textContent = `Area: ${w}×${h}px`;
      recStatusText.textContent = `Selected capture region (${w}×${h}px). Click Start to record.`;
    }
  });

  recStartBtn.addEventListener("click", async () => {
    try {
      const sourceLabel = recSourceSelect.value;
      recordedChunks = [];

      if (recMode === "audio" && sourceLabel === "Microphone Only") {
        mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } else if (recMode === "audio") {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        const audioTracks = displayStream.getAudioTracks();
        displayStream.getVideoTracks().forEach((t) => t.stop());
        mediaStream =
          audioTracks.length > 0
            ? new MediaStream(audioTracks)
            : await navigator.mediaDevices.getUserMedia({ audio: true });
      } else {
        mediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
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

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
      };

      mediaRecorder.onstop = () => {
        const durSecs = Math.max(1, elapsedSeconds);
        const durLabel = formatTimer(durSecs);
        const blobType = recMode === "audio" ? "audio/webm" : "video/webm";
        const blob = new Blob(recordedChunks, { type: blobType });
        const file = new File([blob], `live-recording-${Date.now()}.webm`, { type: blobType });
        const recordedTitle = `Live ${recSourceSelect.value} Recording`;

        resetRecorderUI();
        floatingRecorder.hidden = true;
        openImportModal();
        handleSelectedFile(file, recordedTitle, "Recorded", durLabel, durSecs);
        showToast(`Captured ${durLabel} recording — click Start Summarizing to process on backend.`);
      };

      mediaStream.getTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
        });
      });

      mediaRecorder.start(500);
      elapsedSeconds = 0;
      recTimerDisplay.textContent = "00:00:00";
      startTimer();
      floatingRecorder.classList.add("is-recording");
      recStartBtn.disabled = true;
      recPauseBtn.disabled = false;
      recStopBtn.disabled = false;
      recStatusText.textContent = `Recording live (${recMode.toUpperCase()} • ${sourceLabel})...`;
    } catch (err) {
      resetRecorderUI();
      recStatusText.textContent =
        err?.name === "NotAllowedError"
          ? "Permission cancelled or denied. Allow mic/screen access to record."
          : "Unable to start recording in this browser.";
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
    } else if (mediaRecorder.state === "paused") {
      mediaRecorder.resume();
      startTimer();
      floatingRecorder.classList.add("is-recording");
      floatingRecorder.classList.remove("is-paused");
      recPauseBtn.textContent = "Pause";
    }
  });

  recStopBtn.addEventListener("click", () => {
    if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!areaSelectOverlay.hidden) {
      areaSelectOverlay.hidden = true;
      isDraggingArea = false;
    } else if (!importModalBackdrop.hidden) closeImportModal();
    else if (!reviewModalBackdrop.hidden) closeReviewModal();
  });
});
