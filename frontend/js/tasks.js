/* ==========================================================================
   Clario — Tasks Management & AI Commitment Detector Engine (Pure JS)
   Covers:
   1. Task Overview (Total, Pending, In Progress, Completed with symbols)
   2. Live Search + Global Filters + Per-Meeting Sub-Filters
   3. Per-Meeting Checkboxes & Inline Status Management
   4. Automatic Deadline Tracking & Urgency Highlighting
   5. Task Details Modal (Edit/Delete/Source Meeting Link)
   6. Deadline Reminder Notifications
   7. AI Commitment Detector (Suggestions + Live Transcript Classifier)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", async () => {
  const Store = window.ClarioStore;
  const API = window.ClarioAPI;

  const authedUser = API?.requireAuth ? await API.requireAuth() : null;
  if (API?.requireAuth && !authedUser) return;

  const currentUserName = () =>
    (authedUser && (authedUser.full_name || authedUser.name)) ||
    API?.getStoredUser?.()?.name ||
    "Unassigned";

  let meetings = Store.loadMeetings();

  let globalFilter = "all"; // "all" | "Pending" | "In Progress" | "Completed"
  let searchQuery = "";
  const perMeetingFilter = {}; // { [meetingId]: "all" | "Pending" | "In Progress" | "Completed" }

  let editingRef = null; // { meetingId, taskId }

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
     Deadline Urgency Engine (Computes Overdue / Due Soon / Upcoming)
  ------------------------------------------------------------------------ */
  const getDeadlineStatus = (task) => {
    if (task.status === "Completed") {
      return { level: "done", label: `Done (${task.dueDate})`, sortScore: 999 };
    }
    if (!task.dueIso) {
      return { level: "normal", label: task.dueDate || "No deadline", sortScore: 500 };
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(`${task.dueIso}T00:00:00`);
    if (Number.isNaN(due.getTime())) {
      return { level: "normal", label: task.dueDate || "Scheduled", sortScore: 500 };
    }

    const diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays < 0) {
      const overdueDays = Math.abs(diffDays);
      return {
        level: "overdue",
        label: `Overdue by ${overdueDays}d • Important`,
        sortScore: diffDays, // negative sorts first!
      };
    }
    if (diffDays === 0) {
      return { level: "soon", label: "Due Today • Urgent", sortScore: 0 };
    }
    if (diffDays === 1) {
      return { level: "soon", label: "Due Tomorrow • Important", sortScore: 1 };
    }
    if (diffDays === 2) {
      return { level: "soon", label: "Due in 2 days • Approaching", sortScore: 2 };
    }
    return { level: "normal", label: `Due ${task.dueDate} (${diffDays}d)`, sortScore: diffDays };
  };

  const getAllTasksFlat = () => {
    const out = [];
    meetings.forEach((m) => {
      (m.tasks || []).forEach((t) => {
        out.push({ task: t, meeting: m, deadline: getDeadlineStatus(t) });
      });
    });
    return out;
  };

  /* ------------------------------------------------------------------------
     1. Render 4 Overview Cards + Reminder Count
  ------------------------------------------------------------------------ */
  const statTotalTasks = document.getElementById("statTotalTasks");
  const statPendingTasks = document.getElementById("statPendingTasks");
  const statInProgressTasks = document.getElementById("statInProgressTasks");
  const statCompletedTasks = document.getElementById("statCompletedTasks");
  const statDeadlineSummary = document.getElementById("statDeadlineSummary");
  const statCompletionRate = document.getElementById("statCompletionRate");
  const reminderCountBadge = document.getElementById("reminderCountBadge");

  const renderOverviewStats = () => {
    const all = getAllTasksFlat();
    const total = all.length;
    const pending = all.filter((x) => x.task.status === "Pending").length;
    const inProgress = all.filter((x) => x.task.status === "In Progress").length;
    const completed = all.filter((x) => x.task.status === "Completed").length;

    const overdue = all.filter((x) => x.deadline.level === "overdue").length;
    const dueSoon = all.filter((x) => x.deadline.level === "soon").length;
    const reminderTotal = overdue + dueSoon;
    const rate = total ? Math.round((completed / total) * 100) : 0;

    statTotalTasks.textContent = String(total);
    statPendingTasks.textContent = String(pending);
    statInProgressTasks.textContent = String(inProgress);
    statCompletedTasks.textContent = String(completed);
    statDeadlineSummary.textContent = `${overdue} overdue • ${dueSoon} due soon`;
    statCompletionRate.textContent = `${rate}% completion rate`;

    reminderCountBadge.textContent = String(reminderTotal);
    reminderCountBadge.classList.toggle("is-zero", reminderTotal === 0);
  };

  /* ------------------------------------------------------------------------
     2. Render Per-Meeting Task Groups (With Checkboxes & Deadline Highlighting)
  ------------------------------------------------------------------------ */
  const meetingTaskGroups = document.getElementById("meetingTaskGroups");
  const tasksSearchInput = document.getElementById("tasksSearchInput");
  const tasksSearchForm = document.getElementById("tasksSearchForm");
  const globalFilterBtns = document.querySelectorAll("[data-global-filter]");
  const statFilterCards = document.querySelectorAll("[data-stat-filter]");

  const syncGlobalFilterUI = (filterValue) => {
    globalFilter = filterValue;
    globalFilterBtns.forEach((b) =>
      b.classList.toggle("active", b.dataset.globalFilter === globalFilter)
    );
    statFilterCards.forEach((c) =>
      c.classList.toggle("is-selected", c.dataset.statFilter === globalFilter)
    );
    renderMeetingTaskGroups();
  };

  globalFilterBtns.forEach((btn) =>
    btn.addEventListener("click", () => syncGlobalFilterUI(btn.dataset.globalFilter))
  );
  statFilterCards.forEach((card) =>
    card.addEventListener("click", () => syncGlobalFilterUI(card.dataset.statFilter))
  );

  tasksSearchInput.addEventListener("input", () => {
    searchQuery = tasksSearchInput.value.trim().toLowerCase();
    renderMeetingTaskGroups();
  });
  tasksSearchForm.addEventListener("submit", (e) => {
    e.preventDefault();
    searchQuery = tasksSearchInput.value.trim().toLowerCase();
    renderMeetingTaskGroups();
  });

  const renderMeetingTaskGroups = () => {
    meetingTaskGroups.innerHTML = "";
    let totalRenderedTasks = 0;

    meetings.forEach((mtg) => {
      const allTasks = mtg.tasks || [];
      if (allTasks.length === 0) return;

      const localFilter = perMeetingFilter[mtg.id] || "all";

      // Counts inside this meeting
      const countAll = allTasks.length;
      const countPending = allTasks.filter((t) => t.status === "Pending").length;
      const countInProg = allTasks.filter((t) => t.status === "In Progress").length;
      const countDone = allTasks.filter((t) => t.status === "Completed").length;

      // Apply global filter, per-meeting filter, and search query
      let visibleTasks = allTasks.filter((t) => {
        const matchGlobal = globalFilter === "all" || t.status === globalFilter;
        const matchLocal = localFilter === "all" || t.status === localFilter;
        const matchSearch =
          !searchQuery ||
          t.title.toLowerCase().includes(searchQuery) ||
          (t.description || "").toLowerCase().includes(searchQuery) ||
          (t.assignee || "").toLowerCase().includes(searchQuery) ||
          (t.priority || "").toLowerCase().includes(searchQuery) ||
          mtg.title.toLowerCase().includes(searchQuery);
        return matchGlobal && matchLocal && matchSearch;
      });

      // If searching or filtering globally and zero tasks match this meeting, hide empty group
      if (visibleTasks.length === 0 && (searchQuery || globalFilter !== "all")) {
        return;
      }

      // Sort by deadline importance (Overdue -> Due Today -> Due Soon -> Upcoming -> Done)
      visibleTasks = visibleTasks
        .map((t) => ({ task: t, dl: getDeadlineStatus(t) }))
        .sort((a, b) => a.dl.sortScore - b.dl.sortScore);

      totalRenderedTasks += visibleTasks.length;

      const card = document.createElement("article");
      card.className = "meeting-group-card";
      card.innerHTML = `
        <div class="meeting-group-head">
          <div class="meeting-group-title-wrap">
            <span class="recent-dot" aria-hidden="true"></span>
            <a href="meeting-detail.html?id=${encodeURIComponent(mtg.id)}"></a>
            <span class="meeting-group-date">${mtg.dateLabel}</span>
          </div>
          <div class="group-mini-tabs">
            <button type="button" class="group-mini-tab ${localFilter === "all" ? "active" : ""}" data-mf="all">All (${countAll})</button>
            <button type="button" class="group-mini-tab ${localFilter === "Pending" ? "active" : ""}" data-mf="Pending">Pending (${countPending})</button>
            <button type="button" class="group-mini-tab ${localFilter === "In Progress" ? "active" : ""}" data-mf="In Progress">In Progress (${countInProg})</button>
            <button type="button" class="group-mini-tab ${localFilter === "Completed" ? "active" : ""}" data-mf="Completed">Completed (${countDone})</button>
          </div>
        </div>
        <div class="group-tasks-list"></div>
      `;

      card.querySelector(".meeting-group-title-wrap a").textContent = mtg.title;

      card.querySelectorAll(".group-mini-tab").forEach((tabBtn) => {
        tabBtn.addEventListener("click", () => {
          perMeetingFilter[mtg.id] = tabBtn.dataset.mf;
          renderMeetingTaskGroups();
        });
      });

      const listEl = card.querySelector(".group-tasks-list");
      if (visibleTasks.length === 0) {
        listEl.innerHTML = `<div class="empty-meetings-box" style="padding:18px 8px;">No ${localFilter.toLowerCase()} tasks in this meeting.</div>`;
      } else {
        visibleTasks.forEach(({ task, dl }) => {
          const row = document.createElement("div");
          const rowUrgencyCls =
            dl.level === "overdue"
              ? "deadline-critical"
              : dl.level === "soon"
              ? "deadline-soon"
              : "";
          const dlBadgeCls =
            dl.level === "overdue" ? "overdue" : dl.level === "soon" ? "soon" : "normal";
          const prioCls =
            task.priority === "Urgent"
              ? "urgent"
              : task.priority === "Important"
              ? "important"
              : "";

          row.className = `task-item-row ${rowUrgencyCls}`;
          row.innerHTML = `
            <input type="checkbox" class="task-checkbox" aria-label="Mark task completed" ${
              task.status === "Completed" ? "checked" : ""
            } />
            <div class="task-main-info" role="button" tabindex="0">
              <div class="task-title-line">
                <span class="task-title-text ${task.status === "Completed" ? "is-done" : ""}"></span>
                <span class="deadline-flag ${dlBadgeCls}">${dl.label}</span>
              </div>
              <div class="task-sub-meta">
                <span>Meeting: <strong>${mtg.title}</strong></span>
                <span>Assignee: <strong>${task.assignee}</strong></span>
                <span>Deadline: <strong>${task.dueDate}</strong></span>
              </div>
            </div>
            <div class="task-right-controls">
              <span class="task-prio-pill ${prioCls}">${task.priority}</span>
              <select class="task-status-select" aria-label="Update task status">
                <option value="Pending" ${task.status === "Pending" ? "selected" : ""}>Pending</option>
                <option value="In Progress" ${task.status === "In Progress" ? "selected" : ""}>In Progress</option>
                <option value="Completed" ${task.status === "Completed" ? "selected" : ""}>Completed</option>
              </select>
              <button type="button" class="task-detail-open-btn">Details</button>
            </div>
          `;

          row.querySelector(".task-title-text").textContent = task.title;

          // Checkbox toggle -> immediate UI update + live PATCH /api/v1/tasks/{id}
          row.querySelector(".task-checkbox").addEventListener("change", async (e) => {
            const checked = e.target.checked;
            const prevStatus = task.status;
            const prevCompleted = task.completed;
            const nextStatus = checked ? "Completed" : "Pending";
            task.status = nextStatus;
            task.completed = checked;
            renderAll();
            try {
              await Store.updateTask(task.id, { status: nextStatus, completed: checked });
              await refreshFromBackend();
              showToast(
                checked ? `Completed "${task.title}"` : `Moved "${task.title}" back to Pending`
              );
            } catch (err) {
              task.status = prevStatus;
              task.completed = prevCompleted;
              renderAll();
              showToast(err.message || "Could not update task.");
            }
          });

          // Inline Status dropdown -> immediate UI update + live PATCH /api/v1/tasks/{id}
          row.querySelector(".task-status-select").addEventListener("change", async (e) => {
            const nextStatus = e.target.value;
            const prevStatus = task.status;
            const prevCompleted = task.completed;
            task.status = nextStatus;
            task.completed = nextStatus === "Completed";
            renderAll();
            try {
              await Store.updateTask(task.id, {
                status: nextStatus,
                completed: nextStatus === "Completed",
              });
              await refreshFromBackend();
              showToast(`Updated "${task.title}" → ${nextStatus}`);
            } catch (err) {
              task.status = prevStatus;
              task.completed = prevCompleted;
              renderAll();
              showToast(err.message || "Could not update status.");
            }
          });

          // Open Task Details Modal
          const openDetails = () => openTaskDetailModal(mtg.id, task.id);
          row.querySelector(".task-main-info").addEventListener("click", openDetails);
          row.querySelector(".task-detail-open-btn").addEventListener("click", openDetails);

          listEl.appendChild(row);
        });
      }

      meetingTaskGroups.appendChild(card);
    });

    if (totalRenderedTasks === 0) {
      const emptyMsg =
        meetings.length === 0
          ? 'No meetings or tasks yet. Go to <a href="meetings.html" style="text-decoration:underline;font-weight:600;">Meetings</a> to record, import, or schedule your first meeting!'
          : 'No tasks match your current search or filter. Try clearing the search or clicking <strong>+ New Task</strong>.';
      meetingTaskGroups.innerHTML = `
        <div class="meeting-group-card">
          <div class="empty-meetings-box">${emptyMsg}</div>
        </div>
      `;
    }
  };

  /* ------------------------------------------------------------------------
     4. Task Details Modal (Edit / Delete / Source Meeting Link)
  ------------------------------------------------------------------------ */
  const taskDetailBackdrop = document.getElementById("taskDetailBackdrop");
  const closeTaskDetailBtn = document.getElementById("closeTaskDetailBtn");
  const taskDetailForm = document.getElementById("taskDetailForm");
  const deleteTaskBtn = document.getElementById("deleteTaskBtn");

  const openTaskDetailModal = (meetingId, taskId) => {
    const mtg = meetings.find((m) => m.id === meetingId);
    if (!mtg) return;
    const task = (mtg.tasks || []).find((t) => t.id === taskId);
    if (!task) return;

    editingRef = { meetingId, taskId };
    document.getElementById("taskDetailModalTitle").textContent = "Task Details";
    document.getElementById("taskDetailSourceLine").textContent = `Source Meeting: ${mtg.title} (${mtg.dateLabel})`;
    document.getElementById("detailTaskTitle").value = task.title;
    document.getElementById("detailTaskDesc").value = task.description || "";
    document.getElementById("detailTaskAssignee").value = task.assignee || "";
    document.getElementById("detailTaskDeadline").value = task.dueIso || Store.offsetDateIso(1);
    document.getElementById("detailTaskPriority").value = task.priority || "Medium";
    document.getElementById("detailTaskStatus").value = task.status || "Pending";
    document.getElementById("detailSourceMeetingLink").href = `meeting-detail.html?id=${encodeURIComponent(mtg.id)}`;

    const quoteWrap = document.getElementById("detailQuoteWrap");
    if (task.sourceQuote) {
      quoteWrap.hidden = false;
      quoteWrap.textContent = `Transcript Evidence (${task.sourceTime || "Timestamp"}): "${task.sourceQuote}"`;
    } else {
      quoteWrap.hidden = true;
    }

    taskDetailBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  };

  const closeTaskDetailModal = () => {
    taskDetailBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
    editingRef = null;
  };

  closeTaskDetailBtn.addEventListener("click", closeTaskDetailModal);
  taskDetailBackdrop.addEventListener("click", (e) => {
    if (e.target === taskDetailBackdrop) closeTaskDetailModal();
  });

  taskDetailForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!editingRef) return;

    const dueIso = document.getElementById("detailTaskDeadline").value;
    const status = document.getElementById("detailTaskStatus").value;
    const patch = {
      title: document.getElementById("detailTaskTitle").value.trim(),
      description: document.getElementById("detailTaskDesc").value.trim(),
      assignee: document.getElementById("detailTaskAssignee").value.trim() || "Unassigned",
      dueIso,
      dueDate: Store.formatShortDate(dueIso),
      priority: document.getElementById("detailTaskPriority").value,
      status,
      completed: status === "Completed",
    };

    const submitBtn = taskDetailForm.querySelector('button[type="submit"]');
    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Saving...";
      }
      await Store.updateTask(editingRef.taskId, patch);
      closeTaskDetailModal();
      await refreshFromBackend();
      showToast("Task details saved to database.");
    } catch (err) {
      showToast(err.message || "Could not update task.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Save Changes";
      }
    }
  });

  deleteTaskBtn.addEventListener("click", async () => {
    if (!editingRef) return;
    try {
      await Store.deleteTask(editingRef.taskId);
      await refreshFromBackend();
      closeTaskDetailModal();
      showToast("Task deleted from database.");
    } catch (err) {
      showToast(err.message || "Could not delete task.");
    }
  });

  /* ------------------------------------------------------------------------
     5. Add New Task Modal
  ------------------------------------------------------------------------ */
  const addTaskBackdrop = document.getElementById("addTaskBackdrop");
  const openAddTaskModalBtn = document.getElementById("openAddTaskModalBtn");
  const closeAddTaskBtn = document.getElementById("closeAddTaskBtn");
  const createTaskForm = document.getElementById("createTaskForm");
  const createTaskMeeting = document.getElementById("createTaskMeeting");

  const openAddTaskModal = () => {
    if (!meetings || meetings.length === 0) {
      showToast("Create, import, or schedule a meeting first before adding tasks.");
      return;
    }
    createTaskMeeting.innerHTML = "";
    meetings.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.title;
      createTaskMeeting.appendChild(opt);
    });
    document.getElementById("createTaskAssignee").value = currentUserName();
    document.getElementById("createTaskDeadline").value = Store.offsetDateIso(1);
    addTaskBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  };

  const closeAddTaskModal = () => {
    addTaskBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
  };

  openAddTaskModalBtn.addEventListener("click", openAddTaskModal);
  closeAddTaskBtn.addEventListener("click", closeAddTaskModal);
  addTaskBackdrop.addEventListener("click", (e) => {
    if (e.target === addTaskBackdrop) closeAddTaskModal();
  });

  createTaskForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const mtgId = createTaskMeeting.value;
    const mtg = meetings.find((m) => m.id === mtgId) || meetings[0];
    if (!mtg) return;

    const title = document.getElementById("createTaskTitle").value.trim();
    if (!title) return;

    const dueIso = document.getElementById("createTaskDeadline").value || Store.offsetDateIso(1);
    const status = document.getElementById("createTaskStatus").value;

    const submitBtn = createTaskForm.querySelector('button[type="submit"]');
    try {
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Adding...";
      }
      await Store.createTask({
        meetingId: mtg.id,
        title,
        description: document.getElementById("createTaskDesc").value.trim(),
        assignee: document.getElementById("createTaskAssignee").value.trim() || "Unassigned",
        priority: document.getElementById("createTaskPriority").value,
        status,
        dueIso,
        dueDate: Store.formatShortDate(dueIso),
      });
      createTaskForm.reset();
      closeAddTaskModal();
      await refreshFromBackend();
      showToast(`Added "${title}" to ${mtg.title}.`);
    } catch (err) {
      showToast(err.message || "Could not create task.");
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Add Task";
      }
    }
  });

  /* ------------------------------------------------------------------------
     6. Reminders & Ignored Casual Discussion Lines Modal + Auto Popup
  ------------------------------------------------------------------------ */
  const infoModalBackdrop = document.getElementById("infoModalBackdrop");
  const closeInfoModalBtn = document.getElementById("closeInfoModalBtn");
  const infoModalTitle = document.getElementById("infoModalTitle");
  const infoModalSubtitle = document.getElementById("infoModalSubtitle");
  const infoModalList = document.getElementById("infoModalList");

  const deadlineAlertPopup = document.getElementById("deadlineAlertPopup");
  const deadlineAlertTitle = document.getElementById("deadlineAlertTitle");
  const deadlineAlertBody = document.getElementById("deadlineAlertBody");

  const closeInfoModal = () => {
    infoModalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
  };

  closeInfoModalBtn.addEventListener("click", closeInfoModal);
  infoModalBackdrop.addEventListener("click", (e) => {
    if (e.target === infoModalBackdrop) closeInfoModal();
  });

  const openRemindersModal = () => {
    const urgentDeadlines = getAllTasksFlat()
      .filter((x) => x.deadline.level === "overdue" || x.deadline.level === "soon")
      .sort((a, b) => a.deadline.sortScore - b.deadline.sortScore);

    infoModalTitle.textContent = "Deadline Reminder Notifications";
    infoModalSubtitle.textContent =
      "Overdue and approaching tasks prioritized by deadline urgency.";
    infoModalList.innerHTML = "";

    if (urgentDeadlines.length === 0) {
      infoModalList.innerHTML = `<p style="color:#9e9e9e;font-size:0.88rem;">All caught up! No overdue or approaching deadlines right now.</p>`;
    } else {
      urgentDeadlines.forEach(({ task, meeting, deadline }) => {
        const div = document.createElement("div");
        div.className = "breakdown-item";
        div.innerHTML = `
          <div>
            <strong></strong>
            <small>${meeting.title} &bull; ${task.assignee} &bull; ${deadline.label}</small>
          </div>
          <button type="button" class="btn-primary-white" style="height:30px;padding:0 12px;font-size:0.76rem;">Mark Done</button>
        `;
        div.querySelector("strong").textContent = task.title;
        div.querySelector("button").addEventListener("click", async () => {
          try {
            await Store.updateTask(task.id, { status: "Completed", completed: true });
            await refreshFromBackend();
            openRemindersModal();
            showToast(`Marked "${task.title}" completed.`);
          } catch (err) {
            showToast(err.message || "Could not update task.");
          }
        });
        infoModalList.appendChild(div);
      });
    }

    infoModalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  };

  document.getElementById("openRemindersBtn").addEventListener("click", openRemindersModal);

  // Auto-show Deadline Reminder popup once per session if Overdue/Due Today tasks exist
  const checkDeadlinePopup = () => {
    const urgent = getAllTasksFlat().filter(
      (x) => x.deadline.level === "overdue" || x.deadline.sortScore === 0
    );
    if (urgent.length > 0 && !sessionStorage.getItem("clario_deadline_popup_seen")) {
      deadlineAlertTitle.textContent = `${urgent.length} Urgent Deadline${urgent.length === 1 ? "" : "s"} Ahead`;
      deadlineAlertBody.textContent = `"${urgent[0].task.title}" (${urgent[0].deadline.label}) needs attention.`;
      deadlineAlertPopup.hidden = false;
      sessionStorage.setItem("clario_deadline_popup_seen", "1");
    }
  };

  document.getElementById("alertDismissDeadlineBtn").addEventListener("click", () => {
    deadlineAlertPopup.hidden = true;
  });

  document.getElementById("alertInspectDeadlinesBtn").addEventListener("click", () => {
    deadlineAlertPopup.hidden = true;
    openRemindersModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!taskDetailBackdrop.hidden) closeTaskDetailModal();
    else if (!addTaskBackdrop.hidden) closeAddTaskModal();
    else if (!infoModalBackdrop.hidden) closeInfoModal();
  });

  const renderAll = () => {
    renderOverviewStats();
    renderMeetingTaskGroups();
  };

  const refreshFromBackend = async () => {
    meetings = await Store.fetchMeetings();
    renderAll();
  };

  renderAll();
  refreshFromBackend().then(() => {
    setTimeout(checkDeadlinePopup, 600);
  });
});
