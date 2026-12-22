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
      summary: raw.summary || "",
      discussionPoints: Array.isArray(raw.discussionPoints) ? raw.discussionPoints : [],
      decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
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

  const summarizeExistingMeeting = async (meetingId) => {
    const API = getApi();
    if (API) {
      const updated = await API.apiFetch(`/meetings/${encodeURIComponent(meetingId)}/summarize`, {
        method: "POST",
      });
      return normalizeMeeting(updated);
    }
    throw new Error("Backend server is required to summarize pending meetings.");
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

  const downloadTextFile = (title, text) => {
    const safeName =
      (title || "meeting-summary")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "meeting-summary";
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
    deleteMeeting,
    createTask,
    updateTask,
    deleteTask,
    resolveAudioUrl,
    downloadTextFile,
  };
})(window);
