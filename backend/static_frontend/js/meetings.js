/* ==========================================================================
   Clario — Meetings Homepage Logic (Pure JavaScript)
   Handles: Search, Filters (All/Recent/Completed/Pending/Upcoming),
   Overview Cards & Breakdown Modals, Schedule Meeting + Automatic
   "Meeting Ahead" Popup Notification, Import Modal, and Floating Live Recorder.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", async () => {
  const Store = window.ClarioStore;
  const API = window.ClarioAPI;

  const authedUser = API?.requireAuth ? await API.requireAuth() : null;
  if (API?.requireAuth && !authedUser) return;

  const currentUserName = () =>
    (authedUser && (authedUser.full_name || authedUser.name)) ||
    API?.getStoredUser?.()?.name ||
    "Host";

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
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
          <button type="button" class="meeting-card-rename-btn" title="Rename meeting or uploaded audio/video">Rename</button>
          <button type="button" class="meeting-card-delete-btn" title="Delete this meeting permanently">Delete</button>
          <span class="status-pill-badge ${statusCls}">${mtg.status}</span>
        </div>
      `;

      row.querySelector("h3").textContent = mtg.title;
      row.querySelector("p").textContent = `${mtg.dateLabel} • ${mtg.duration}`;

      row.querySelector(".meeting-card-rename-btn").addEventListener("click", async (e) => {
        e.stopPropagation();
        const nextName = window.prompt("Edit meeting / uploaded audio name:", mtg.title);
        if (nextName === null) return;
        const trimmed = nextName.trim();
        if (!trimmed) {
          showToast("Meeting name cannot be empty.");
          return;
        }
        try {
          await Store.updateMeeting(mtg.id, { title: trimmed });
          await refreshMeetings();
          showToast(`Renamed to "${trimmed}".`);
        } catch (err) {
          showToast(err.message || "Could not rename meeting.");
        }
      });

      row.querySelector(".meeting-card-delete-btn").addEventListener("click", async (e) => {
        e.stopPropagation();
        const ok = window.confirm(
          `Delete "${mtg.title}" permanently?\n\nThis will also remove its summary, transcript, audio file, and associated tasks.`
        );
        if (!ok) return;
        try {
          await Store.deleteMeeting(mtg.id);
          await refreshMeetings();
          showToast(`Deleted "${mtg.title}".`);
        } catch (err) {
          showToast(err.message || "Could not delete meeting.");
        }
      });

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
        const checked = e.target.checked;
        try {
          await Store.updateTask(task.id, {
            completed: checked,
            status: checked ? "Completed" : "Pending",
          });
          await refreshMeetings();
          renderTaskBreakdownModal();
        } catch (err) {
          showToast(err.message || "Could not update task.");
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

  const schedDateInput = document.getElementById("schedDate");
  const schedTimeInput = document.getElementById("schedTime");

  const getLocalTodayIso = () => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  };

  const syncScheduleMinConstraints = () => {
    const todayIso = getLocalTodayIso();
    schedDateInput.min = todayIso;
    if (schedDateInput.value === todayIso) {
      const plusOne = new Date(Date.now() + 60 * 1000);
      schedTimeInput.min = `${String(plusOne.getHours()).padStart(2, "0")}:${String(
        plusOne.getMinutes()
      ).padStart(2, "0")}`;
    } else {
      schedTimeInput.removeAttribute("min");
    }
  };

  schedDateInput.addEventListener("change", syncScheduleMinConstraints);

  const openScheduleModal = () => {
    scheduleErrorMsg.textContent = "";
    const future = new Date(Date.now() + 15 * 60 * 1000);
    const yyyy = future.getFullYear();
    const mm = String(future.getMonth() + 1).padStart(2, "0");
    const dd = String(future.getDate()).padStart(2, "0");
    const hh = String(future.getHours()).padStart(2, "0");
    const min = String(future.getMinutes()).padStart(2, "0");

    schedDateInput.value = `${yyyy}-${mm}-${dd}`;
    schedTimeInput.value = `${hh}:${min}`;
    syncScheduleMinConstraints();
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
    const chosenDate = new Date(scheduledIso);
    if (Number.isNaN(chosenDate.getTime()) || chosenDate.getTime() <= Date.now()) {
      scheduleErrorMsg.textContent =
        "Past dates and times are not allowed. Please choose a future date and time.";
      return;
    }
    const participants = participantsRaw
      ? participantsRaw.split(",").map((s) => s.trim()).filter(Boolean)
      : [currentUserName()];

    const submitBtn = scheduleMeetingForm.querySelector('button[type="submit"]');
    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Saving...";
      }
      await Store.createMeeting({
        title,
        dateLabel: Store.formatIsoToLabel(scheduledIso),
        scheduledIso,
        reminderMinutes,
        sourceType: "Scheduled",
        format: "LIVE",
        duration: "Scheduled",
        durationSeconds: 1800,
        platform,
        participants,
        agenda,
        status: "Upcoming",
      });
      scheduleMeetingForm.reset();
      closeScheduleModal();
      await refreshMeetings();

      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }

      showToast(`Scheduled "${title}" in database.`);
      checkUpcomingReminders();
    } catch (err) {
      scheduleErrorMsg.textContent = err.message || "Could not save scheduled meeting.";
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Save Scheduled Meeting";
      }
    }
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
        Store.updateMeeting(m.id, { notified: true }).catch(() => {});
        showMeetingAheadPopup(m);
      }
    });

    if (changed) Store.saveMeetings(meetings);
  };

  checkUpcomingReminders();
  setInterval(checkUpcomingReminders, 15000);

  /* ------------------------------------------------------------------------
     5 & 6. Unified Import Audio/Video + Floating Top Live Recorder Engine
  ------------------------------------------------------------------------ */
  const refreshMeetings = async () => {
    meetings = await Store.fetchMeetings();
    renderOverview();
    renderMeetingsList();
    checkUpcomingReminders();
  };

  const captureController = window.ClarioCapture
    ? window.ClarioCapture.init({
        onMeetingSaved: refreshMeetings,
        showToast,
      })
    : null;

  const openFloatingRecorder = () => {
    captureController?.openFloatingRecorder();
  };

  // Auto-open recorder if navigated from Meeting Detail "Record Now"
  if (params.get("record") === "1") {
    openFloatingRecorder();
  }

  // Initial render + live backend fetch
  renderOverview();
  renderMeetingsList();
  refreshMeetings();
});
