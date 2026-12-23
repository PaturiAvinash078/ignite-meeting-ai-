/* ==========================================================================
   Clario — Individual Meeting Details Page Logic (Pure JavaScript)
   1. Meeting Info + Inline Edit Name + Re-Analyze Audio with Whisper AI
   2. AI Summary with Direct Click-to-Listen Timestamp Jump
   3. Key Discussion Bullet Points (Quick Look-Through)
   4. Important Decisions (Manual Writing + AI Suggestions)
   5. Extracted Tasks + Export Summary (Word .doc / PDF .pdf / Text .txt)
   6. Full Direct Transcript (Timestamped + Plain Text View)
   7. Synchronized Real Audio Playback
   ========================================================================== */

document.addEventListener("DOMContentLoaded", async () => {
  const Store = window.ClarioStore;
  const API = window.ClarioAPI;

  const authedUser = API?.requireAuth ? await API.requireAuth() : null;
  if (API?.requireAuth && !authedUser) return;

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
    }, 3200);
  };

  if (!meeting) {
    document.getElementById("detailTitle").textContent = "Meeting Not Found";
    return;
  }

  const currentUserName = () => {
    const u = API?.getStoredUser?.();
    return (u && (u.full_name || u.name)) || "Team";
  };

  const defaultOwnerInput = document.getElementById("manualDecisionOwner");
  if (defaultOwnerInput && !defaultOwnerInput.value) {
    defaultOwnerInput.value = currentUserName();
  }
  const newTaskAssigneeEl = document.getElementById("newTaskAssignee");
  if (newTaskAssigneeEl) {
    newTaskAssigneeEl.value = currentUserName();
  }

  /* ------------------------------------------------------------------------
     7. Synchronized Audio Playback (Real Uploaded/Recorded Audio + Auto-Play Jump)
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
  let totalSec = meeting.durationSeconds || 60;
  let simInterval = null;

  const fmtTime = (sec) => {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) {
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
    }
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  };

  const parseTimeToSec = (str) => {
    const parts = String(str || "")
      .trim()
      .split(":")
      .map((n) => parseInt(n, 10))
      .filter((n) => !Number.isNaN(n));
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 1) return parts[0];
    return Math.floor(currentSec);
  };

  const highlightActiveAt = (sec) => {
    const lines = document.querySelectorAll(".transcript-line");
    let activeLine = null;
    lines.forEach((line) => {
      const lineSec = Number(line.dataset.seconds || 0);
      if (lineSec <= sec) activeLine = line;
      line.classList.remove("is-active");
    });
    if (activeLine) activeLine.classList.add("is-active");

    const cards = document.querySelectorAll(".summary-point-card");
    let activeCard = null;
    cards.forEach((card) => {
      const cardSec = Number(card.dataset.seconds || 0);
      if (cardSec <= sec) activeCard = card;
      card.classList.remove("is-playing");
    });
    if (activeCard && isPlaying) activeCard.classList.add("is-playing");
  };

  const syncPlayerUI = () => {
    audioRange.max = String(Math.max(1, totalSec));
    audioRange.value = String(Math.min(currentSec, Math.max(1, totalSec)));
    audioCurrentTime.textContent = fmtTime(currentSec);
    audioTotalTime.textContent = fmtTime(totalSec);
    audioPlayBtn.innerHTML = isPlaying ? "&#10074;&#10074;" : "&#9654;";
    highlightActiveAt(currentSec);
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
      realAudioEl.play().catch(() => {
        showToast("Click the play button on the audio player to start audio.");
      });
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

  const jumpToTimestamp = (seconds, autoPlay = true) => {
    const safeSec = Math.max(0, Number(seconds) || 0);
    currentSec = Math.min(safeSec, Math.max(totalSec, safeSec));
    if (hasRealAudio) {
      const seekAndPlay = () => {
        try {
          realAudioEl.currentTime = safeSec;
        } catch {
          // Ignore seek errors before metadata loads
        }
        if (autoPlay) startPlayback();
        else syncPlayerUI();
      };
      if (realAudioEl.readyState >= 1) {
        seekAndPlay();
      } else {
        realAudioEl.addEventListener("loadedmetadata", seekAndPlay, { once: true });
        realAudioEl.load();
      }
    } else {
      if (autoPlay) startPlayback();
      else syncPlayerUI();
    }
    showToast(`Playing original audio from ${fmtTime(safeSec)}`);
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
    if (hasRealAudio) realAudioEl.playbackRate = rate;
    else if (isPlaying) startPlayback();
  });

  attachLocalAudioInput.addEventListener("change", () => {
    const file = attachLocalAudioInput.files?.[0];
    if (!file) return;
    realAudioEl.src = URL.createObjectURL(file);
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

  const attachStoredBackendAudio = () => {
    const remoteAudioUrl = Store.resolveAudioUrl(meeting);
    if (!remoteAudioUrl) return;
    realAudioEl.src = remoteAudioUrl;
    realAudioEl.preload = "metadata";
    hasRealAudio = true;
    audioPlaybackNote.textContent = `Original ${meeting.format || "Audio"} ready — click any summary point or timestamp to listen`;
    realAudioEl.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(realAudioEl.duration) && realAudioEl.duration > 0) {
        totalSec = Math.max(1, Math.floor(realAudioEl.duration));
        syncPlayerUI();
      }
    });
    realAudioEl.addEventListener("timeupdate", () => {
      currentSec = realAudioEl.currentTime;
      syncPlayerUI();
    });
    realAudioEl.addEventListener("ended", pausePlayback);
  };

  /* ------------------------------------------------------------------------
     Render All 7 Sections (Supports Native Spoken Language + English View)
  ------------------------------------------------------------------------ */
  let urgentFilterOnly = false;
  let transcriptQuery = "";
  let editingDecisionIndex = -1;
  let viewingEnglish = false;

  const getActiveView = () => {
    if (viewingEnglish && meeting.englishTranslation) {
      return {
        ...meeting,
        languageLabel: meeting.englishTranslation.languageLabel || "English (Translated)",
        summary: meeting.englishTranslation.summary || meeting.summary,
        summaryPoints:
          meeting.englishTranslation.summaryPoints && meeting.englishTranslation.summaryPoints.length
            ? meeting.englishTranslation.summaryPoints
            : meeting.summaryPoints,
        discussionPoints:
          meeting.englishTranslation.discussionPoints && meeting.englishTranslation.discussionPoints.length
            ? meeting.englishTranslation.discussionPoints
            : meeting.discussionPoints,
        decisions:
          meeting.englishTranslation.decisions && meeting.englishTranslation.decisions.length
            ? meeting.englishTranslation.decisions
            : meeting.decisions,
        aiSuggestedDecisions:
          meeting.englishTranslation.aiSuggestedDecisions && meeting.englishTranslation.aiSuggestedDecisions.length
            ? meeting.englishTranslation.aiSuggestedDecisions
            : meeting.aiSuggestedDecisions,
        suggestedTasks:
          meeting.englishTranslation.suggestedTasks && meeting.englishTranslation.suggestedTasks.length
            ? meeting.englishTranslation.suggestedTasks
            : meeting.suggestedTasks,
        transcript:
          meeting.englishTranslation.transcript && meeting.englishTranslation.transcript.length
            ? meeting.englishTranslation.transcript
            : meeting.transcript,
      };
    }
    return meeting;
  };

  const renderMeetingHeader = () => {
    const view = getActiveView();
    document.title = `Clario — ${meeting.title}`;
    document.getElementById("detailTitle").textContent = meeting.title;
    document.getElementById("infoDate").textContent = meeting.dateLabel;
    document.getElementById("infoSource").textContent = `${meeting.sourceType} • ${meeting.format} • ${view.languageLabel || "English"}`;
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

    const translateBtn = document.getElementById("translateEnglishBtn");
    if (translateBtn) {
      translateBtn.hidden = meeting.status !== "Completed";
      translateBtn.textContent = viewingEnglish
        ? `Show Original (${meeting.languageLabel || "Spoken"})`
        : "Convert to English";
    }

    const reanalyzeBtn = document.getElementById("reanalyzeAudioBtn");
    const reanalyzeLang = document.getElementById("reanalyzeLangSelect");
    const showReanalyze = Boolean(meeting.audioFilename) && meeting.status === "Completed";
    if (reanalyzeBtn) reanalyzeBtn.hidden = !showReanalyze;
    if (reanalyzeLang) {
      reanalyzeLang.hidden = !showReanalyze;
      if (["auto", "en", "te", "hi"].includes(meeting.language)) {
        reanalyzeLang.value = meeting.language;
      }
    }

    const actionBtn = document.getElementById("detailActionBtn");
    if (meeting.status === "Pending") {
      actionBtn.hidden = false;
      actionBtn.textContent = "Generate Summary Now";
      actionBtn.onclick = async () => {
        await runReanalyze(actionBtn, "Generate Summary Now");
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

  const runReanalyze = async (btn, defaultLabel) => {
    const langSel = document.getElementById("reanalyzeLangSelect");
    const chosenLang = langSel ? langSel.value : "auto";
    try {
      btn.disabled = true;
      btn.textContent = "Transcribing & Detecting Speakers...";
      viewingEnglish = false;
      meeting = await Store.summarizeExistingMeeting(meeting.id, chosenLang);
      renderAllSections();
      showToast(`AI transcribed audio (${meeting.languageLabel}) & detected speakers!`);
    } catch (err) {
      showToast(err.message || "Could not analyze meeting audio.");
    } finally {
      btn.disabled = false;
      btn.textContent = defaultLabel;
    }
  };

  document.getElementById("reanalyzeAudioBtn")?.addEventListener("click", function () {
    runReanalyze(this, "Re-Analyze Audio");
  });

  document.getElementById("translateEnglishBtn")?.addEventListener("click", async function () {
    if (viewingEnglish) {
      viewingEnglish = false;
      renderAllSections();
      showToast(`Switched back to original language (${meeting.languageLabel || "Spoken"}).`);
      return;
    }
    try {
      this.disabled = true;
      this.textContent = "Converting to English...";
      meeting = await Store.translateMeetingToEnglish(meeting.id, false);
      viewingEnglish = true;
      renderAllSections();
      showToast("Converted summary, key points, decisions, tasks & transcript to English!");
    } catch (err) {
      showToast(err.message || "Could not translate meeting to English.");
    } finally {
      this.disabled = false;
      this.textContent = viewingEnglish
        ? `Show Original (${meeting.languageLabel || "Spoken"})`
        : "Convert to English";
    }
  });

  // 1b. Inline Rename Meeting / Uploaded Audio or Video
  const titleDisplayWrap = document.getElementById("titleDisplayWrap");
  const renameMeetingForm = document.getElementById("renameMeetingForm");
  const renameMeetingInput = document.getElementById("renameMeetingInput");

  document.getElementById("editTitleBtn").addEventListener("click", () => {
    renameMeetingInput.value = meeting.title || "";
    titleDisplayWrap.hidden = true;
    renameMeetingForm.hidden = false;
    renameMeetingInput.focus();
    renameMeetingInput.select();
  });

  document.getElementById("cancelRenameBtn").addEventListener("click", () => {
    renameMeetingForm.hidden = true;
    titleDisplayWrap.hidden = false;
  });

  renameMeetingForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const newTitle = renameMeetingInput.value.trim();
    if (!newTitle) {
      showToast("Meeting name cannot be empty.");
      return;
    }
    try {
      const updated = await Store.updateMeeting(meeting.id, { title: newTitle });
      if (updated) meeting = updated;
      else meeting.title = newTitle;
      renameMeetingForm.hidden = true;
      titleDisplayWrap.hidden = false;
      renderMeetingHeader();
      showToast(`Renamed meeting to "${meeting.title}".`);
    } catch (err) {
      showToast(err.message || "Could not rename meeting.");
    }
  });

  // 2. AI Summary + Clickable Audio-Linked Summary Points
  const renderSummary = () => {
    const view = getActiveView();
    const summaryEl = document.getElementById("detailSummaryText");
    if (view.summary) {
      summaryEl.textContent = view.summary;
    } else if (meeting.agenda) {
      summaryEl.textContent = `Scheduled Agenda: ${meeting.agenda}`;
    } else {
      summaryEl.textContent =
        "No AI summary generated yet. Click 'Generate Summary Now' above to transcribe and analyze this meeting.";
    }

    const listEl = document.getElementById("summaryPointsList");
    listEl.innerHTML = "";
    const pts =
      view.summaryPoints && view.summaryPoints.length
        ? view.summaryPoints
        : (view.discussionPoints || []).map((p) => ({
            point: p.detail || p.topic,
            time: p.time || "00:00",
            seconds: p.seconds || 0,
          }));

    if (!pts.length) {
      listEl.innerHTML =
        '<p style="font-size:0.84rem;color:#8e8e8e;">No timestamped summary statements available yet.</p>';
      return;
    }

    pts.forEach((sp) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "summary-point-card";
      btn.dataset.seconds = String(sp.seconds || 0);
      btn.title = `Click to listen to this exact statement at ${sp.time || "00:00"}`;
      btn.innerHTML = `
        <span class="listen-jump-chip">&#9654; ${sp.time || "00:00"}</span>
        <span class="summary-point-body"></span>
      `;
      btn.querySelector(".summary-point-body").textContent = sp.point || "";
      btn.addEventListener("click", () => jumpToTimestamp(sp.seconds || 0, true));
      listEl.appendChild(btn);
    });
  };

  // 3. Key Discussion Points (Clean Scannable AI Bullet Points)
  const renderDiscussionPoints = () => {
    const view = getActiveView();
    const container = document.getElementById("discussionPointsList");
    container.innerHTML = "";
    const pts = view.discussionPoints || [];
    if (pts.length === 0) {
      container.innerHTML =
        '<li style="list-style:none;color:#8e8e8e;font-size:0.86rem;">No key discussion bullet points available yet.</li>';
      return;
    }
    pts.forEach((pt) => {
      const li = document.createElement("li");
      const strong = document.createElement("strong");
      strong.textContent = pt.topic ? `${pt.topic}: ` : "";
      const detailSpan = document.createElement("span");
      detailSpan.textContent = pt.detail || "";
      const timeBtn = document.createElement("button");
      timeBtn.type = "button";
      timeBtn.className = "bullet-time-link";
      timeBtn.textContent = `▶ ${pt.time || "00:00"}`;
      timeBtn.addEventListener("click", () => jumpToTimestamp(pt.seconds || 0, true));

      li.appendChild(strong);
      li.appendChild(detailSpan);
      li.appendChild(timeBtn);
      container.appendChild(li);
    });
  };

  // 4. Important Decisions (Manual Entry + Edit/Delete + AI Suggestions)
  const persistDecisions = async (nextDecisions, nextSuggestions = null) => {
    const patch = { decisions: nextDecisions };
    if (nextSuggestions !== null) patch.aiSuggestedDecisions = nextSuggestions;
    try {
      const updated = await Store.updateMeeting(meeting.id, patch);
      if (updated) meeting = updated;
      else {
        meeting.decisions = nextDecisions;
        if (nextSuggestions !== null) meeting.aiSuggestedDecisions = nextSuggestions;
      }
      renderDecisions();
    } catch (err) {
      showToast(err.message || "Could not save decisions.");
    }
  };

  const renderDecisions = () => {
    const view = getActiveView();
    const container = document.getElementById("decisionsList");
    const countEl = document.getElementById("decisionsCountBadge");
    const list = view.decisions || [];
    countEl.textContent = `${list.length} Decision${list.length === 1 ? "" : "s"}`;
    container.innerHTML = "";

    if (list.length === 0) {
      container.innerHTML =
        '<p style="font-size:0.85rem;color:#8e8e8e;">Write a decision above or click "+ Add" on any AI suggestion below.</p>';
    } else {
      list.forEach((d, idx) => {
        const div = document.createElement("div");
        div.className = "decision-item";
        div.innerHTML = `
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
            <div>
              <button type="button" class="time-jump-btn">${d.time || "00:00"}</button>
              <strong></strong>
            </div>
            <div class="decision-item-actions">
              <button type="button" class="decision-mini-btn edit-dec-btn">Edit</button>
              <button type="button" class="decision-mini-btn del-dec-btn">Delete</button>
            </div>
          </div>
          <small>Owner: ${d.owner || "Team"}</small>
        `;
        div.querySelector("strong").textContent = d.text || "";
        div.querySelector(".time-jump-btn").addEventListener("click", () =>
          jumpToTimestamp(d.seconds || parseTimeToSec(d.time), true)
        );
        div.querySelector(".edit-dec-btn").addEventListener("click", () => {
          editingDecisionIndex = idx;
          document.getElementById("manualDecisionText").value = d.text || "";
          document.getElementById("manualDecisionOwner").value = d.owner || currentUserName();
          document.getElementById("manualDecisionTime").value = d.time || "00:00";
          document.getElementById("saveDecisionBtn").textContent = "Update Decision";
          document.getElementById("manualDecisionText").focus();
        });
        div.querySelector(".del-dec-btn").addEventListener("click", async () => {
          const next = list.filter((_, i) => i !== idx);
          await persistDecisions(next);
          showToast("Removed decision.");
        });
        container.appendChild(div);
      });
    }

    // Render AI Suggestions Box
    const sugBox = document.getElementById("aiSuggestionsBox");
    const sugListEl = document.getElementById("aiSuggestionsList");
    const addAllBtn = document.getElementById("addAllSuggestionsBtn");
    const existingSet = new Set(list.map((d) => (d.text || "").trim().toLowerCase()));
    const suggestions = (view.aiSuggestedDecisions || []).filter(
      (s) => s.text && !existingSet.has(s.text.trim().toLowerCase())
    );

    sugListEl.innerHTML = "";
    if (!suggestions.length) {
      sugBox.hidden = false;
      addAllBtn.hidden = true;
      sugListEl.innerHTML =
        '<p style="font-size:0.8rem;color:#8e8e8e;">All AI decision suggestions have been added or none detected yet.</p>';
      return;
    }

    sugBox.hidden = false;
    addAllBtn.hidden = false;
    suggestions.forEach((sug) => {
      const row = document.createElement("div");
      row.className = "ai-suggestion-row";
      row.innerHTML = `
        <p><button type="button" class="bullet-time-link" style="margin-left:0;margin-right:6px;">▶ ${sug.time || "00:00"}</button><span></span></p>
        <div class="ai-suggestion-actions">
          <button type="button" class="decision-mini-btn edit-sug-btn">Edit</button>
          <button type="button" class="btn-primary-white add-sug-btn" style="height:24px;padding:0 9px;font-size:0.72rem;">+ Add</button>
        </div>
      `;
      row.querySelector("p span").textContent = sug.text;
      row.querySelector(".bullet-time-link").addEventListener("click", () =>
        jumpToTimestamp(sug.seconds || 0, true)
      );
      row.querySelector(".edit-sug-btn").addEventListener("click", () => {
        editingDecisionIndex = -1;
        document.getElementById("manualDecisionText").value = sug.text;
        document.getElementById("manualDecisionOwner").value = sug.owner || currentUserName();
        document.getElementById("manualDecisionTime").value = sug.time || "00:00";
        document.getElementById("saveDecisionBtn").textContent = "+ Save Decision";
        document.getElementById("manualDecisionText").focus();
      });
      row.querySelector(".add-sug-btn").addEventListener("click", async () => {
        const next = [...(meeting.decisions || []), { ...sug, owner: sug.owner || currentUserName() }];
        await persistDecisions(next);
        showToast("Added AI suggestion to Important Decisions.");
      });
      sugListEl.appendChild(row);
    });
  };

  document.getElementById("useCurrentTimeBtn").addEventListener("click", () => {
    document.getElementById("manualDecisionTime").value = fmtTime(currentSec);
  });

  document.getElementById("manualDecisionForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const textInput = document.getElementById("manualDecisionText");
    const ownerInput = document.getElementById("manualDecisionOwner");
    const timeInput = document.getElementById("manualDecisionTime");
    const text = textInput.value.trim();
    if (!text) return;

    const timeStr = timeInput.value.trim() || fmtTime(currentSec);
    const entry = {
      text,
      owner: ownerInput.value.trim() || currentUserName(),
      time: timeStr,
      seconds: parseTimeToSec(timeStr),
    };

    const next = [...(meeting.decisions || [])];
    if (editingDecisionIndex >= 0 && editingDecisionIndex < next.length) {
      next[editingDecisionIndex] = entry;
      editingDecisionIndex = -1;
      document.getElementById("saveDecisionBtn").textContent = "+ Save Decision";
    } else {
      next.push(entry);
    }

    await persistDecisions(next);
    textInput.value = "";
    timeInput.value = "";
    showToast("Saved decision to database.");
  });

  document.getElementById("addAllSuggestionsBtn").addEventListener("click", async () => {
    const existing = new Set((meeting.decisions || []).map((d) => (d.text || "").trim().toLowerCase()));
    const toAdd = (meeting.aiSuggestedDecisions || []).filter(
      (s) => s.text && !existing.has(s.text.trim().toLowerCase())
    );
    if (!toAdd.length) return;
    const next = [...(meeting.decisions || []), ...toAdd];
    await persistDecisions(next);
    showToast(`Added ${toAdd.length} AI suggested decision(s).`);
  });

  // 5. Extracted Tasks (Suggested Tasks Confirm/Reject + Confirmed Saved Tasks)
  const renderSuggestedTasks = () => {
    const view = getActiveView();
    const box = document.getElementById("suggestedTasksBox");
    const listEl = document.getElementById("suggestedTasksList");
    const heading = document.getElementById("suggestedTasksHeading");
    if (!box || !listEl) return;

    const suggestions = view.suggestedTasks || [];
    listEl.innerHTML = "";
    if (!suggestions.length) {
      box.hidden = true;
      return;
    }

    box.hidden = false;
    if (heading) {
      heading.textContent = `Suggested Tasks (${suggestions.length}) — Confirm or Reject`;
    }

    suggestions.forEach((st, idx) => {
      const row = document.createElement("div");
      row.className = "ai-suggestion-row";
      row.style.flexDirection = "column";
      row.style.gap = "8px";

      const assigneeVal = st.assignee || "Unassigned";
      const prioCls =
        st.priority === "Urgent" ? "urgent" : st.priority === "Important" ? "important" : "";

      row.innerHTML = `
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;width:100%;">
          <p style="flex:1;">
            ${
              st.sourceTime
                ? `<button type="button" class="bullet-time-link sug-time-btn" style="margin-left:0;margin-right:6px;">▶ ${st.sourceTime}</button>`
                : ""
            }
            <strong class="sug-title"></strong>
          </p>
          <span class="priority-badge ${prioCls}">${st.priority || "Medium"}</span>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;width:100%;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <span style="font-size:0.74rem;color:#9a9a9a;">Assignee:</span>
            <input type="text" class="sug-assignee-input" value="" placeholder="Unassigned" style="height:26px;padding:0 8px;border-radius:6px;border:1px solid rgba(255,255,255,0.18);background:#0a0a0a;color:#fff;font-size:0.76rem;width:130px;" />
            <span style="font-size:0.74rem;color:#9a9a9a;">Due: ${st.dueDate || "Upcoming"}</span>
          </div>
          <div class="ai-suggestion-actions">
            <button type="button" class="decision-mini-btn reject-task-btn">Reject</button>
            <button type="button" class="btn-primary-white confirm-task-btn" style="height:26px;padding:0 10px;font-size:0.74rem;">Confirm &amp; Save</button>
          </div>
        </div>
      `;

      row.querySelector(".sug-title").textContent = st.title || "Untitled Task";
      const assigneeInput = row.querySelector(".sug-assignee-input");
      assigneeInput.value = assigneeVal;

      const timeBtn = row.querySelector(".sug-time-btn");
      if (timeBtn) {
        timeBtn.addEventListener("click", () => jumpToTimestamp(parseTimeToSec(st.sourceTime), true));
      }

      row.querySelector(".confirm-task-btn").addEventListener("click", async (e) => {
        const btn = e.currentTarget;
        try {
          btn.disabled = true;
          btn.textContent = "Saving...";
          const finalAssignee = assigneeInput.value.trim() || "Unassigned";
          const created = await Store.createTask({
            meetingId: meeting.id,
            title: st.title,
            description: st.description || "",
            assignee: finalAssignee,
            priority: st.priority || "Medium",
            status: "Pending",
            dueIso: st.dueIso || Store.offsetDateIso(2),
            dueDate: st.dueDate || "",
            sourceQuote: st.sourceQuote || "",
            sourceTime: st.sourceTime || "",
          });
          meeting.tasks = meeting.tasks || [];
          meeting.tasks.unshift(created);
          const remaining = suggestions.filter((_, i) => i !== idx);
          const updated = await Store.updateMeeting(meeting.id, { suggestedTasks: remaining });
          if (updated) meeting = updated;
          else meeting.suggestedTasks = remaining;
          renderSuggestedTasks();
          renderTasks();
          showToast(`Confirmed & saved task "${created.title}" to Tasks section.`);
        } catch (err) {
          showToast(err.message || "Could not confirm suggested task.");
          btn.disabled = false;
          btn.textContent = "Confirm & Save";
        }
      });

      row.querySelector(".reject-task-btn").addEventListener("click", async () => {
        try {
          const remaining = suggestions.filter((_, i) => i !== idx);
          const updated = await Store.updateMeeting(meeting.id, { suggestedTasks: remaining });
          if (updated) meeting = updated;
          else meeting.suggestedTasks = remaining;
          renderSuggestedTasks();
          showToast("Rejected suggested task.");
        } catch (err) {
          showToast(err.message || "Could not reject task.");
        }
      });

      listEl.appendChild(row);
    });
  };

  document.getElementById("confirmAllTasksBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const suggestions = [...(meeting.suggestedTasks || [])];
    if (!suggestions.length) return;
    try {
      btn.disabled = true;
      btn.textContent = "Confirming...";
      for (const st of suggestions) {
        await Store.createTask({
          meetingId: meeting.id,
          title: st.title,
          description: st.description || "",
          assignee: st.assignee || "Unassigned",
          priority: st.priority || "Medium",
          status: "Pending",
          dueIso: st.dueIso || Store.offsetDateIso(2),
          dueDate: st.dueDate || "",
          sourceQuote: st.sourceQuote || "",
          sourceTime: st.sourceTime || "",
        });
      }
      const updated = await Store.updateMeeting(meeting.id, { suggestedTasks: [] });
      if (updated) meeting = updated;
      renderSuggestedTasks();
      renderTasks();
      showToast(`Confirmed & saved ${suggestions.length} task(s) to Tasks section.`);
    } catch (err) {
      showToast(err.message || "Could not confirm all suggested tasks.");
    } finally {
      btn.disabled = false;
      btn.textContent = "Confirm All";
    }
  });

  const renderTasks = () => {
    renderSuggestedTasks();
    const container = document.getElementById("detailTasksList");
    container.innerHTML = "";
    let tasks = meeting.tasks || [];
    if (urgentFilterOnly) {
      tasks = tasks.filter((t) => t.priority === "Urgent" || t.priority === "Important");
    }

    if (tasks.length === 0) {
      container.innerHTML =
        '<p style="font-size:0.86rem;color:#8e8e8e;">No tasks in this view. Add one below!</p>';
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

  // 6. Full Transcript (Timestamped + Direct Plain Text Mode)
  const fullTranscriptList = document.getElementById("fullTranscriptList");
  const directTranscriptBox = document.getElementById("directTranscriptBox");
  const viewTimestampedBtn = document.getElementById("viewTimestampedBtn");
  const viewDirectTextBtn = document.getElementById("viewDirectTextBtn");

  const renderTranscript = () => {
    const view = getActiveView();
    fullTranscriptList.innerHTML = "";
    const q = transcriptQuery.toLowerCase();
    const lines = (view.transcript || []).filter(
      (tr) =>
        !q ||
        (tr.speaker || "").toLowerCase().includes(q) ||
        (tr.text || "").toLowerCase().includes(q)
    );

    if (directTranscriptBox) {
      directTranscriptBox.value = lines.length
        ? lines.map((tr) => `[${tr.time || "00:00"}] ${tr.speaker || "Speaker"}: ${tr.text || ""}`).join("\n")
        : q
        ? `No transcript lines matched "${transcriptQuery}".`
        : "No speech transcript generated yet.";
    }

    if (lines.length === 0) {
      fullTranscriptList.innerHTML = `<p style="font-size:0.86rem;color:#8e8e8e;">${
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
          <button type="button" class="time-jump-btn">${tr.time || "00:00"}</button>
          <span class="transcript-speaker"></span>
        </div>
        <p></p>
      `;
      div.querySelector(".transcript-speaker").textContent = tr.speaker || "Speaker";
      div.querySelector("p").textContent = tr.text || "";
      div.querySelector(".time-jump-btn").addEventListener("click", () =>
        jumpToTimestamp(tr.seconds || 0, true)
      );
      fullTranscriptList.appendChild(div);
    });
  };

  viewTimestampedBtn.addEventListener("click", () => {
    viewTimestampedBtn.classList.add("active");
    viewDirectTextBtn.classList.remove("active");
    fullTranscriptList.hidden = false;
    directTranscriptBox.hidden = true;
  });

  viewDirectTextBtn.addEventListener("click", () => {
    viewDirectTextBtn.classList.add("active");
    viewTimestampedBtn.classList.remove("active");
    fullTranscriptList.hidden = true;
    directTranscriptBox.hidden = false;
  });

  document.getElementById("copyTranscriptBtn").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(Store.buildPlainTranscriptText(getActiveView()));
      showToast("Copied full direct transcript to clipboard.");
    } catch {
      showToast("Copy unavailable in this browser context.");
    }
  });

  const renderAllSections = () => {
    totalSec = meeting.durationSeconds || 60;
    renderMeetingHeader();
    renderSummary();
    renderDiscussionPoints();
    renderDecisions();
    renderTasks();
    renderTranscript();
    syncPlayerUI();
  };

  /* ------------------------------------------------------------------------
     Edit Summary, Filter/Add Tasks, Transcript Search, Word/PDF/TXT Export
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
    try {
      const updated = await Store.updateMeeting(meeting.id, { summary: newSummary });
      if (updated) meeting = updated;
      else meeting.summary = newSummary;
    } catch {
      meeting.summary = newSummary;
    }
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
      await navigator.clipboard.writeText(Store.buildPlainTextReport(getActiveView()));
      showToast("Copied complete meeting report to clipboard.");
    } catch {
      showToast("Copy unavailable in this browser context.");
    }
  });

  const handleWordExport = () => {
    Store.downloadWordFile(getActiveView());
    showToast(`Downloaded "${meeting.title}" as Microsoft Word (.doc).`);
  };

  const handlePdfExport = () => {
    Store.downloadPdfFile(getActiveView());
    showToast(`Downloaded "${meeting.title}" as PDF (.pdf).`);
  };

  document.getElementById("exportWordBtn")?.addEventListener("click", handleWordExport);
  document.getElementById("downloadWordTopBtn")?.addEventListener("click", handleWordExport);
  document.getElementById("exportPdfBtn")?.addEventListener("click", handlePdfExport);
  document.getElementById("downloadPdfTopBtn")?.addEventListener("click", handlePdfExport);
  document.getElementById("downloadReportBtn")?.addEventListener("click", () => {
    Store.downloadTextFile(meeting.title, Store.buildPlainTextReport(getActiveView()));
    showToast(`Downloaded "${meeting.title}" as Text (.txt).`);
  });

  document.getElementById("deleteMeetingBtn")?.addEventListener("click", async () => {
    const ok = window.confirm(
      `Delete "${meeting.title}" permanently?\n\nThis will also remove its summary, transcript, audio file, and associated tasks.`
    );
    if (!ok) return;
    try {
      await Store.deleteMeeting(meeting.id);
      showToast(`Deleted "${meeting.title}".`);
      setTimeout(() => {
        window.location.href = "meetings.html";
      }, 350);
    } catch (err) {
      showToast(err.message || "Could not delete meeting.");
    }
  });

  attachStoredBackendAudio();
  renderAllSections();
});
