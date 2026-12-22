/* ==========================================================================
   Clario — Meetings Homepage Logic (Pure JavaScript)
   Handles: Search, Filters (All/Recent/Completed/Pending/Upcoming),
   Overview Cards & Breakdown Modals, Schedule Meeting + Automatic
   "Meeting Ahead" Popup Notification, Import Modal, and Floating Live Recorder.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const Store = window.ClarioStore;
  let meetings = Store.loadMeetings();
  let activeFilter = "all";
  let searchQuery = "";

  // Read initial ?q= from Home search redirect
  const params = new URLSearchParams(window.location.search);
  const initialQ = params.get("q") || "";
  searchQuery = initialQ.trim();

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

  document.querySelectorAll("[data-coming-soon]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      showToast(`${link.dataset.comingSoon} screen is ready to be developed next!`);
    });
  });

  /* ------------------------------------------------------------------------
     1. Meeting Overview Calculations & Rendering
  ------------------------------------------------------------------------ */
  const ovTotalCount = document.getElementById("ovTotalCount");
  const ovRecordedChip = document.getElementById("ovRecordedChip");
  const ovUploadedChip = document.getElementById("ovUploadedChip");
  const ovScheduledChip = document.getElementById("ovScheduledChip");
  const ovSummarizedCount = document.getElementById("ovSummarizedCount");
  const ovCompletedChip = document.getElementById("ovCompletedChip");
  const ovPendingChip = document.getElementById("ovPendingChip");
  const ovTasksTotalCount = document.getElementById("ovTasksTotalCount");
  const ovTasksDoneChip = document.getElementById("ovTasksDoneChip");
  const ovTasksUrgentChip = document.getElementById("ovTasksUrgentChip");

  const getAllTasksFlattened = () => {
    const out = [];
    meetings.forEach((m) => {
      (m.tasks || []).forEach((t) => {
        out.push({ ...t, meetingId: m.id, meetingTitle: m.title });
      });
    });
    return out;
  };

  const renderOverview = () => {
    const recorded = meetings.filter((m) => m.sourceType === "Recorded").length;
    const uploaded = meetings.filter((m) => m.sourceType === "Uploaded").length;
    const scheduled = meetings.filter((m) => m.status === "Upcoming").length;
    const completed = meetings.filter((m) => m.status === "Completed").length;
    const pending = meetings.filter((m) => m.status === "Pending").length;

    const allTasks = getAllTasksFlattened();
    const doneTasks = allTasks.filter((t) => t.completed).length;
    const urgentTasks = allTasks.filter(
      (t) => !t.completed && (t.priority === "Urgent" || t.priority === "Important")
    ).length;

    ovTotalCount.textContent = String(meetings.length);
    ovRecordedChip.textContent = `${recorded} Recorded`;
    ovUploadedChip.textContent = `${uploaded} Uploaded`;
    ovScheduledChip.textContent = `${scheduled} Upcoming`;

    ovSummarizedCount.textContent = String(completed);
    ovCompletedChip.textContent = `${completed} Summarized`;
    ovPendingChip.textContent = `${pending} Pending`;

    ovTasksTotalCount.textContent = String(allTasks.length);
    ovTasksDoneChip.textContent = `${doneTasks} Completed`;
    ovTasksUrgentChip.textContent = `${urgentTasks} Important & Urgent`;
  };

  /* ------------------------------------------------------------------------
     2. All Meetings List + Search + Filters (Simple Clean Cards -> Detail Page)
  ------------------------------------------------------------------------ */
  const meetingsSearchForm = document.getElementById("meetingsSearchForm");
  const meetingsSearchInput = document.getElementById("meetingsSearchInput");
  const filterButtons = document.querySelectorAll(".filter-pill-btn");
  const meetingsListContainer = document.getElementById("meetingsListContainer");
  const allMeetingsHeading = document.getElementById("allMeetingsHeading");

  meetingsSearchInput.value = searchQuery;

  const getFilteredMeetings = () => {
    const q = searchQuery.toLowerCase();
    let list = [...meetings];

    if (activeFilter === "completed") {
      list = list.filter((m) => m.status === "Completed");
    } else if (activeFilter === "pending") {
      list = list.filter((m) => m.status === "Pending");
    } else if (activeFilter === "upcoming") {
      list = list.filter((m) => m.status === "Upcoming");
    } else if (activeFilter === "recent") {
      list = list.filter((m) => m.status !== "Upcoming").slice(0, 5);
    }

    if (q) {
      list = list.filter((m) => {
        const inTitle = (m.title || "").toLowerCase().includes(q);
        const inStatus = (m.status || "").toLowerCase().includes(q);
        const inSummary = (m.summary || "").toLowerCase().includes(q);
        const inPlatform = (m.platform || "").toLowerCase().includes(q);
        const inTasks = (m.tasks || []).some((t) => (t.title || "").toLowerCase().includes(q));
        return inTitle || inStatus || inSummary || inPlatform || inTasks;
      });
    }

    return list;
  };

  const renderMeetingsList = () => {
    const list = getFilteredMeetings();
    const labelMap = {
      all: "All Meetings",
      recent: "Recent Meetings",
      completed: "Completed Meetings",
      pending: "Pending Meetings",
      upcoming: "Upcoming Scheduled Meetings",
    };
    allMeetingsHeading.textContent = searchQuery
      ? `${labelMap[activeFilter]} (${list.length} match${list.length === 1 ? "" : "es"})`
      : `${labelMap[activeFilter]} (${list.length})`;

    meetingsListContainer.innerHTML = "";
    if (list.length === 0) {
      meetingsListContainer.innerHTML = `<div class="empty-meetings-box">No meetings found for this filter${
        searchQuery ? ` matching "${searchQuery}"` : ""
      }.</div>`;
      return;
    }

    list.forEach((mtg) => {
      const row = document.createElement("div");
      row.className = "meeting-row";
      row.setAttribute("role", "button");
      row.setAttribute("tabindex", "0");

      const statusCls =
        mtg.status === "Completed"
          ? "is-completed"
          : mtg.status === "Upcoming"
          ? "is-upcoming"
          : "is-pending";
      const avatarCode =
        mtg.sourceType === "Recorded" ? "REC" : mtg.sourceType === "Scheduled" ? "SCH" : "UPL";
      const taskCount = (mtg.tasks || []).length;

      row.innerHTML = `
        <span class="meeting-avatar" aria-hidden="true">${avatarCode}</span>
        <div class="meeting-meta">
          <h3></h3>
          <p></p>
          <div class="meeting-card-meta-tags">
            <span class="meta-micro-tag">${mtg.sourceType} &bull; ${mtg.format}</span>
            <span class="meta-micro-tag">${mtg.platform}</span>
            ${mtg.status === "Completed" ? `<span class="meta-micro-tag">Summary &amp; Transcript</span>` : ""}
            <span class="meta-micro-tag">${taskCount} Task${taskCount === 1 ? "" : "s"}</span>
          </div>
        </div>
        <span class="status-pill-badge ${statusCls}">${mtg.status}</span>
      `;

      row.querySelector("h3").textContent = mtg.title;
      row.querySelector("p").textContent = `${mtg.dateLabel} • ${mtg.duration}`;

      const openDetail = () => {
        window.location.href = `meeting-detail.html?id=${encodeURIComponent(mtg.id)}`;
      };
      row.addEventListener("click", openDetail);
      row.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openDetail();
        }
      });

      meetingsListContainer.appendChild(row);
    });
  };

  filterButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.filter;
      filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
      renderMeetingsList();
    });
  });

  meetingsSearchInput.addEventListener("input", () => {
    searchQuery = meetingsSearchInput.value.trim();
    renderMeetingsList();
  });

  meetingsSearchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    searchQuery = meetingsSearchInput.value.trim();
    renderMeetingsList();
  });

  /* ------------------------------------------------------------------------
     3. Overview Card Breakdown Modals (Total / Summaries / Tasks)
  ------------------------------------------------------------------------ */
  const overviewModalBackdrop = document.getElementById("overviewModalBackdrop");
  const closeOverviewModalBtn = document.getElementById("closeOverviewModalBtn");
  const overviewModalTitle = document.getElementById("overviewModalTitle");
  const overviewModalSubtitle = document.getElementById("overviewModalSubtitle");
  const overviewModalControls = document.getElementById("overviewModalControls");
  const overviewModalList = document.getElementById("overviewModalList");

  const closeOverviewModal = () => {
    overviewModalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
  };

  closeOverviewModalBtn.addEventListener("click", closeOverviewModal);
  overviewModalBackdrop.addEventListener("click", (e) => {
    if (e.target === overviewModalBackdrop) closeOverviewModal();
  });

  // Card 1: Total Meetings Breakdown (Recorded vs Uploaded + Project Details)
  document.getElementById("ovTotalCard").addEventListener("click", () => {
    overviewModalTitle.textContent = "Total Meetings Breakdown";
    overviewModalSubtitle.textContent = "All recorded, uploaded, and scheduled project meetings.";
    overviewModalControls.innerHTML = "";
    overviewModalList.innerHTML = "";

    meetings.forEach((m) => {
      const el = document.createElement("div");
      el.className = "breakdown-item";
      el.innerHTML = `
        <div>
          <strong></strong>
          <small>${m.sourceType} (${m.format}) &bull; ${m.dateLabel} &bull; ${m.platform}</small>
        </div>
        <a href="meeting-detail.html?id=${encodeURIComponent(m.id)}" class="btn-secondary-dark" style="display:inline-flex;align-items:center;height:32px;padding:0 12px;font-size:0.78rem;">Open</a>
      `;
      el.querySelector("strong").textContent = m.title;
      overviewModalList.appendChild(el);
    });

    overviewModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  });

  // Card 2: Summarized Meetings Breakdown
  document.getElementById("ovSummarizedCard").addEventListener("click", () => {
    overviewModalTitle.textContent = "Summarized Projects";
    overviewModalSubtitle.textContent = "Meetings that have generated AI summaries ready for review.";
    overviewModalControls.innerHTML = "";
    overviewModalList.innerHTML = "";

    const summarized = meetings.filter((m) => m.status === "Completed");
    if (summarized.length === 0) {
      overviewModalList.innerHTML = `<p style="color:#9a9a9a;font-size:0.88rem;">No summarized meetings yet.</p>`;
    } else {
      summarized.forEach((m) => {
        const el = document.createElement("div");
        el.className = "breakdown-item";
        el.innerHTML = `
          <div>
            <strong></strong>
            <small>${(m.summary || "").slice(0, 110)}...</small>
          </div>
          <a href="meeting-detail.html?id=${encodeURIComponent(m.id)}" class="btn-primary-white" style="display:inline-flex;align-items:center;height:32px;padding:0 12px;font-size:0.78rem;">View Summary</a>
        `;
        el.querySelector("strong").textContent = m.title;
        overviewModalList.appendChild(el);
      });
    }

    overviewModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  });

  // Card 3: Tasks From Meetings (Completed + Important & Urgent Filter)
  let taskModalFilter = "all";
  const renderTaskBreakdownModal = () => {
    overviewModalTitle.textContent = "Tasks From Meetings";
    overviewModalSubtitle.textContent = "Check off completed tasks or focus on Important & Urgent action items.";
    overviewModalControls.innerHTML = `
      <button type="button" class="btn-secondary-dark" data-tmf="all" style="${taskModalFilter === "all" ? "background:#fff;color:#000;" : ""}">All Tasks</button>
      <button type="button" class="btn-secondary-dark" data-tmf="urgent" style="${taskModalFilter === "urgent" ? "background:#fff;color:#000;" : ""}">Important &amp; Urgent</button>
      <button type="button" class="btn-secondary-dark" data-tmf="completed" style="${taskModalFilter === "completed" ? "background:#fff;color:#000;" : ""}">Completed</button>
    `;

    overviewModalControls.querySelectorAll("[data-tmf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        taskModalFilter = btn.dataset.tmf;
        renderTaskBreakdownModal();
      });
    });

    let tasks = getAllTasksFlattened();
    if (taskModalFilter === "urgent") {
      tasks = tasks.filter(
        (t) => !t.completed && (t.priority === "Urgent" || t.priority === "Important")
      );
    } else if (taskModalFilter === "completed") {
      tasks = tasks.filter((t) => t.completed);
    }

    overviewModalList.innerHTML = "";
    if (tasks.length === 0) {
      overviewModalList.innerHTML = `<p style="color:#9a9a9a;font-size:0.88rem;">No tasks in this category.</p>`;
      return;
    }

    tasks.forEach((task) => {
      const item = document.createElement("div");
      item.className = "breakdown-item";
      const prioCls =
        task.priority === "Urgent" ? "urgent" : task.priority === "Important" ? "important" : "";

      item.innerHTML = `
        <label class="task-check-row">
          <input type="checkbox" ${task.completed ? "checked" : ""} />
          <div>
            <strong class="${task.completed ? "task-done-text" : ""}"></strong>
            <small>From: ${task.meetingTitle} &bull; ${task.assignee} &bull; Due: ${task.dueDate}</small>
          </div>
        </label>
        <span class="priority-badge ${prioCls}">${task.priority}</span>
      `;
      item.querySelector("strong").textContent = task.title;

      item.querySelector("input").addEventListener("change", async (e) => {
        const parentMtg = meetings.find((m) => m.id === task.meetingId);
        if (!parentMtg) return;
        const target = (parentMtg.tasks || []).find((t) => t.id === task.id);
        if (target) {
          target.completed = e.target.checked;
          Store.saveMeetings(meetings);
          await Store.updateTask(target.id, { completed: target.completed });
          renderOverview();
          renderTaskBreakdownModal();
        }
      });

      overviewModalList.appendChild(item);
    });
  };

  document.getElementById("ovTasksCard").addEventListener("click", () => {
    taskModalFilter = "all";
    renderTaskBreakdownModal();
    overviewModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  });

  /* ------------------------------------------------------------------------
     4. Schedule Meeting Modal + "Meeting Ahead — Ready to Record?" Popup
  ------------------------------------------------------------------------ */
  const scheduleModalBackdrop = document.getElementById("scheduleModalBackdrop");
  const openScheduleModalBtn = document.getElementById("openScheduleModalBtn");
  const closeScheduleModalBtn = document.getElementById("closeScheduleModalBtn");
  const scheduleMeetingForm = document.getElementById("scheduleMeetingForm");
  const scheduleErrorMsg = document.getElementById("scheduleErrorMsg");
  const testAlertPopupBtn = document.getElementById("testAlertPopupBtn");

  const meetingAlertPopup = document.getElementById("meetingAlertPopup");
  const alertMeetingTitle = document.getElementById("alertMeetingTitle");
  const alertMeetingBody = document.getElementById("alertMeetingBody");
  const alertStartRecordBtn = document.getElementById("alertStartRecordBtn");
  const alertDismissBtn = document.getElementById("alertDismissBtn");

  const openScheduleModal = () => {
    scheduleErrorMsg.textContent = "";
    const now = new Date(Date.now() + 15 * 60 * 1000);
    document.getElementById("schedDate").value = now.toISOString().slice(0, 10);
    document.getElementById("schedTime").value = now.toTimeString().slice(0, 5);
    scheduleModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  };

  const closeScheduleModal = () => {
    scheduleModalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
  };

  openScheduleModalBtn.addEventListener("click", openScheduleModal);
  closeScheduleModalBtn.addEventListener("click", closeScheduleModal);
  scheduleModalBackdrop.addEventListener("click", (e) => {
    if (e.target === scheduleModalBackdrop) closeScheduleModal();
  });

  const showMeetingAheadPopup = (mtg) => {
    alertMeetingTitle.textContent = mtg.title;
    alertMeetingBody.textContent = `${mtg.dateLabel} on ${mtg.platform}. Meeting ahead — ready to record?`;
    meetingAlertPopup.hidden = false;

    // Optional Browser Notification API if permitted
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification(`Meeting Ahead: ${mtg.title}`, {
        body: `Ready to record on ${mtg.platform}?`,
      });
    }
  };

  alertDismissBtn.addEventListener("click", () => {
    meetingAlertPopup.hidden = true;
  });

  alertStartRecordBtn.addEventListener("click", () => {
    meetingAlertPopup.hidden = true;
    openFloatingRecorder();
  });

  scheduleMeetingForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    scheduleErrorMsg.textContent = "";

    const title = document.getElementById("schedTitle").value.trim();
    const dateVal = document.getElementById("schedDate").value;
    const timeVal = document.getElementById("schedTime").value;
    const platform = document.getElementById("schedPlatform").value;
    const reminderMinutes = Number(document.getElementById("schedReminder").value || 10);
    const participantsRaw = document.getElementById("schedParticipants").value.trim();
    const agenda = document.getElementById("schedAgenda").value.trim();

    if (!title) {
      scheduleErrorMsg.textContent = "Please enter a meeting title.";
      return;
    }
    if (!dateVal || !timeVal) {
      scheduleErrorMsg.textContent = "Please select both meeting date and time.";
      return;
    }

    const scheduledIso = `${dateVal}T${timeVal}`;
    const participants = participantsRaw
      ? participantsRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : ["Abhinash"];

    const scheduledMeeting = await Store.createMeeting({
      title,
      dateLabel: Store.formatIsoToLabel(scheduledIso),
      scheduledIso,
      reminderMinutes,
      sourceType: "Scheduled",
      format: "LIVE",
      duration: "Scheduled",
      platform,
      participants,
      agenda,
      status: "Upcoming",
      notified: false,
    });

    meetings.unshift(scheduledMeeting);
    Store.saveMeetings(meetings);
    renderOverview();
    renderMeetingsList();
    scheduleMeetingForm.reset();
    closeScheduleModal();

    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }

    showToast(`Scheduled "${title}". Clario will alert you when it's ready to record.`);
    checkUpcomingReminders();
  });

  testAlertPopupBtn.addEventListener("click", () => {
    const sampleUpcoming =
      meetings.find((m) => m.status === "Upcoming") || {
        title: document.getElementById("schedTitle").value.trim() || "Upcoming Team Standup",
        dateLabel: "Starting Soon",
        platform: document.getElementById("schedPlatform").value || "Google Meet",
      };
    closeScheduleModal();
    showMeetingAheadPopup(sampleUpcoming);
  });

  const checkUpcomingReminders = () => {
    const nowMs = Date.now();
    let changed = false;

    meetings.forEach((m) => {
      if (m.status !== "Upcoming" || !m.scheduledIso || m.notified) return;
      const targetMs = new Date(m.scheduledIso).getTime();
      if (Number.isNaN(targetMs)) return;

      const leadMs = (m.reminderMinutes || 10) * 60 * 1000;
      if (nowMs >= targetMs - leadMs && nowMs <= targetMs + 15 * 60 * 1000) {
        m.notified = true;
        changed = true;
        Store.updateMeeting(m.id, { notified: true });
        showMeetingAheadPopup(m);
      }
    });

    if (changed) Store.saveMeetings(meetings);
  };

  checkUpcomingReminders();
  setInterval(checkUpcomingReminders, 15000);

  /* ------------------------------------------------------------------------
     5. Import Recorded Meeting Modal (Same Behavior as Home)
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

  let selectedFile = null;
  let selectedSourceType = "Uploaded";
  let localObjectUrl = null;
  let pendingDraftMeeting = null;

  const showImportStep = (name) => {
    uploadStep.hidden = name !== "upload";
    processingStep.hidden = name !== "processing";
    previewStep.hidden = name !== "preview";
  };

  const resetImportModal = () => {
    selectedFile = null;
    selectedSourceType = "Uploaded";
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

  const formatBytes = (b) =>
    b < 1024 * 1024 ? `${(b / 1024).toFixed(1)} KB` : `${(b / (1024 * 1024)).toFixed(2)} MB`;

  const handleSelectedFile = (file, defaultTitle = "", sourceType = "Uploaded") => {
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
    selectedFileName.textContent = file.name;
    selectedFileMeta.textContent = `${formatBytes(file.size)} • ${ext.toUpperCase()}`;
    meetingTitleInput.value =
      defaultTitle || file.name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ");

    localMediaPreviewWrap.innerHTML = "";
    if (localObjectUrl) URL.revokeObjectURL(localObjectUrl);
    if (file.type.startsWith("video/") || ["mp4", "mov", "webm"].includes(ext)) {
      localObjectUrl = URL.createObjectURL(file);
      const vid = document.createElement("video");
      vid.className = "media-preview-player";
      vid.controls = true;
      vid.src = localObjectUrl;
      localMediaPreviewWrap.appendChild(vid);
    } else if (file.type.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg"].includes(ext)) {
      localObjectUrl = URL.createObjectURL(file);
      const aud = document.createElement("audio");
      aud.style.width = "100%";
      aud.controls = true;
      aud.src = localObjectUrl;
      localMediaPreviewWrap.appendChild(aud);
    }

    fileDropzone.hidden = true;
    selectedFileCard.hidden = false;
  };

  browseFileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    meetingFileInput.click();
  });
  fileDropzone.addEventListener("click", () => meetingFileInput.click());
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
    const f = e.dataTransfer?.files?.[0];
    if (f) handleSelectedFile(f);
  });
  clearFileBtn.addEventListener("click", resetImportModal);

  savePendingBtn.addEventListener("click", async () => {
    if (!selectedFile) return;
    const ext = (selectedFile.name.split(".").pop() || "FILE").toUpperCase();
    const title = meetingTitleInput.value.trim() || selectedFile.name;
    const saved = await Store.createMeeting({
      title,
      dateLabel: Store.formatNowLabel(),
      sourceType: selectedSourceType,
      format: ext,
      status: "Pending",
    });
    meetings.unshift(saved);
    Store.saveMeetings(meetings);
    renderOverview();
    renderMeetingsList();
    closeImportModal();
    showToast(`Saved "${title}" as Pending.`);
  });

  startSummarizeBtn.addEventListener("click", async () => {
    if (!selectedFile) return;
    const ext = (selectedFile.name.split(".").pop() || "FILE").toUpperCase();
    const title = meetingTitleInput.value.trim() || selectedFile.name;

    importModalTitle.textContent = "Summarizing Meeting";
    importModalSubtitle.textContent = `Processing "${title}" into a complete text document...`;
    showImportStep("processing");
    [procStep1, procStep2, procStep3].forEach((el) => el.classList.remove("is-active", "is-done"));

    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    procStep1.classList.add("is-active");
    await wait(500);
    procStep1.classList.replace("is-active", "is-done");

    procStep2.classList.add("is-active");
    await wait(650);
    procStep2.classList.replace("is-active", "is-done");

    procStep3.classList.add("is-active");
    pendingDraftMeeting = await Store.buildGeneratedMeetingPayload({
      title,
      fileName: selectedFile.name,
      fileFormat: ext,
      sourceType: selectedSourceType,
      fileObj: selectedFile,
    });
    await wait(500);
    procStep3.classList.replace("is-active", "is-done");

    generatedDocTextarea.value = pendingDraftMeeting.summaryText;
    fullDocContainer.hidden = true;
    toggleFullDocBtn.textContent = "Preview Complete Text Document";
    importModalTitle.textContent = "Summary Generated";
    importModalSubtitle.textContent =
      "Preview the complete text document and confirm to save it to Meetings.";
    showImportStep("preview");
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
      showToast("Copied complete text document.");
    } catch {
      showToast("Copy unavailable in this browser context.");
    }
  });

  downloadGeneratedDocBtn.addEventListener("click", () => {
    if (!pendingDraftMeeting) return;
    Store.downloadTextFile(pendingDraftMeeting.title, generatedDocTextarea.value);
  });

  confirmSaveMeetingBtn.addEventListener("click", async () => {
    if (!pendingDraftMeeting) return;
    pendingDraftMeeting.summaryText = generatedDocTextarea.value;
    if (pendingDraftMeeting._synced) {
      const updated = await Store.updateMeeting(pendingDraftMeeting.id, {
        summaryText: pendingDraftMeeting.summaryText,
      });
      if (updated) pendingDraftMeeting = updated;
    } else {
      pendingDraftMeeting = await Store.createMeeting(pendingDraftMeeting);
    }
    meetings = meetings.filter((m) => m.id !== pendingDraftMeeting.id);
    meetings.unshift(pendingDraftMeeting);
    Store.saveMeetings(meetings);
    renderOverview();
    renderMeetingsList();
    const savedTitle = pendingDraftMeeting.title;
    closeImportModal();
    showToast(`Confirmed & saved "${savedTitle}" to Meetings.`);
  });

  /* ------------------------------------------------------------------------
     6. Floating Top Live Recorder (Same Behavior as Home)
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

  const formatTimer = (s) => {
    const h = String(Math.floor(s / 3600)).padStart(2, "0");
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
    const sec = String(s % 60).padStart(2, "0");
    return `${h}:${m}:${sec}`;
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
  const stopStreams = () => {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
  };
  const resetRecorderUI = () => {
    stopTimer();
    stopStreams();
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

  const openFloatingRecorder = () => {
    floatingRecorder.hidden = false;
    resetRecorderUI();
  };

  openLiveRecorderBtn.addEventListener("click", openFloatingRecorder);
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

  let isDragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  selectAreaBtn.addEventListener("click", () => {
    areaSelectOverlay.hidden = false;
    areaSelectBox.hidden = true;
  });
  areaSelectOverlay.addEventListener("mousedown", (e) => {
    isDragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    areaSelectBox.hidden = false;
    areaSelectBox.style.left = `${dragStartX}px`;
    areaSelectBox.style.top = `${dragStartY}px`;
    areaSelectBox.style.width = "0px";
    areaSelectBox.style.height = "0px";
  });
  window.addEventListener("mousemove", (e) => {
    if (!isDragging) return;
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
    if (!isDragging) return;
    isDragging = false;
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
        const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        const audioTracks = displayStream.getAudioTracks();
        displayStream.getVideoTracks().forEach((t) => t.stop());
        mediaStream =
          audioTracks.length > 0
            ? new MediaStream(audioTracks)
            : await navigator.mediaDevices.getUserMedia({ audio: true });
      } else {
        mediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      }

      mediaRecorder = new MediaRecorder(mediaStream);
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
      };
      mediaRecorder.onstop = () => {
        const dur = formatTimer(elapsedSeconds);
        const blobType = recMode === "audio" ? "audio/webm" : "video/webm";
        const blob = new Blob(recordedChunks, { type: blobType });
        const file = new File([blob], `live-recording-${Date.now()}.webm`, { type: blobType });
        const title = `Live ${recSourceSelect.value} Recording`;
        resetRecorderUI();
        floatingRecorder.hidden = true;
        openImportModal();
        handleSelectedFile(file, title, "Recorded");
        showToast(`Captured ${dur} live recording — click Start Summarizing.`);
      };
      mediaStream.getTracks().forEach((t) =>
        t.addEventListener("ended", () => {
          if (mediaRecorder && mediaRecorder.state !== "inactive") mediaRecorder.stop();
        })
      );

      mediaRecorder.start(500);
      elapsedSeconds = 0;
      recTimerDisplay.textContent = "00:00:00";
      startTimer();
      floatingRecorder.classList.add("is-recording");
      recStartBtn.disabled = true;
      recPauseBtn.disabled = false;
      recStopBtn.disabled = false;
      recStatusText.textContent = `Recording live (${recMode.toUpperCase()} • ${sourceLabel})...`;
    } catch {
      resetRecorderUI();
      recStatusText.textContent = "Permission cancelled or denied. Allow mic/screen access to record.";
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

  // Auto-open recorder if navigated from Meeting Detail "Record Now"
  if (params.get("record") === "1") {
    openFloatingRecorder();
  }

  // Initial render (instant from cache, then synced with live backend)
  renderOverview();
  renderMeetingsList();
  Store.fetchMeetings().then((res) => {
    if (res.live) {
      meetings = res.meetings;
      renderOverview();
      renderMeetingsList();
      checkUpcomingReminders();
    }
  });
});
