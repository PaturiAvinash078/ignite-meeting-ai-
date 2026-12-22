/* ==========================================================================
   Clario — Individual Meeting Details Page Logic (Pure JavaScript)
   Powers all 7 sections:
   1. Meeting Information  2. AI Summary  3. Key Discussion Points
   4. Important Decisions  5. Extracted Tasks  6. Full Transcript
   7. Synchronized Audio Playback
   ========================================================================== */

document.addEventListener("DOMContentLoaded", async () => {
  const Store = window.ClarioStore;
  const params = new URLSearchParams(window.location.search);
  const meetingId = params.get("id");

  let meeting = await Store.fetchMeetingById(meetingId);
  if (!meeting) {
    const all = await Store.fetchMeetings();
    meeting = all[0] || null;
  }

  const toastBanner = document.getElementById("toastBanner");
  let toastTimer = null;
  const showToast = (msg) => {
    if (!toastBanner) return;
    toastBanner.textContent = msg;
    toastBanner.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastBanner.hidden = true;
    }, 3000);
  };

  document.querySelectorAll("[data-coming-soon]").forEach((link) => {
    link.addEventListener("click", (e) => {
      e.preventDefault();
      showToast(`${link.dataset.comingSoon} screen is ready to be developed next!`);
    });
  });

  if (!meeting) {
    document.getElementById("detailTitle").textContent = "Meeting Not Found";
    return;
  }

  const persistSummaryToBackend = async (summary) => {
    try {
      const updated = await Store.updateMeeting(meeting.id, { summary });
      if (updated) meeting = updated;
    } catch {
      meeting.summary = summary;
    }
  };

  /* ------------------------------------------------------------------------
     Audio Playback State (Works with real loaded audio OR synced demo scrubber)
  ------------------------------------------------------------------------ */
  const realAudioEl = document.getElementById("realAudioEl");
  const attachLocalAudioInput = document.getElementById("attachLocalAudioInput");
  const audioPlayBtn = document.getElementById("audioPlayBtn");
  const audioRange = document.getElementById("audioRange");
  const audioCurrentTime = document.getElementById("audioCurrentTime");
  const audioTotalTime = document.getElementById("audioTotalTime");
  const audioPlaybackNote = document.getElementById("audioPlaybackNote");
  const playbackSpeedSelect = document.getElementById("playbackSpeedSelect");

  let hasRealAudio = false;
  let isPlaying = false;
  let currentSec = 0;
  let totalSec = meeting.durationSeconds || 900;
  let simInterval = null;

  const fmtTime = (sec) => {
    const s = Math.max(0, Math.floor(sec));
    const m = String(Math.floor(s / 60)).padStart(2, "0");
    const r = String(s % 60).padStart(2, "0");
    return `${m}:${r}`;
  };

  const highlightTranscriptAt = (sec) => {
    const lines = document.querySelectorAll(".transcript-line");
    let activeEl = null;
    lines.forEach((line) => {
      const lineSec = Number(line.dataset.seconds || 0);
      if (lineSec <= sec) activeEl = line;
      line.classList.remove("is-active");
    });
    if (activeEl) activeEl.classList.add("is-active");
  };

  const syncPlayerUI = () => {
    audioRange.max = String(totalSec);
    audioRange.value = String(Math.min(currentSec, totalSec));
    audioCurrentTime.textContent = fmtTime(currentSec);
    audioTotalTime.textContent = fmtTime(totalSec);
    audioPlayBtn.innerHTML = isPlaying ? "&#10074;&#10074;" : "&#9654;";
    highlightTranscriptAt(currentSec);
  };

  const pausePlayback = () => {
    isPlaying = false;
    clearInterval(simInterval);
    simInterval = null;
    if (hasRealAudio) realAudioEl.pause();
    syncPlayerUI();
  };

  const startPlayback = () => {
    isPlaying = true;
    if (hasRealAudio) {
      realAudioEl.playbackRate = Number(playbackSpeedSelect.value || 1);
      realAudioEl.play().catch(() => {});
    } else {
      clearInterval(simInterval);
      const speed = Number(playbackSpeedSelect.value || 1);
      simInterval = setInterval(() => {
        currentSec += speed;
        if (currentSec >= totalSec) {
          currentSec = totalSec;
          pausePlayback();
        } else {
          syncPlayerUI();
        }
      }, 1000);
    }
    syncPlayerUI();
  };

  const jumpToTimestamp = (seconds) => {
    currentSec = Math.min(seconds, totalSec);
    if (hasRealAudio) realAudioEl.currentTime = currentSec;
    syncPlayerUI();
    showToast(`Jumped audio playback to ${fmtTime(currentSec)}`);
  };

  audioPlayBtn.addEventListener("click", () => {
    if (isPlaying) pausePlayback();
    else startPlayback();
  });

  audioRange.addEventListener("input", () => {
    currentSec = Number(audioRange.value);
    if (hasRealAudio) realAudioEl.currentTime = currentSec;
    syncPlayerUI();
  });

  playbackSpeedSelect.addEventListener("change", () => {
    const rate = Number(playbackSpeedSelect.value || 1);
    if (hasRealAudio) {
      realAudioEl.playbackRate = rate;
    } else if (isPlaying) {
      startPlayback();
    }
  });

  attachLocalAudioInput.addEventListener("change", () => {
    const file = attachLocalAudioInput.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    realAudioEl.src = url;
    hasRealAudio = true;
    audioPlaybackNote.textContent = `Playing local file: ${file.name}`;
    realAudioEl.addEventListener(
      "loadedmetadata",
      () => {
        totalSec = Math.max(1, Math.floor(realAudioEl.duration));
        currentSec = 0;
        syncPlayerUI();
      },
      { once: true }
    );
    realAudioEl.addEventListener("timeupdate", () => {
      currentSec = realAudioEl.currentTime;
      syncPlayerUI();
    });
    realAudioEl.addEventListener("ended", pausePlayback);
    showToast(`Loaded "${file.name}" into Audio Playback.`);
  });

  // Auto-attach REAL backend stored audio/video file if present for this meeting!
  const attachStoredBackendAudio = () => {
    const remoteAudioUrl = Store.resolveAudioUrl(meeting);
    if (!remoteAudioUrl) return;
    realAudioEl.src = remoteAudioUrl;
    hasRealAudio = true;
    audioPlaybackNote.textContent = `Streaming saved meeting media (${meeting.format})`;
    realAudioEl.addEventListener(
      "loadedmetadata",
      () => {
        if (Number.isFinite(realAudioEl.duration) && realAudioEl.duration > 0) {
          totalSec = Math.max(1, Math.floor(realAudioEl.duration));
          syncPlayerUI();
        }
      },
      { once: true }
    );
    realAudioEl.addEventListener("timeupdate", () => {
      currentSec = realAudioEl.currentTime;
      syncPlayerUI();
    });
    realAudioEl.addEventListener("ended", pausePlayback);
  };

  /* ------------------------------------------------------------------------
     Render All 7 Sections
  ------------------------------------------------------------------------ */
  let urgentFilterOnly = false;
  let transcriptQuery = "";

  const renderMeetingHeader = () => {
    document.title = `Clario — ${meeting.title}`;
    document.getElementById("detailTitle").textContent = meeting.title;
    document.getElementById("infoDate").textContent = meeting.dateLabel;
    document.getElementById("infoSource").textContent = `${meeting.sourceType} • ${meeting.format}`;
    document.getElementById("infoPlatform").textContent = `${meeting.platform} • ${meeting.duration}`;
    document.getElementById("infoParticipants").textContent = (meeting.participants || []).join(", ");

    const badge = document.getElementById("detailStatusBadge");
    badge.textContent = meeting.status;
    badge.className = `status-pill-badge ${
      meeting.status === "Completed"
        ? "is-completed"
        : meeting.status === "Upcoming"
        ? "is-upcoming"
        : "is-pending"
    }`;

    const actionBtn = document.getElementById("detailActionBtn");
    if (meeting.status === "Pending") {
      actionBtn.hidden = false;
      actionBtn.textContent = "Generate Summary Now";
      actionBtn.onclick = async () => {
        try {
          actionBtn.disabled = true;
          actionBtn.textContent = "Generating...";
          meeting = await Store.summarizeExistingMeeting(meeting.id);
          renderAllSections();
          showToast("Summary, decisions, tasks, and transcript generated & saved!");
        } catch (err) {
          showToast(err.message || "Could not generate summary.");
        } finally {
          actionBtn.disabled = false;
        }
      };
    } else if (meeting.status === "Upcoming") {
      actionBtn.hidden = false;
      actionBtn.textContent = "Start Recording This Meeting";
      actionBtn.onclick = () => {
        window.location.href = "meetings.html?record=1";
      };
    } else {
      actionBtn.hidden = true;
    }
  };

  const renderSummary = () => {
    const summaryEl = document.getElementById("detailSummaryText");
    if (meeting.summary) {
      summaryEl.textContent = meeting.summary;
    } else if (meeting.agenda) {
      summaryEl.textContent = `Scheduled Agenda: ${meeting.agenda}`;
    } else {
      summaryEl.textContent = "No AI summary generated yet. Click 'Generate Summary Now' above to process this meeting.";
    }
  };

  const renderDiscussionPoints = () => {
    const container = document.getElementById("discussionPointsList");
    container.innerHTML = "";
    const pts = meeting.discussionPoints || [];
    if (pts.length === 0) {
      container.innerHTML = `<p style="font-size:0.86rem;color:#8e8e8e;">No discussion points available yet.</p>`;
      return;
    }
    pts.forEach((pt) => {
      const div = document.createElement("div");
      div.className = "point-item";
      div.innerHTML = `
        <div>
          <button type="button" class="time-jump-btn">${pt.time}</button>
          <strong></strong>
        </div>
        <p></p>
      `;
      div.querySelector("strong").textContent = pt.topic;
      div.querySelector("p").textContent = pt.detail;
      div.querySelector(".time-jump-btn").addEventListener("click", () => jumpToTimestamp(pt.seconds || 0));
      container.appendChild(div);
    });
  };

  const renderDecisions = () => {
    const container = document.getElementById("decisionsList");
    const countEl = document.getElementById("decisionsCountBadge");
    const list = meeting.decisions || [];
    countEl.textContent = `${list.length} Decision${list.length === 1 ? "" : "s"}`;
    container.innerHTML = "";

    if (list.length === 0) {
      container.innerHTML = `<p style="font-size:0.86rem;color:#8e8e8e;">No recorded decisions yet.</p>`;
      return;
    }
    list.forEach((d) => {
      const div = document.createElement("div");
      div.className = "decision-item";
      div.innerHTML = `
        <div>
          <button type="button" class="time-jump-btn">${d.time}</button>
          <strong></strong>
        </div>
        <small>Owner: ${d.owner || "Team"}</small>
      `;
      div.querySelector("strong").textContent = d.text;
      div.querySelector(".time-jump-btn").addEventListener("click", () => jumpToTimestamp(d.seconds || 0));
      container.appendChild(div);
    });
  };

  const renderTasks = () => {
    const container = document.getElementById("detailTasksList");
    container.innerHTML = "";
    let tasks = meeting.tasks || [];
    if (urgentFilterOnly) {
      tasks = tasks.filter((t) => t.priority === "Urgent" || t.priority === "Important");
    }

    if (tasks.length === 0) {
      container.innerHTML = `<p style="font-size:0.86rem;color:#8e8e8e;">No tasks in this view. Add one below!</p>`;
      return;
    }

    tasks.forEach((task) => {
      const row = document.createElement("div");
      row.className = "breakdown-item";
      const prioCls =
        task.priority === "Urgent" ? "urgent" : task.priority === "Important" ? "important" : "";

      row.innerHTML = `
        <label class="task-check-row">
          <input type="checkbox" ${task.completed ? "checked" : ""} />
          <div>
            <strong class="${task.completed ? "task-done-text" : ""}"></strong>
            <small>${task.assignee} &bull; Due: ${task.dueDate}</small>
          </div>
        </label>
        <span class="priority-badge ${prioCls}">${task.priority}</span>
      `;
      row.querySelector("strong").textContent = task.title;
      row.querySelector("input").addEventListener("change", async (e) => {
        const checked = e.target.checked;
        try {
          const updated = await Store.updateTask(task.id, {
            completed: checked,
            status: checked ? "Completed" : "Pending",
          });
          task.completed = updated.completed;
          task.status = updated.status;
          renderTasks();
        } catch (err) {
          showToast(err.message || "Could not update task.");
        }
      });
      container.appendChild(row);
    });
  };

  const renderTranscript = () => {
    const container = document.getElementById("fullTranscriptList");
    container.innerHTML = "";
    const q = transcriptQuery.toLowerCase();
    const lines = (meeting.transcript || []).filter(
      (tr) =>
        !q ||
        (tr.speaker || "").toLowerCase().includes(q) ||
        (tr.text || "").toLowerCase().includes(q)
    );

    if (lines.length === 0) {
      container.innerHTML = `<p style="font-size:0.86rem;color:#8e8e8e;">${
        q ? `No transcript lines matched "${transcriptQuery}".` : "Transcript not generated yet."
      }</p>`;
      return;
    }

    lines.forEach((tr) => {
      const div = document.createElement("div");
      div.className = "transcript-line";
      div.dataset.seconds = String(tr.seconds || 0);
      div.innerHTML = `
        <div>
          <button type="button" class="time-jump-btn">${tr.time}</button>
          <span class="transcript-speaker"></span>
        </div>
        <p></p>
      `;
      div.querySelector(".transcript-speaker").textContent = tr.speaker;
      div.querySelector("p").textContent = tr.text;
      div.querySelector(".time-jump-btn").addEventListener("click", () => jumpToTimestamp(tr.seconds || 0));
      container.appendChild(div);
    });
  };

  const renderAllSections = () => {
    totalSec = meeting.durationSeconds || 900;
    renderMeetingHeader();
    renderSummary();
    renderDiscussionPoints();
    renderDecisions();
    renderTasks();
    renderTranscript();
    syncPlayerUI();
  };

  /* ------------------------------------------------------------------------
     Interactive Handlers (Edit Summary, Filter/Add Tasks, Transcript Search, Export)
  ------------------------------------------------------------------------ */
  const editSummaryBtn = document.getElementById("editSummaryBtn");
  const summaryEditWrap = document.getElementById("summaryEditWrap");
  const summaryEditArea = document.getElementById("summaryEditArea");
  const detailSummaryText = document.getElementById("detailSummaryText");

  editSummaryBtn.addEventListener("click", () => {
    summaryEditArea.value = meeting.summary || "";
    detailSummaryText.hidden = true;
    summaryEditWrap.hidden = false;
  });

  document.getElementById("cancelSummaryEditBtn").addEventListener("click", () => {
    summaryEditWrap.hidden = true;
    detailSummaryText.hidden = false;
  });

  document.getElementById("saveSummaryEditBtn").addEventListener("click", async () => {
    const newSummary = summaryEditArea.value.trim();
    await persistSummaryToBackend(newSummary);
    renderSummary();
    summaryEditWrap.hidden = true;
    detailSummaryText.hidden = false;
    showToast("AI summary updated and saved to database.");
  });

  const urgentOnlyBtn = document.getElementById("urgentOnlyBtn");
  urgentOnlyBtn.addEventListener("click", () => {
    urgentFilterOnly = !urgentFilterOnly;
    urgentOnlyBtn.textContent = urgentFilterOnly ? "Filter: Important & Urgent" : "Filter: All";
    renderTasks();
  });

  document.getElementById("addTaskForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const titleInput = document.getElementById("newTaskTitle");
    const assigneeInput = document.getElementById("newTaskAssignee");
    const prioritySelect = document.getElementById("newTaskPriority");

    const title = titleInput.value.trim();
    if (!title) return;

    try {
      const created = await Store.createTask({
        meetingId: meeting.id,
        title,
        assignee: assigneeInput.value.trim() || "Unassigned",
        priority: prioritySelect.value,
        status: "Pending",
        dueIso: Store.offsetDateIso(2),
      });
      meeting.tasks = meeting.tasks || [];
      meeting.tasks.unshift(created);
      titleInput.value = "";
      renderTasks();
      showToast("Added task to meeting.");
    } catch (err) {
      showToast(err.message || "Could not add task.");
    }
  });

  document.getElementById("transcriptSearchInput").addEventListener("input", (e) => {
    transcriptQuery = e.target.value.trim();
    renderTranscript();
  });

  document.getElementById("copyReportBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(Store.buildPlainTextReport(meeting));
      showToast("Copied complete meeting report to clipboard.");
    } catch {
      showToast("Copy unavailable in this browser context.");
    }
  });

  document.getElementById("downloadReportBtn").addEventListener("click", () => {
    Store.downloadTextFile(meeting.title, Store.buildPlainTextReport(meeting));
  });

  attachStoredBackendAudio();
  renderAllSections();
});
