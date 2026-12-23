/* ==========================================================================
   Clario — Unified Import Audio/Video & Live Recording Engine (Pure JS)
   Powers BOTH Home and Meetings pages:
   1. Import Recorded Meeting (Drag/Drop + Browse + Real Duration + Optional
      Live Dictation/Notes + Real Backend Summarization + Text Preview + Save)
   2. Floating Top Live Recorder (Mic Audio / Tab Audio + Mic / Video Area +
      Snapshot Region Selection + Simultaneous Live Speech-to-Text + Timer)
   ========================================================================== */

(function (window) {
  const init = ({ onMeetingSaved, showToast }) => {
    const Store = window.ClarioStore;
    const API = window.ClarioAPI;

    const getSpeakerName = () => {
      const u = API?.getStoredUser?.();
      return (u && (u.full_name || u.name)) || "Host";
    };

    const formatTimer = (totalSecs) => {
      const s = Math.max(0, Math.floor(totalSecs));
      const hrs = String(Math.floor(s / 3600)).padStart(2, "0");
      const mins = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
      const secs = String(s % 60).padStart(2, "0");
      return `${hrs}:${mins}:${secs}`;
    };

    const formatShortDur = (totalSecs) => {
      const s = Math.max(1, Math.floor(totalSecs));
      const hrs = Math.floor(s / 3600);
      const mins = Math.floor((s % 3600) / 60);
      const secs = s % 60;
      if (hrs > 0) {
        return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
      }
      return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    };

    const formatBytes = (bytes) => {
      if (!bytes) return "0 KB";
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    };

    /* ======================================================================
       PART 1: IMPORT RECORDED MEETING MODAL
    ====================================================================== */
    const openImportModalBtn = document.getElementById("openImportModalBtn");
    const importModalBackdrop = document.getElementById("importModalBackdrop");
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
    const summarizeErrorMsg = document.getElementById("summarizeErrorMsg");
    const selectedFileCard = document.getElementById("selectedFileCard");
    const selectedFileName = document.getElementById("selectedFileName");
    const selectedFileMeta = document.getElementById("selectedFileMeta");
    const meetingTitleInput = document.getElementById("meetingTitleInput");
    const meetingLangSelect = document.getElementById("meetingLangSelect");
    const localMediaPreviewWrap = document.getElementById("localMediaPreviewWrap");
    const manualTranscriptInput = document.getElementById("manualTranscriptInput");
    const dictateTranscriptBtn = document.getElementById("dictateTranscriptBtn");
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

    let selectedFile = null;
    let selectedSourceType = "Uploaded";
    let selectedPlatform = "Clario Workspace";
    let selectedDurationLabel = "01:00";
    let selectedDurationSeconds = 60;
    let localObjectUrl = null;
    let pendingDraftMeeting = null;
    let modalDictationRec = null;

    const SpeechRecClass = window.SpeechRecognition || window.webkitSpeechRecognition || null;

    const resolveBrowserSpeechLang = (code) => {
      if (code === "te") return "te-IN";
      if (code === "hi") return "hi-IN";
      return "en-IN";
    };

    const stopModalDictation = () => {
      if (modalDictationRec) {
        try {
          modalDictationRec.onend = null;
          modalDictationRec.stop();
        } catch {
          // Ignore stop errors
        }
        modalDictationRec = null;
      }
      if (dictateTranscriptBtn) {
        dictateTranscriptBtn.classList.remove("is-listening");
        dictateTranscriptBtn.textContent = "Listen & Transcribe (Mic)";
      }
    };

    const showImportStep = (step) => {
      uploadStep.hidden = step !== "upload";
      processingStep.hidden = step !== "processing";
      previewStep.hidden = step !== "preview";
    };

    const setUploadError = (msg) => {
      if (uploadErrorMsg) uploadErrorMsg.textContent = msg || "";
      if (summarizeErrorMsg) summarizeErrorMsg.textContent = msg || "";
    };

    const resetImportModal = () => {
      stopModalDictation();
      selectedFile = null;
      selectedSourceType = "Uploaded";
      selectedPlatform = "Clario Workspace";
      selectedDurationLabel = "01:00";
      selectedDurationSeconds = 60;
      pendingDraftMeeting = null;
      setUploadError("");
      if (meetingFileInput) meetingFileInput.value = "";
      if (manualTranscriptInput) manualTranscriptInput.value = "";
      if (selectedFileCard) selectedFileCard.hidden = true;
      if (fileDropzone) fileDropzone.hidden = false;
      if (fullDocContainer) fullDocContainer.hidden = true;
      if (toggleFullDocBtn) toggleFullDocBtn.textContent = "Preview Complete Text Document";
      if (localMediaPreviewWrap) localMediaPreviewWrap.innerHTML = "";
      if (localObjectUrl) {
        URL.revokeObjectURL(localObjectUrl);
        localObjectUrl = null;
      }
      if (importModalTitle) importModalTitle.textContent = "Import Recorded Meeting";
      if (importModalSubtitle) {
        importModalSubtitle.textContent =
          "Drag and drop an audio or video file or select one from your device.";
      }
      showImportStep("upload");
    };

    const openImportModal = () => {
      resetImportModal();
      importModalBackdrop.hidden = false;
      document.body.classList.add("modal-open");
    };

    const closeImportModal = () => {
      stopModalDictation();
      importModalBackdrop.hidden = true;
      document.body.classList.remove("modal-open");
    };

    const handleSelectedFile = (
      file,
      defaultTitle = "",
      sourceType = "Uploaded",
      durationLabel = "",
      durationSeconds = 0,
      capturedTranscript = "",
      platformLabel = "Clario Workspace"
    ) => {
      setUploadError("");
      if (!file) return;

      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (!Store.ALLOWED_EXTENSIONS.includes(ext)) {
        setUploadError(
          `Unsupported format (.${ext || "unknown"}). Allowed: ${Store.ALLOWED_EXTENSIONS.join(", ").toUpperCase()}.`
        );
        return;
      }
      if (file.size === 0) {
        setUploadError("The selected or recorded file is empty (0 bytes). Please try again.");
        return;
      }
      if (file.size > Store.MAX_FILE_BYTES) {
        setUploadError("File exceeds the 200 MB maximum limit.");
        return;
      }
      const isVercelHost = window.location.hostname.endsWith(".vercel.app");
      if (isVercelHost && file.size > 4.2 * 1024 * 1024) {
        setUploadError(
          `This file is ${formatBytes(file.size)}. Vercel free serverless limits direct uploads to 4.5 MB — please upload a shorter audio clip (< 4 MB) or use Start Live Recording.`
        );
      }

      selectedFile = file;
      selectedSourceType = sourceType;
      selectedPlatform = platformLabel || "Clario Workspace";
      selectedDurationSeconds = durationSeconds > 0 ? Math.round(durationSeconds) : 60;
      selectedDurationLabel = durationLabel || formatShortDur(selectedDurationSeconds);

      selectedFileName.textContent = file.name;
      selectedFileMeta.textContent = `${formatBytes(file.size)} • ${ext.toUpperCase()}${
        durationSeconds > 0 ? ` • ${selectedDurationLabel}` : ""
      }`;
      meetingTitleInput.value =
        defaultTitle || file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ");

      if (manualTranscriptInput) {
        manualTranscriptInput.value = capturedTranscript || "";
      }

      // If text transcript file, preview its text inside the transcript box too
      if (["txt", "vtt", "srt"].includes(ext) && manualTranscriptInput && !capturedTranscript) {
        file
          .text()
          .then((txt) => {
            if (selectedFile === file) {
              manualTranscriptInput.value = txt.slice(0, 12000);
            }
          })
          .catch(() => {});
      }

      localMediaPreviewWrap.innerHTML = "";
      if (localObjectUrl) {
        URL.revokeObjectURL(localObjectUrl);
        localObjectUrl = null;
      }

      const isVideo =
        file.type.startsWith("video/") || ["mp4", "mov"].includes(ext) || (ext === "webm" && file.type.startsWith("video/"));
      const isAudio =
        !isVideo &&
        (file.type.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg", "webm"].includes(ext));

      if (isVideo || isAudio) {
        localObjectUrl = URL.createObjectURL(file);
        const mediaEl = document.createElement(isVideo ? "video" : "audio");
        if (isVideo) mediaEl.className = "media-preview-player";
        else mediaEl.style.width = "100%";
        mediaEl.controls = true;
        mediaEl.preload = "metadata";
        mediaEl.src = localObjectUrl;
        mediaEl.addEventListener("loadedmetadata", () => {
          if (Number.isFinite(mediaEl.duration) && mediaEl.duration > 0) {
            selectedDurationSeconds = Math.max(1, Math.round(mediaEl.duration));
            selectedDurationLabel = formatShortDur(selectedDurationSeconds);
            selectedFileMeta.textContent = `${formatBytes(file.size)} • ${ext.toUpperCase()} • ${selectedDurationLabel}`;
          }
        });
        localMediaPreviewWrap.appendChild(mediaEl);
      }

      fileDropzone.hidden = true;
      selectedFileCard.hidden = false;
    };

    openImportModalBtn?.addEventListener("click", openImportModal);
    closeImportModalBtn?.addEventListener("click", closeImportModal);
    importModalBackdrop?.addEventListener("click", (e) => {
      if (e.target === importModalBackdrop) closeImportModal();
    });

    browseFileBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      meetingFileInput?.click();
    });
    fileDropzone?.addEventListener("click", () => meetingFileInput?.click());
    fileDropzone?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        meetingFileInput?.click();
      }
    });

    meetingFileInput?.addEventListener("change", () => {
      if (meetingFileInput.files?.[0]) handleSelectedFile(meetingFileInput.files[0]);
    });

    ["dragenter", "dragover"].forEach((evt) => {
      fileDropzone?.addEventListener(evt, (e) => {
        e.preventDefault();
        fileDropzone.classList.add("is-dragover");
      });
    });
    ["dragleave", "drop"].forEach((evt) => {
      fileDropzone?.addEventListener(evt, (e) => {
        e.preventDefault();
        fileDropzone.classList.remove("is-dragover");
      });
    });
    fileDropzone?.addEventListener("drop", (e) => {
      const f = e.dataTransfer?.files?.[0];
      if (f) handleSelectedFile(f);
    });

    clearFileBtn?.addEventListener("click", resetImportModal);

    // Optional mic dictation inside Import Modal (great for playing audio out loud or dictating notes)
    if (dictateTranscriptBtn) {
      if (!SpeechRecClass) {
        dictateTranscriptBtn.hidden = true;
      } else {
        dictateTranscriptBtn.addEventListener("click", () => {
          if (modalDictationRec) {
            stopModalDictation();
            return;
          }
          try {
            const rec = new SpeechRecClass();
            rec.continuous = true;
            rec.interimResults = false;
            rec.lang = resolveBrowserSpeechLang(meetingLangSelect?.value || "auto");
            rec.onresult = (ev) => {
              const speaker = getSpeakerName();
              for (let i = ev.resultIndex; i < ev.results.length; i++) {
                if (ev.results[i].isFinal) {
                  const text = ev.results[i][0].transcript.trim();
                  if (text && manualTranscriptInput) {
                    const prefix = manualTranscriptInput.value.trim() ? "\n" : "";
                    manualTranscriptInput.value += `${prefix}${speaker}: ${text}`;
                    manualTranscriptInput.scrollTop = manualTranscriptInput.scrollHeight;
                  }
                }
              }
            };
            rec.onerror = () => stopModalDictation();
            rec.onend = () => {
              if (modalDictationRec === rec) stopModalDictation();
            };
            modalDictationRec = rec;
            rec.start();
            dictateTranscriptBtn.classList.add("is-listening");
            dictateTranscriptBtn.textContent = "Stop Listening";
            showToast("Listening via microphone — play your audio or speak to capture transcript.");
          } catch {
            stopModalDictation();
            showToast("Microphone speech recognition could not start in this browser.");
          }
        });
      }
    }

    savePendingBtn?.addEventListener("click", async () => {
      if (!selectedFile) return;
      stopModalDictation();
      setUploadError("");
      const title = meetingTitleInput.value.trim() || selectedFile.name;
      try {
        savePendingBtn.disabled = true;
        savePendingBtn.textContent = "Uploading...";
        await Store.uploadPendingFile({
          file: selectedFile,
          title,
          sourceType: selectedSourceType,
          platform: selectedPlatform,
          duration: selectedDurationLabel,
          durationSeconds: selectedDurationSeconds,
        });
        if (onMeetingSaved) await onMeetingSaved();
        closeImportModal();
        showToast(`Saved "${title}" as Pending in database.`);
      } catch (err) {
        setUploadError(err.message || "Could not upload pending file to backend.");
      } finally {
        savePendingBtn.disabled = false;
        savePendingBtn.textContent = "Save as Pending";
      }
    });

    startSummarizeBtn?.addEventListener("click", async () => {
      if (!selectedFile) return;
      stopModalDictation();
      setUploadError("");
      const title = meetingTitleInput.value.trim() || selectedFile.name;
      const liveTranscript = manualTranscriptInput ? manualTranscriptInput.value.trim() : "";
      const selectedLanguage = meetingLangSelect ? meetingLangSelect.value : "auto";

      importModalTitle.textContent = "Processing Meeting";
      importModalSubtitle.textContent = `Transcribing (${selectedLanguage.toUpperCase()}) & detecting speakers for "${title}"...`;
      showImportStep("processing");
      [procStep1, procStep2, procStep3].forEach((el) => el?.classList.remove("is-active", "is-done"));

      try {
        procStep1?.classList.add("is-active");
        await new Promise((r) => setTimeout(r, 200));
        procStep1?.classList.replace("is-active", "is-done");
        procStep2?.classList.add("is-active");

        const preview = await Store.previewSummarizeFile({
          file: selectedFile,
          title,
          sourceType: selectedSourceType,
          platform: selectedPlatform,
          duration: selectedDurationLabel,
          durationSeconds: selectedDurationSeconds,
          liveTranscript,
          language: selectedLanguage,
        });

        procStep2?.classList.replace("is-active", "is-done");
        procStep3?.classList.add("is-active");
        await new Promise((r) => setTimeout(r, 200));
        procStep3?.classList.replace("is-active", "is-done");

        pendingDraftMeeting = preview;
        generatedDocTextarea.value = preview.summaryText;
        // Show the complete text document preview immediately so the user can review right away!
        fullDocContainer.hidden = false;
        toggleFullDocBtn.textContent = "Hide Text Preview";

        const sugCount = (preview.suggestedTasks || []).length;
        importModalTitle.textContent = "Meeting Processed";
        importModalSubtitle.textContent =
          sugCount > 0
            ? `Transcript, summary, decisions & ${sugCount} suggested task(s) ready. Save to open Meeting Details and confirm/reject tasks.`
            : "Review the complete meeting text document below and click Confirm & Save to Meetings.";
        showImportStep("preview");
      } catch (err) {
        console.error("Clario process meeting error:", err);
        importModalTitle.textContent = "Import Recorded Meeting";
        importModalSubtitle.textContent =
          "Fix the issue below and click Process Meeting again.";
        showImportStep("upload");
        setUploadError(err.message || "Failed to process meeting on backend.");
      }
    });

    toggleFullDocBtn?.addEventListener("click", () => {
      const isHidden = fullDocContainer.hidden;
      fullDocContainer.hidden = !isHidden;
      toggleFullDocBtn.textContent = isHidden
        ? "Hide Text Preview"
        : "Preview Complete Text Document";
    });

    copyGeneratedDocBtn?.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(generatedDocTextarea.value);
        showToast("Copied complete text document to clipboard.");
      } catch {
        showToast("Select and copy the text from the preview box.");
      }
    });

    downloadGeneratedDocBtn?.addEventListener("click", () => {
      if (!pendingDraftMeeting) return;
      Store.downloadTextFile(pendingDraftMeeting.title, generatedDocTextarea.value);
    });

    confirmSaveMeetingBtn?.addEventListener("click", async () => {
      if (!pendingDraftMeeting) return;
      try {
        confirmSaveMeetingBtn.disabled = true;
        confirmSaveMeetingBtn.textContent = "Saving...";
        pendingDraftMeeting.summaryText = generatedDocTextarea.value;
        const saved = await Store.createMeeting(pendingDraftMeeting);
        if (onMeetingSaved) await onMeetingSaved();
        closeImportModal();
        showToast(`Saved "${saved.title}" — opening Meeting Details...`);
        setTimeout(() => {
          window.location.href = `meeting-detail.html?id=${encodeURIComponent(saved.id)}`;
        }, 550);
      } catch (err) {
        showToast(err.message || "Could not save meeting.");
      } finally {
        confirmSaveMeetingBtn.disabled = false;
        confirmSaveMeetingBtn.textContent = "Confirm & Save to Meetings";
      }
    });

    /* ======================================================================
       PART 2: FLOATING TOP LIVE RECORDER (MIC / TAB AUDIO / VIDEO AREA + STT)
    ====================================================================== */
    const openLiveRecorderBtn = document.getElementById("openLiveRecorderBtn");
    const floatingRecorder = document.getElementById("floatingRecorder");
    const recModeBtns = document.querySelectorAll(".rec-mode-btn");
    const recSourceSelect = document.getElementById("recSourceSelect");
    const recLangSelect = document.getElementById("recLangSelect");
    const selectAreaBtn = document.getElementById("selectAreaBtn");
    const recTimerDisplay = document.getElementById("recTimerDisplay");
    const recStartBtn = document.getElementById("recStartBtn");
    const recPauseBtn = document.getElementById("recPauseBtn");
    const recStopBtn = document.getElementById("recStopBtn");
    const recCloseBtn = document.getElementById("recCloseBtn");
    const recStatusText = document.getElementById("recStatusText");
    const recAreaBadge = document.getElementById("recAreaBadge");
    const recLiveCaption = document.getElementById("recLiveCaption");

    const areaSelectOverlay = document.getElementById("areaSelectOverlay");
    const areaSelectBox = document.getElementById("areaSelectBox");
    const areaSelectDims = document.getElementById("areaSelectDims");

    // Default to Mic Audio so 1-click Start works immediately without confusing screen-share permissions!
    let recMode = "mic";
    let selectedAreaRect = null;
    let rawStreams = [];
    let activeAudioCtx = null;
    let mediaRecorder = null;
    let recordedChunks = [];
    let timerInterval = null;
    let elapsedSeconds = 0;

    // Simultaneous Browser Speech-to-Text state
    let speechRec = null;
    let speechShouldRun = false;
    let transcriptLines = [];

    const stopTimer = () => {
      clearInterval(timerInterval);
      timerInterval = null;
    };

    const startTimer = () => {
      stopTimer();
      timerInterval = setInterval(() => {
        elapsedSeconds += 1;
        if (recTimerDisplay) recTimerDisplay.textContent = formatTimer(elapsedSeconds);
      }, 1000);
    };

    const stopSpeechRecognition = () => {
      speechShouldRun = false;
      if (speechRec) {
        try {
          speechRec.onend = null;
          speechRec.stop();
        } catch {
          // Ignore
        }
        speechRec = null;
      }
    };

    const startSpeechRecognition = () => {
      if (!SpeechRecClass) {
        if (recLiveCaption) {
          recLiveCaption.hidden = false;
          recLiveCaption.innerHTML =
            "<strong>Live Captions:</strong> Recording audio (use Chrome/Edge for real-time live captions).";
        }
        return;
      }

      stopSpeechRecognition();
      speechShouldRun = true;

      const launch = () => {
        if (!speechShouldRun) return;
        try {
          const rec = new SpeechRecClass();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = resolveBrowserSpeechLang(recLangSelect?.value || "auto");

          rec.onresult = (ev) => {
            let interim = "";
            const speaker = getSpeakerName();
            for (let i = ev.resultIndex; i < ev.results.length; i++) {
              const res = ev.results[i];
              const txt = (res[0]?.transcript || "").trim();
              if (!txt) continue;
              if (res.isFinal) {
                const stamp = formatShortDur(elapsedSeconds);
                transcriptLines.push(`[${stamp}] ${speaker}: ${txt}`);
              } else {
                interim += (interim ? " " : "") + txt;
              }
            }
            if (recLiveCaption) {
              recLiveCaption.hidden = false;
              const latest =
                interim ||
                (transcriptLines.length
                  ? transcriptLines[transcriptLines.length - 1]
                  : "Listening... speak clearly into your microphone.");
              recLiveCaption.innerHTML = `<strong>Live Transcript (${transcriptLines.length} lines):</strong> ${latest
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")}`;
            }
          };

          rec.onerror = (ev) => {
            if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
              speechShouldRun = false;
            }
          };

          rec.onend = () => {
            if (speechShouldRun) {
              setTimeout(launch, 250);
            }
          };

          speechRec = rec;
          rec.start();
        } catch {
          speechShouldRun = false;
        }
      };

      if (recLiveCaption) {
        recLiveCaption.hidden = false;
        recLiveCaption.innerHTML =
          "<strong>Live Transcript:</strong> Listening... speak clearly to capture real-time meeting notes.";
      }
      launch();
    };

    const stopAllStreams = () => {
      rawStreams.forEach((stream) => {
        try {
          stream.getTracks().forEach((t) => t.stop());
        } catch {
          // Ignore
        }
      });
      rawStreams = [];
      if (activeAudioCtx) {
        try {
          activeAudioCtx.close();
        } catch {
          // Ignore
        }
        activeAudioCtx = null;
      }
    };

    const updateRecorderModeUI = () => {
      recModeBtns.forEach((b) => b.classList.toggle("active", b.dataset.recMode === recMode));
      if (selectAreaBtn) selectAreaBtn.hidden = recMode !== "video";
      if (recSourceSelect) recSourceSelect.hidden = recMode === "mic";

      if (recAreaBadge) {
        if (recMode === "mic") {
          recAreaBadge.textContent = "Source: Microphone + Live Speech-to-Text";
        } else if (recMode === "audio") {
          recAreaBadge.textContent = `Audio: ${recSourceSelect?.value || "Tab"} + Mic`;
        } else {
          recAreaBadge.textContent = selectedAreaRect
            ? `Area: ${selectedAreaRect.width}×${selectedAreaRect.height}px + Mic`
            : "Area: Full Screen / Window + Mic";
        }
      }
    };

    const resetRecorderUI = () => {
      stopTimer();
      stopSpeechRecognition();
      stopAllStreams();
      mediaRecorder = null;
      recordedChunks = [];
      transcriptLines = [];
      elapsedSeconds = 0;
      if (recTimerDisplay) recTimerDisplay.textContent = "00:00:00";
      floatingRecorder?.classList.remove("is-recording", "is-paused");
      if (recStartBtn) recStartBtn.disabled = false;
      if (recPauseBtn) {
        recPauseBtn.disabled = true;
        recPauseBtn.textContent = "Pause";
      }
      if (recStopBtn) recStopBtn.disabled = true;
      if (recLiveCaption) {
        recLiveCaption.hidden = true;
        recLiveCaption.textContent = "";
      }
      if (recStatusText) {
        recStatusText.textContent =
          "Select Mic Audio, Tab Audio, or Video Area, then click Start to record with live transcription.";
      }
      updateRecorderModeUI();
    };

    const openFloatingRecorder = () => {
      if (!floatingRecorder) return;
      floatingRecorder.hidden = false;
      resetRecorderUI();
    };

    openLiveRecorderBtn?.addEventListener("click", openFloatingRecorder);

    recCloseBtn?.addEventListener("click", () => {
      if (mediaRecorder && mediaRecorder.state !== "inactive") {
        mediaRecorder.onstop = null;
        try {
          mediaRecorder.stop();
        } catch {
          // Ignore
        }
      }
      resetRecorderUI();
      if (floatingRecorder) floatingRecorder.hidden = true;
    });

    recModeBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (mediaRecorder && mediaRecorder.state !== "inactive") return;
        recMode = btn.dataset.recMode || "mic";
        updateRecorderModeUI();
      });
    });

    recSourceSelect?.addEventListener("change", updateRecorderModeUI);

    // Snapshot-style drag area selection for Video Area mode
    let isDraggingArea = false;
    let dragStartX = 0;
    let dragStartY = 0;

    selectAreaBtn?.addEventListener("click", () => {
      if (!areaSelectOverlay || !areaSelectBox) return;
      areaSelectOverlay.hidden = false;
      areaSelectBox.hidden = true;
    });

    areaSelectOverlay?.addEventListener("mousedown", (e) => {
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
      if (!isDraggingArea || !areaSelectBox || !areaSelectDims) return;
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
      if (areaSelectOverlay) areaSelectOverlay.hidden = true;
      if (w >= 40 && h >= 40) {
        selectedAreaRect = { width: w, height: h };
        updateRecorderModeUI();
        if (recStatusText) {
          recStatusText.textContent = `Selected capture region (${w}×${h}px). Click Start to record.`;
        }
      }
    });

    const pickSupportedMime = (isVideo) => {
      const candidates = isVideo
        ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
        : ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
      for (const mime of candidates) {
        if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
          return mime;
        }
      }
      return "";
    };

    const mixAudioStreams = (streams) => {
      const valid = streams.filter((s) => s && s.getAudioTracks().length > 0);
      if (valid.length === 0) return null;
      if (valid.length === 1) return new MediaStream(valid[0].getAudioTracks());
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return new MediaStream(valid[0].getAudioTracks());
      activeAudioCtx = new AudioCtx();
      const dest = activeAudioCtx.createMediaStreamDestination();
      valid.forEach((s) => {
        const src = activeAudioCtx.createMediaStreamSource(new MediaStream(s.getAudioTracks()));
        src.connect(dest);
      });
      return dest.stream;
    };

    recStartBtn?.addEventListener("click", async () => {
      if (typeof MediaRecorder === "undefined") {
        recStatusText.textContent = "Live recording is not supported in this browser. Use Chrome or Edge.";
        return;
      }

      try {
        recordedChunks = [];
        transcriptLines = [];
        rawStreams = [];

        const sourceLabel = recMode === "mic" ? "Microphone" : recSourceSelect?.value || "Meeting Tab";
        let recordStream = null;
        const isVideoMode = recMode === "video";

        if (recMode === "mic" || (recMode === "audio" && sourceLabel === "Microphone Only")) {
          const micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
          });
          rawStreams.push(micStream);
          recordStream = micStream;
        } else if (recMode === "audio") {
          // Capture Tab / Platform audio WITHOUT stopping its video track prematurely (Chrome kills share if video track stops!)
          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
          rawStreams.push(displayStream);

          let micStream = null;
          try {
            micStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true },
            });
            rawStreams.push(micStream);
          } catch {
            // Mic optional if user only wants tab audio
          }

          const mixed = mixAudioStreams([displayStream, micStream]);
          if (!mixed) {
            throw new Error(
              "No audio track detected. Please check 'Share tab audio' or allow microphone access."
            );
          }
          recordStream = mixed;
        } else {
          // Video Area mode: capture screen/window + mix microphone audio so narration is included!
          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
          rawStreams.push(displayStream);

          let micStream = null;
          try {
            micStream = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true },
            });
            rawStreams.push(micStream);
          } catch {
            // Continue with screen audio/video only if mic denied
          }

          const mixedAudio = mixAudioStreams([displayStream, micStream]);
          const tracks = [...displayStream.getVideoTracks()];
          if (mixedAudio) tracks.push(...mixedAudio.getAudioTracks());
          recordStream = new MediaStream(tracks);
        }

        const mimeType = pickSupportedMime(isVideoMode);
        mediaRecorder = mimeType
          ? new MediaRecorder(recordStream, { mimeType })
          : new MediaRecorder(recordStream);

        mediaRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            recordedChunks.push(ev.data);
          }
        };

        mediaRecorder.onstop = () => {
          const durSecs = Math.max(1, elapsedSeconds);
          const durLabel = formatShortDur(durSecs);
          const capturedTranscript = transcriptLines.join("\n").trim();
          const blobType = isVideoMode ? "video/webm" : "audio/webm";
          const blob = new Blob(recordedChunks, { type: blobType });
          const file = new File([blob], `live-recording-${Date.now()}.webm`, { type: blobType });
          const recordedTitle = `Live ${sourceLabel} Meeting`;

          resetRecorderUI();
          if (floatingRecorder) floatingRecorder.hidden = true;

          if (blob.size === 0) {
            showToast("Recording was too short (0 bytes). Please speak for at least 2 seconds.");
            return;
          }

          openImportModal();
          if (meetingLangSelect && recLangSelect) {
            meetingLangSelect.value = recLangSelect.value;
          }
          // Always pass captured live speech-to-text transcript so Live Recording works instantaneously on both localhost and Vercel!
          handleSelectedFile(
            file,
            recordedTitle,
            "Recorded",
            durLabel,
            durSecs,
            capturedTranscript,
            sourceLabel
          );
          showToast(
            capturedTranscript
              ? `Captured ${durLabel} recording + live transcript! Click Start Summarizing.`
              : `Captured ${durLabel} recording! Click Start Summarizing to generate report.`
          );
        };

        // If user clicks Chrome's native "Stop sharing" button, finish recording cleanly
        rawStreams.forEach((st) => {
          st.getVideoTracks().forEach((track) => {
            track.addEventListener("ended", () => {
              if (mediaRecorder && mediaRecorder.state !== "inactive") {
                try {
                  mediaRecorder.requestData();
                } catch {
                  // Ignore
                }
                mediaRecorder.stop();
              }
            });
          });
        });

        mediaRecorder.start(500);
        elapsedSeconds = 0;
        if (recTimerDisplay) recTimerDisplay.textContent = "00:00:00";
        startTimer();
        startSpeechRecognition();

        floatingRecorder?.classList.add("is-recording");
        if (recStartBtn) recStartBtn.disabled = true;
        if (recPauseBtn) recPauseBtn.disabled = false;
        if (recStopBtn) recStopBtn.disabled = false;
        if (recStatusText) {
          recStatusText.textContent = `Recording live (${sourceLabel}) — speak clearly, then click Stop.`;
        }
      } catch (err) {
        console.error("Live recorder error:", err);
        resetRecorderUI();
        if (recStatusText) {
          recStatusText.textContent =
            err?.name === "NotAllowedError"
              ? "Permission cancelled or denied. Allow microphone/screen access in Chrome and click Start."
              : err?.message || "Unable to start recording in this browser.";
        }
      }
    });

    recPauseBtn?.addEventListener("click", () => {
      if (!mediaRecorder) return;
      if (mediaRecorder.state === "recording") {
        mediaRecorder.pause();
        stopTimer();
        stopSpeechRecognition();
        floatingRecorder?.classList.remove("is-recording");
        floatingRecorder?.classList.add("is-paused");
        recPauseBtn.textContent = "Resume";
        if (recStatusText) recStatusText.textContent = "Recording paused. Click Resume to continue.";
      } else if (mediaRecorder.state === "paused") {
        mediaRecorder.resume();
        startTimer();
        startSpeechRecognition();
        floatingRecorder?.classList.add("is-recording");
        floatingRecorder?.classList.remove("is-paused");
        recPauseBtn.textContent = "Pause";
        if (recStatusText) recStatusText.textContent = "Recording resumed...";
      }
    });

    recStopBtn?.addEventListener("click", () => {
      if (mediaRecorder && mediaRecorder.state !== "inactive") {
        stopSpeechRecognition();
        try {
          mediaRecorder.requestData();
        } catch {
          // Ignore
        }
        mediaRecorder.stop();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (areaSelectOverlay && !areaSelectOverlay.hidden) {
        areaSelectOverlay.hidden = true;
        isDraggingArea = false;
      } else if (importModalBackdrop && !importModalBackdrop.hidden) {
        closeImportModal();
      }
    });

    updateRecorderModeUI();

    return {
      openImportModal,
      closeImportModal,
      openFloatingRecorder,
    };
  };

  window.ClarioCapture = { init };
})(window);
