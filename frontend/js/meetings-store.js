/* ==========================================================================
   Clario — Live Backend-Connected Meetings & Tasks Store (Pure JavaScript)
   Uses FastAPI /api/v1/meetings and /api/v1/tasks in real time, with seamless
   localStorage caching if backend is temporarily offline.
   ========================================================================== */

(function (window) {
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

  const getApi = () => window.ClarioAPI || null;

  const formatNowLabel = () => {
    const now = new Date();
    const d = now.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const t = now.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${d} • ${t}`;
  };

  const formatIsoToLabel = (isoStr) => {
    const dt = new Date(isoStr);
    if (Number.isNaN(dt.getTime())) return formatNowLabel();
    const d = dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const t = dt.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${d} • ${t}`;
  };

  const offsetDateIso = (daysOffset) => {
    const dt = new Date();
    dt.setDate(dt.getDate() + daysOffset);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  };

  const formatShortDate = (isoDate) => {
    if (!isoDate) return "No deadline";
    const dt = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(dt.getTime())) return isoDate;
    return dt.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  };

  const normalizeTask = (raw) => {
    const status =
      raw.status === "Completed" || raw.status === "In Progress" || raw.status === "Pending"
        ? raw.status
        : raw.completed
        ? "Completed"
        : "Pending";
    const dueIso = raw.dueIso || offsetDateIso(2);
    return {
      id: raw.id || `t-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      meetingId: raw.meetingId || "",
      title: raw.title || "Untitled Task",
      description: raw.description || "",
      assignee: raw.assignee || "Unassigned",
      priority: raw.priority || "Medium",
      status,
      completed: status === "Completed",
      dueIso,
      dueDate: raw.dueDate || formatShortDate(dueIso),
      sourceQuote: raw.sourceQuote || "",
      sourceTime: raw.sourceTime || "",
    };
  };

  const buildPlainTextReport = (mtg) => {
    const lines = [
      "CLARIO AI — MEETING SUMMARY REPORT",
      "==================================================",
      `Meeting Title : ${mtg.title}`,
      `Date & Time   : ${mtg.dateLabel}`,
      `Source        : ${mtg.sourceType || "Uploaded"} (${mtg.format || "MP4"})`,
      `Platform      : ${mtg.platform || "Clario Workspace"}`,
      `Duration      : ${mtg.duration || "15:00"}`,
      `Participants  : ${(mtg.participants || []).join(", ") || "Team Members"}`,
      `Status        : ${mtg.status}`,
      "",
      "1. AI SUMMARY",
      "--------------------------------------------------",
      mtg.summary || "Summary pending generation.",
      "",
      "2. KEY DISCUSSION POINTS",
      "--------------------------------------------------",
      ...(mtg.discussionPoints || []).map((p) => `- [${p.time}] ${p.topic}: ${p.detail}`),
      "",
      "3. IMPORTANT DECISIONS",
      "--------------------------------------------------",
      ...(mtg.decisions || []).map(
        (d, i) => `${i + 1}. ${d.text} (Owner: ${d.owner} • ${d.time})`
      ),
      "",
      "4. EXTRACTED TASKS",
      "--------------------------------------------------",
      ...(mtg.tasks || []).map(
        (t) =>
          `- [${t.status.toUpperCase()} | ${t.priority}] ${t.title} — ${t.assignee} (Due: ${t.dueDate})`
      ),
      "",
      "5. FULL TRANSCRIPT",
      "--------------------------------------------------",
      ...(mtg.transcript || []).map((tr) => `[${tr.time}] ${tr.speaker}: ${tr.text}`),
    ];
    return lines.join("\n");
  };

  const normalizeMeeting = (raw) => {
    const mtg = {
      id: raw.id || `mtg-${Date.now()}`,
      title: raw.title || "Untitled Meeting",
      dateLabel: raw.dateLabel || formatNowLabel(),
      createdAt: raw.createdAt || new Date().toISOString(),
      scheduledIso: raw.scheduledIso || "",
      reminderMinutes: typeof raw.reminderMinutes === "number" ? raw.reminderMinutes : 10,
      sourceType:
        raw.sourceType ||
        (raw.status === "Upcoming" ? "Scheduled" : raw.format === "WEBM" ? "Recorded" : "Uploaded"),
      format: raw.format || "MP4",
      duration: raw.duration || (raw.status === "Upcoming" ? "Scheduled" : "15:00"),
      durationSeconds: raw.durationSeconds || 900,
      platform: raw.platform || "Clario Workspace",
      participants:
        Array.isArray(raw.participants) && raw.participants.length
          ? raw.participants
          : ["Abhinash", "Team"],
      agenda: raw.agenda || "",
      status: raw.status || "Completed",
      audioFilename: raw.audioFilename || null,
      audioUrl: raw.audioUrl || "",
      language: raw.language || "en",
      languageLabel: raw.languageLabel || "English",
      englishTranslation: raw.englishTranslation || null,
      summary: raw.summary || "",
      summaryPoints: Array.isArray(raw.summaryPoints) ? raw.summaryPoints : [],
      discussionPoints: Array.isArray(raw.discussionPoints) ? raw.discussionPoints : [],
      decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
      aiSuggestedDecisions: Array.isArray(raw.aiSuggestedDecisions) ? raw.aiSuggestedDecisions : [],
      suggestedTasks: Array.isArray(raw.suggestedTasks) ? raw.suggestedTasks.map(normalizeTask) : [],
      tasks: Array.isArray(raw.tasks) ? raw.tasks.map(normalizeTask) : [],
      transcript: Array.isArray(raw.transcript) ? raw.transcript : [],
      summaryText: raw.summaryText || "",
      notified: Boolean(raw.notified),
    };
    if (mtg.status === "Completed" && !mtg.summaryText) {
      mtg.summaryText = buildPlainTextReport(mtg);
    }
    return mtg;
  };

  const loadMeetings = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.map(normalizeMeeting) : [];
    } catch {
      return [];
    }
  };

  const saveMeetings = (list) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  };

  /* ------------------------------------------------------------------------
     LIVE BACKEND API METHODS (Real-Time SQLite Persistence)
  ------------------------------------------------------------------------ */
  const fetchMeetings = async (query = "") => {
    const API = getApi();
    if (API) {
      try {
        const suffix = query ? `?q=${encodeURIComponent(query)}` : "";
        const data = await API.apiFetch(`/meetings${suffix}`, { method: "GET" });
        const normalized = Array.isArray(data) ? data.map(normalizeMeeting) : [];
        if (!query) saveMeetings(normalized);
        return normalized;
      } catch {
        // Fallback to cached local meetings if backend is stopped
      }
    }
    return loadMeetings();
  };

  const fetchMeetingById = async (meetingId) => {
    const API = getApi();
    if (API && meetingId) {
      try {
        const data = await API.apiFetch(`/meetings/${encodeURIComponent(meetingId)}`, {
          method: "GET",
        });
        return normalizeMeeting(data);
      } catch {
        // Fallback to local cache
      }
    }
    const list = loadMeetings();
    return list.find((m) => m.id === meetingId) || list[0] || null;
  };

  const previewSummarizeFile = async ({
    file,
    title,
    sourceType = "Uploaded",
    platform = "Clario Workspace",
    duration = "01:00",
    durationSeconds = 60,
    liveTranscript = "",
    language = "auto",
  }) => {
    const API = getApi();
    if (API && file) {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("title", title || "");
      fd.append("source_type", sourceType);
      fd.append("platform", platform);
      fd.append("duration", duration || "01:00");
      fd.append("duration_seconds", String(Math.max(1, Math.round(durationSeconds || 60))));
      fd.append("language", language || "auto");
      if (liveTranscript && liveTranscript.trim()) {
        fd.append("live_transcript", liveTranscript.trim());
      }
      const preview = await API.apiFetch("/meetings/preview-summarize", {
        method: "POST",
        body: fd,
      });
      return normalizeMeeting(preview);
    }
    throw new Error("Backend server is required to process files.");
  };

  const uploadPendingFile = async ({
    file,
    title,
    sourceType = "Uploaded",
    platform = "Clario Workspace",
    duration = "Pending",
    durationSeconds = 60,
  }) => {
    const API = getApi();
    if (API && file) {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("title", title || "");
      fd.append("source_type", sourceType);
      fd.append("platform", platform);
      fd.append("duration", duration || "Pending");
      fd.append("duration_seconds", String(Math.max(1, Math.round(durationSeconds || 60))));
      const created = await API.apiFetch("/meetings/upload-pending", {
        method: "POST",
        body: fd,
      });
      return normalizeMeeting(created);
    }
    throw new Error("Backend server is required to upload files.");
  };

  const createMeeting = async (meetingPayload) => {
    const API = getApi();
    if (API) {
      const created = await API.apiFetch("/meetings", {
        method: "POST",
        body: JSON.stringify(meetingPayload),
      });
      return normalizeMeeting(created);
    }
    const local = normalizeMeeting(meetingPayload);
    const list = loadMeetings();
    list.unshift(local);
    saveMeetings(list);
    return local;
  };

  const updateMeeting = async (meetingId, patch) => {
    const API = getApi();
    if (API) {
      const updated = await API.apiFetch(`/meetings/${encodeURIComponent(meetingId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      return normalizeMeeting(updated);
    }
    const list = loadMeetings();
    const target = list.find((m) => m.id === meetingId);
    if (target) {
      Object.assign(target, patch);
      saveMeetings(list);
    }
    return target;
  };

  const summarizeExistingMeeting = async (meetingId, language = "auto") => {
    const API = getApi();
    if (API) {
      const updated = await API.apiFetch(
        `/meetings/${encodeURIComponent(meetingId)}/summarize?language=${encodeURIComponent(language || "auto")}`,
        {
          method: "POST",
        }
      );
      return normalizeMeeting(updated);
    }
    throw new Error("Backend server is required to summarize pending meetings.");
  };

  const translateMeetingToEnglish = async (meetingId, force = false) => {
    const API = getApi();
    if (API) {
      const updated = await API.apiFetch(
        `/meetings/${encodeURIComponent(meetingId)}/translate?force=${force ? "true" : "false"}`,
        { method: "POST" }
      );
      return normalizeMeeting(updated);
    }
    throw new Error("Backend server is required to translate meeting.");
  };

  const deleteMeeting = async (meetingId) => {
    const API = getApi();
    if (API) {
      await API.apiFetch(`/meetings/${encodeURIComponent(meetingId)}`, {
        method: "DELETE",
      });
    }
    const list = loadMeetings().filter((m) => m.id !== meetingId);
    saveMeetings(list);
  };

  const createTask = async (taskPayload) => {
    const API = getApi();
    if (API) {
      const created = await API.apiFetch("/tasks", {
        method: "POST",
        body: JSON.stringify(taskPayload),
      });
      return normalizeTask(created);
    }
    return normalizeTask(taskPayload);
  };

  const updateTask = async (taskId, patch) => {
    const API = getApi();
    if (API) {
      const updated = await API.apiFetch(`/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      return normalizeTask(updated);
    }
    return patch;
  };

  const deleteTask = async (taskId) => {
    const API = getApi();
    if (API) {
      await API.apiFetch(`/tasks/${encodeURIComponent(taskId)}`, {
        method: "DELETE",
      });
    }
  };

  const resolveAudioUrl = (meeting) => {
    if (!meeting || !meeting.audioUrl) return "";
    if (meeting.audioUrl.startsWith("http")) return meeting.audioUrl;
    const API = getApi();
    return API ? `${API.API_BASE}${meeting.audioUrl}` : meeting.audioUrl;
  };

  const _safeFileSlug = (title) =>
    (title || "meeting-summary")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "meeting-summary";

  const _escHtml = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const buildPlainTranscriptText = (mtg) => {
    const lines = mtg?.transcript || [];
    if (!lines.length) return "No transcript available yet.";
    return lines.map((tr) => `[${tr.time || "00:00"}] ${tr.speaker || "Speaker"}: ${tr.text || ""}`).join("\n");
  };

  const downloadTextFile = (title, text) => {
    const safeName = _safeFileSlug(title);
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

  const downloadWordFile = (mtg) => {
    const safeName = _safeFileSlug(mtg.title);
    const summaryPointsHtml = (mtg.summaryPoints || [])
      .map((sp) => `<li><strong>[${_escHtml(sp.time || "00:00")}]</strong> ${_escHtml(sp.point || "")}</li>`)
      .join("");
    const bulletsHtml = (mtg.discussionPoints || [])
      .map((p) => `<li><strong>${_escHtml(p.topic || "Point")}</strong> [${_escHtml(p.time || "00:00")}]: ${_escHtml(p.detail || "")}</li>`)
      .join("");
    const decisionsHtml = (mtg.decisions || []).length
      ? `<ol>${(mtg.decisions || [])
          .map(
            (d) =>
              `<li>${_escHtml(d.text || "")} <em>(Owner: ${_escHtml(d.owner || "Team")} &bull; ${_escHtml(d.time || "00:00")})</em></li>`
          )
          .join("")}</ol>`
      : "<p><em>No manual decisions recorded.</em></p>";
    const tasksRowsHtml = (mtg.tasks || []).length
      ? `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:10.5pt;">
          <thead><tr style="background:#efefef;"><th>Task</th><th>Assignee</th><th>Priority</th><th>Status</th><th>Due Date</th></tr></thead>
          <tbody>${(mtg.tasks || [])
            .map(
              (t) =>
                `<tr><td>${_escHtml(t.title)}</td><td>${_escHtml(t.assignee)}</td><td>${_escHtml(t.priority)}</td><td>${_escHtml(t.status)}</td><td>${_escHtml(t.dueDate)}</td></tr>`
            )
            .join("")}</tbody></table>`
      : "<p><em>No extracted tasks.</em></p>";
    const transcriptHtml = (mtg.transcript || [])
      .map(
        (tr) =>
          `<p style="margin:4px 0;"><strong>[${_escHtml(tr.time || "00:00")}] ${_escHtml(tr.speaker || "Speaker")}:</strong> ${_escHtml(tr.text || "")}</p>`
      )
      .join("");

    const docHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8" /><title>${_escHtml(mtg.title)} - Clario AI Summary</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; color: #111111; line-height: 1.5; margin: 28px; }
  h1 { font-size: 20pt; border-bottom: 2px solid #111111; padding-bottom: 6px; }
  h2 { font-size: 13pt; margin-top: 20px; border-bottom: 1px solid #cccccc; padding-bottom: 4px; }
  .meta { background: #f5f5f5; padding: 10px 14px; border: 1px solid #dddddd; font-size: 10pt; }
</style></head>
<body>
  <h1>${_escHtml(mtg.title)}</h1>
  <div class="meta">
    <strong>Date &amp; Time:</strong> ${_escHtml(mtg.dateLabel)} &nbsp;|&nbsp;
    <strong>Source:</strong> ${_escHtml(mtg.sourceType)} (${_escHtml(mtg.format)}) &nbsp;|&nbsp;
    <strong>Duration:</strong> ${_escHtml(mtg.duration)} &nbsp;|&nbsp;
    <strong>Participants:</strong> ${_escHtml((mtg.participants || []).join(", "))}
  </div>
  <h2>1. AI Summary</h2>
  <p>${_escHtml(mtg.summary || "No summary available.")}</p>
  ${summaryPointsHtml ? `<ul>${summaryPointsHtml}</ul>` : ""}
  <h2>2. Key Discussion Points</h2>
  ${bulletsHtml ? `<ul>${bulletsHtml}</ul>` : "<p><em>No discussion points.</em></p>"}
  <h2>3. Important Decisions</h2>
  ${decisionsHtml}
  <h2>4. Extracted Tasks</h2>
  ${tasksRowsHtml}
  <h2>5. Full Direct Transcript</h2>
  ${transcriptHtml || "<p><em>No transcript available.</em></p>"}
</body></html>`;

    const blob = new Blob(["\ufeff", docHtml], { type: "application/msword;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}-summary.doc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const downloadPdfFile = (mtg) => {
    const safeName = _safeFileSlug(mtg.title);
    const jsPDFCtor = window.jspdf && window.jspdf.jsPDF;
    if (!jsPDFCtor) {
      window.print();
      return;
    }

    const doc = new jsPDFCtor({ unit: "pt", format: "a4" });
    const margin = 44;
    const maxWidth = 507;
    let y = 52;

    const ensureSpace = (needed = 20) => {
      if (y + needed > 790) {
        doc.addPage();
        y = 52;
      }
    };

    const addHeading = (text) => {
      ensureSpace(34);
      y += 10;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.setTextColor(20, 20, 20);
      doc.text(text, margin, y);
      y += 6;
      doc.setDrawColor(180, 180, 180);
      doc.line(margin, y, margin + maxWidth, y);
      y += 14;
    };

    const addBody = (text, boldPrefix = "") => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(40, 40, 40);
      const full = boldPrefix ? `${boldPrefix} ${text}` : text;
      const wrapped = doc.splitTextToSize(full || "", maxWidth);
      wrapped.forEach((ln) => {
        ensureSpace(14);
        doc.text(ln, margin, y);
        y += 13;
      });
      y += 3;
    };

    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(10, 10, 10);
    doc.text(mtg.title || "Meeting Summary", margin, y);
    y += 18;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(95, 95, 95);
    doc.text(
      `Clario AI Report  |  ${mtg.dateLabel || ""}  |  ${mtg.sourceType || "Uploaded"} (${mtg.format || "AUDIO"})  |  Duration: ${mtg.duration || ""}`,
      margin,
      y
    );
    y += 16;

    addHeading("1. AI Summary");
    addBody(mtg.summary || "No summary generated yet.");
    (mtg.summaryPoints || []).forEach((sp) => {
      addBody(sp.point || "", `• [${sp.time || "00:00"}]`);
    });

    addHeading("2. Key Discussion Points");
    if ((mtg.discussionPoints || []).length) {
      (mtg.discussionPoints || []).forEach((pt) => {
        addBody(`${pt.topic || "Point"}: ${pt.detail || ""}`, `• [${pt.time || "00:00"}]`);
      });
    } else {
      addBody("No key discussion points available.");
    }

    addHeading("3. Important Decisions");
    if ((mtg.decisions || []).length) {
      (mtg.decisions || []).forEach((d, i) => {
        addBody(`${d.text || ""} (Owner: ${d.owner || "Team"} • ${d.time || "00:00"})`, `${i + 1}.`);
      });
    } else {
      addBody("No manual decisions recorded.");
    }

    addHeading("4. Extracted Tasks");
    if ((mtg.tasks || []).length) {
      (mtg.tasks || []).forEach((t) => {
        addBody(
          `${t.title} — ${t.assignee} | Priority: ${t.priority} | Status: ${t.status} | Due: ${t.dueDate}`,
          "•"
        );
      });
    } else {
      addBody("No tasks extracted.");
    }

    addHeading("5. Full Direct Transcript");
    if ((mtg.transcript || []).length) {
      (mtg.transcript || []).forEach((tr) => {
        addBody(`${tr.speaker || "Speaker"}: ${tr.text || ""}`, `[${tr.time || "00:00"}]`);
      });
    } else {
      addBody("No transcript available.");
    }

    doc.save(`${safeName}-summary.pdf`);
  };

  window.ClarioStore = {
    STORAGE_KEY,
    ALLOWED_EXTENSIONS,
    MAX_FILE_BYTES,
    formatNowLabel,
    formatIsoToLabel,
    offsetDateIso,
    formatShortDate,
    normalizeTask,
    buildPlainTextReport,
    buildPlainTranscriptText,
    normalizeMeeting,
    loadMeetings,
    saveMeetings,
    fetchMeetings,
    fetchMeetingById,
    previewSummarizeFile,
    uploadPendingFile,
    createMeeting,
    updateMeeting,
    summarizeExistingMeeting,
    translateMeetingToEnglish,
    deleteMeeting,
    createTask,
    updateTask,
    deleteTask,
    resolveAudioUrl,
    downloadTextFile,
    downloadWordFile,
    downloadPdfFile,
  };
})(window);
