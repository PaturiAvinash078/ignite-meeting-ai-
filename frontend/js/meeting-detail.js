/* ==========================================================================
   Clario — Individual Meeting Details Page Logic (Pure JavaScript)
   Powers all 7 sections:
   1. Meeting Information  2. AI Summary  3. Key Discussion Points
   4. Important Decisions  5. Extracted Tasks  6. Full Transcript
   7. Synchronized Audio Playback
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const Store = window.ClarioStore;
  let meetings = Store.loadMeetings();

  const params = new URLSearchParams(window.location.search);
  const meetingId = params.get("id");
  let meeting = meetings.find((m) => m.id === meetingId) || meetings[0];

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

  const persistCurrentMeeting = () => {
    meeting.summaryText = Store.buildPlainTextReport(meeting);
    const idx = meetings.findIndex((m) => m.id === meeting.id);
    if (idx >= 0) meetings[idx] = meeting;
    Store.saveMeetings(meetings);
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
        actionBtn.disabled = true;
        actionBtn.textContent = "Generating...";
        const backendUpdated = await Store.summarizeExistingMeeting(meeting.id);
        if (backendUpdated) {
          meeting = backendUpdated;
        } else {
          const generated = await Store.buildGeneratedMeetingPayload({
            title: meeting.title,
            fileName: `${meeting.title}.${(meeting.format || "wav").toLowerCase()}`,
            fileFormat: meeting.format || "WAV",
            sourceType: meeting.sourceType,
            platform: meeting.platform,
          });
          meeting = Store.normalizeMeeting({ ...generated, id: meeting.id, dateLabel: meeting.dateLabel });
        }
        persistCurrentMeeting();
        actionBtn.disabled = false;
        renderAllSections();
        showToast("Summary, decisions, tasks, and transcript generated!");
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
        task.completed = e.target.checked;
        persistCurrentMeeting();
        await Store.updateTask(task.id, { completed: task.completed });
        renderTasks();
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

  const attachBackendAudioIfAvailable = () => {
    if (!meeting || !meeting.audioUrl) return;
    const ext = (meeting.format || "").toLowerCase();
    if (!["mp3", "wav", "m4a", "ogg", "webm", "mp4", "mov"].includes(ext)) return;
    realAudioEl.src = Store.resolveMediaUrl(meeting.audioUrl);
    hasRealAudio = true;
    audioPlaybackNote.textContent = `Streaming saved backend media: ${meeting.originalFilename || meeting.title}`;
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
    meeting.summary = summaryEditArea.value.trim();
    persistCurrentMeeting();
    await Store.updateMeeting(meeting.id, {
      summary: meeting.summary,
      summaryText: Store.buildPlainTextReport(meeting),
    });
    renderSummary();
    summaryEditWrap.hidden = true;
    detailSummaryText.hidden = false;
    showToast("AI summary updated and saved.");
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

    const payload = {
      title,
      assignee: assigneeInput.value.trim() || "Unassigned",
      priority: prioritySelect.value,
      dueDate: "Upcoming",
      completed: false,
    };
    const created = await Store.createTask(meeting.id, payload);
    meeting.tasks = meeting.tasks || [];
    meeting.tasks.unshift(created || { id: `t-${Date.now()}`, ...payload });
    persistCurrentMeeting();
    titleInput.value = "";
    renderTasks();
    showToast("Added task to meeting.");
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
    if (meeting._synced) {
      window.open(Store.getExportUrl(meeting.id, "txt"), "_blank");
    } else {
      Store.downloadTextFile(meeting.title, Store.buildPlainTextReport(meeting));
    }
  });

  renderAllSections();
  attachBackendAudioIfAvailable();
  if (meetingId) {
    Store.fetchMeeting(meetingId).then((res) => {
      if (res.live && res.meeting) {
        meeting = res.meeting;
        const idx = meetings.findIndex((m) => m.id === meeting.id);
        if (idx >= 0) meetings[idx] = meeting;
        else meetings.unshift(meeting);
        Store.saveMeetings(meetings);
        renderAllSections();
        attachBackendAudioIfAvailable();
      }
    });
  }
});
