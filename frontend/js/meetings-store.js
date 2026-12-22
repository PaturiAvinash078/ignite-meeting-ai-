/* ==========================================================================
   Clario — Shared Meetings Data Store & FastAPI Client (Pure JavaScript)
   Shared across home.html, meetings.html, and meeting-detail.html
   Connects to FastAPI + SQLite backend with graceful offline localStorage fallback
   ========================================================================== */

(function (window) {
  const STORAGE_KEY = "clario_meetings_v1";
  const TOKEN_KEY = "clario_token";
  const isLocalBackendOrigin =
    window.location.protocol.startsWith("http") &&
    ["8000"].includes(window.location.port);
  const API_BASE = isLocalBackendOrigin ? "" : "http://127.0.0.1:8000";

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

  const getAuthHeaders = () => {
    const token = localStorage.getItem(TOKEN_KEY);
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const apiFetch = async (path, options = {}) => {
    const isFormData = options.body instanceof FormData;
    const headers = {
      ...getAuthHeaders(),
      ...(isFormData ? {} : options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    };
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
      credentials: "include",
    });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const errData = await res.json();
        if (errData?.detail) {
          msg = Array.isArray(errData.detail)
            ? errData.detail[0]?.msg || msg
            : errData.detail;
        }
      } catch {
        // Keep generic message
      }
      throw new Error(msg);
    }
    if (res.status === 204) return null;
    return res.json();
  };

  const resolveMediaUrl = (url) => {
    if (!url) return "";
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    return `${API_BASE}${url}`;
  };

  const buildPlainTextReport = (mtg) => {
    const lines = [
      "CLARIO AI — MEETING SUMMARY REPORT",
      "==================================================",
      `Meeting Title : ${mtg.title}`,
      `Date & Time   : ${mtg.dateLabel}`,
      `Source        : ${mtg.sourceType || "Uploaded"} (${mtg.format || "MP4"})`,
      `Platform      : ${mtg.platform || "Clario Workspace"}`,
      `Duration      : ${mtg.duration || "24:15"}`,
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
          `- [${t.completed ? "DONE" : String(t.priority || "MEDIUM").toUpperCase()}] ${t.title} — ${t.assignee} (Due: ${t.dueDate})`
      ),
      "",
      "5. FULL TRANSCRIPT",
      "--------------------------------------------------",
      ...(mtg.transcript || []).map((tr) => `[${tr.time}] ${tr.speaker}: ${tr.text}`),
    ];
    return lines.join("\n");
  };

  const DEFAULT_MEETINGS = [
    {
      id: "mtg-101",
      title: "Project Discussion",
      dateLabel: "Nov 26, 2026 • 10:30 AM",
      createdAt: "2026-11-26T10:30:00",
      sourceType: "Uploaded",
      format: "MP4",
      duration: "32:40",
      durationSeconds: 1960,
      platform: "Google Meet",
      participants: ["Abhinash (Lead)", "Priya (Backend)", "Rahul (AI)"],
      status: "Completed",
      summary:
        "The team finalized the Clario AI architecture for the 25-hour hackathon. Frontend screens are built with pure HTML, CSS, and JavaScript while backend FastAPI endpoints handle speech-to-text transcription, speaker diarization, and structured task extraction.",
      discussionPoints: [
        {
          time: "00:45",
          seconds: 45,
          topic: "Frontend & Backend Contract",
          detail: "Agreed on REST JSON payload structure for meeting upload, summary text, and task CRUD.",
        },
        {
          time: "11:20",
          seconds: 680,
          topic: "Live Recorder & Import Workflow",
          detail: "Defined snapshot-style floating recorder bar and full text preview before saving.",
        },
        {
          time: "24:10",
          seconds: 1450,
          topic: "Hackathon Demo Plan",
          detail: "Planned a 3-minute live demo featuring real-time recording and instant action-item extraction.",
        },
      ],
      decisions: [
        {
          text: "Ship Home, Meetings, and Meeting Details screens connected to live FastAPI backend.",
          owner: "Abhinash",
          time: "09:15",
          seconds: 555,
        },
        {
          text: "Expose FastAPI /api/v1/meetings/summarize with CORS enabled for local development.",
          owner: "Priya",
          time: "18:30",
          seconds: 1110,
        },
      ],
      tasks: [
        {
          id: "t-101-1",
          title: "Complete Meetings overview & detail UI pages",
          assignee: "Abhinash",
          priority: "Urgent",
          dueDate: "Nov 27, 2026",
          completed: true,
        },
        {
          id: "t-101-2",
          title: "Deploy FastAPI summarization & transcript pipeline",
          assignee: "Priya",
          priority: "Urgent",
          dueDate: "Nov 27, 2026",
          completed: false,
        },
        {
          id: "t-101-3",
          title: "Prepare 3-minute hackathon pitch & sample clip",
          assignee: "Rahul",
          priority: "Important",
          dueDate: "Nov 28, 2026",
          completed: false,
        },
      ],
      transcript: [
        {
          time: "00:12",
          seconds: 12,
          speaker: "Abhinash",
          text: "Welcome everyone. Let's lock down the Clario AI workflow so frontend and backend connect cleanly.",
        },
        {
          time: "00:45",
          seconds: 45,
          speaker: "Priya",
          text: "Sounds good. I'll expose /api/v1/meetings/summarize and return summary, decisions, tasks, and full transcript.",
        },
        {
          time: "09:15",
          seconds: 555,
          speaker: "Abhinash",
          text: "Perfect. Let's connect Home, Meetings, and Meeting Details directly to SQLite through FastAPI.",
        },
        {
          time: "18:30",
          seconds: 1110,
          speaker: "Rahul",
          text: "I'll validate the transcript parser and prepare a crisp 3-minute live demo script for judges.",
        },
      ],
    },
    {
      id: "mtg-102",
      title: "Team Sync",
      dateLabel: "Nov 24, 2026 • 11:00 AM",
      createdAt: "2026-11-24T11:00:00",
      sourceType: "Recorded",
      format: "MP3",
      duration: "18:20",
      durationSeconds: 1100,
      platform: "Zoom Meeting",
      participants: ["Abhinash (Lead)", "Sneha (UI/UX)", "Priya (Backend)"],
      status: "Completed",
      summary:
        "Reviewed intro screen typography, Clario AI Help Center documentation, and login/signup visual alignment. Confirmed GitHub feature-branch workflow so teammates work in parallel without merge conflicts.",
      discussionPoints: [
        {
          time: "01:10",
          seconds: 70,
          topic: "Visual Identity & Proportions",
          detail: "Refined navbar pill spacing and monochrome black + silver-gray contrast.",
        },
        {
          time: "08:40",
          seconds: 520,
          topic: "GitHub Branch Collaboration",
          detail: "Frontend pushes to feat/intro-login-signup; backend pushes to feat/login-signup-backend.",
        },
      ],
      decisions: [
        {
          text: "Keep monochrome black and silver-gray design consistent across every dashboard page.",
          owner: "Sneha",
          time: "04:55",
          seconds: 295,
        },
      ],
      tasks: [
        {
          id: "t-102-1",
          title: "Push intro & login/signup branch to GitHub",
          assignee: "Abhinash",
          priority: "Important",
          dueDate: "Nov 24, 2026",
          completed: true,
        },
        {
          id: "t-102-2",
          title: "Finalize Tasks & Analytics mockup screens",
          assignee: "Sneha",
          priority: "Medium",
          dueDate: "Nov 26, 2026",
          completed: false,
        },
      ],
      transcript: [
        {
          time: "00:18",
          seconds: 18,
          speaker: "Sneha",
          text: "The monochrome palette looks super clean. Let's keep the same dark cards across Meetings and Details.",
        },
        {
          time: "04:55",
          seconds: 295,
          speaker: "Abhinash",
          text: "Agreed. I'll push the frontend branch so everyone can pull it and review.",
        },
        {
          time: "08:40",
          seconds: 520,
          speaker: "Priya",
          text: "I'll push backend APIs on a separate branch and share the Swagger docs link.",
        },
      ],
    },
    {
      id: "mtg-103",
      title: "Quarterly Review",
      dateLabel: "Nov 20, 2026 • 03:00 PM",
      createdAt: "2026-11-20T15:00:00",
      sourceType: "Uploaded",
      format: "WAV",
      duration: "41:15",
      durationSeconds: 2475,
      platform: "Microsoft Teams",
      participants: ["Abhinash (Lead)", "Product Team"],
      status: "Pending",
      summary: "",
      discussionPoints: [],
      decisions: [],
      tasks: [],
      transcript: [],
    },
    {
      id: "mtg-104",
      title: "Hackathon Final Demo Dry Run",
      dateLabel: "Dec 23, 2026 • 09:00 AM",
      createdAt: "2026-12-22T18:00:00",
      scheduledIso: "2026-12-23T09:00",
      reminderMinutes: 10,
      sourceType: "Scheduled",
      format: "LIVE",
      duration: "Scheduled (30m)",
      durationSeconds: 1800,
      platform: "Google Meet",
      participants: ["Abhinash", "Priya", "Rahul", "Sneha"],
      agenda: "Test live microphone capture, audio upload summarization, and final judge Q&A.",
      status: "Upcoming",
      summary: "",
      discussionPoints: [],
      decisions: [],
      tasks: [
        {
          id: "t-104-1",
          title: "Verify microphone & screen capture permissions before demo",
          assignee: "Abhinash",
          priority: "Urgent",
          dueDate: "Dec 23, 2026",
          completed: false,
        },
      ],
      transcript: [],
    },
  ];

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
      participants: Array.isArray(raw.participants) && raw.participants.length
        ? raw.participants
        : ["Abhinash", "Team"],
      agenda: raw.agenda || "",
      status: raw.status || "Completed",
      summary: raw.summary || "",
      discussionPoints: Array.isArray(raw.discussionPoints) ? raw.discussionPoints : [],
      decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
      tasks: Array.isArray(raw.tasks) ? raw.tasks : [],
      transcript: Array.isArray(raw.transcript) ? raw.transcript : [],
      summaryText: raw.summaryText || raw.summary_text || "",
      audioUrl: raw.audioUrl || null,
      originalFilename: raw.originalFilename || null,
      notified: Boolean(raw.notified),
      _synced: Boolean(raw._synced),
    };

    if (mtg.status === "Completed" && !mtg.summary && mtg.summaryText) {
      mtg.summary = mtg.summaryText.slice(0, 320);
    }
    if (mtg.status === "Completed" && !mtg.summaryText) {
      mtg.summaryText = buildPlainTextReport(mtg);
    }
    return mtg;
  };

  const loadMeetings = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seeded = DEFAULT_MEETINGS.map(normalizeMeeting);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        const seeded = DEFAULT_MEETINGS.map(normalizeMeeting);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
        return seeded;
      }
      return parsed.map(normalizeMeeting);
    } catch {
      return DEFAULT_MEETINGS.map(normalizeMeeting);
    }
  };

  const saveMeetings = (list) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  };

  /* ------------------------------------------------------------------------
     Live Backend API Methods (with graceful offline fallback)
  ------------------------------------------------------------------------ */
  const getCurrentUser = async () => {
    try {
      return await apiFetch("/api/v1/auth/me");
    } catch {
      return null;
    }
  };

  const logoutUser = async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // ignore if offline
    }
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem("clario_user");
  };

  const fetchMeetings = async (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.q) qs.set("q", params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    try {
      const list = await apiFetch(`/api/v1/meetings${suffix}`);
      if (Array.isArray(list)) {
        const normalized = list.map((m) => normalizeMeeting({ ...m, _synced: true }));
        if (!suffix) saveMeetings(normalized);
        return { meetings: normalized, live: true };
      }
    } catch {
      // Offline fallback below
    }
    return { meetings: loadMeetings(), live: false };
  };

  const fetchMeeting = async (id) => {
    try {
      const data = await apiFetch(`/api/v1/meetings/${encodeURIComponent(id)}`);
      return { meeting: normalizeMeeting({ ...data, _synced: true }), live: true };
    } catch {
      const local = loadMeetings();
      return { meeting: local.find((m) => m.id === id) || local[0] || null, live: false };
    }
  };

  const createMeeting = async (payload) => {
    try {
      const created = await apiFetch("/api/v1/meetings", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      return normalizeMeeting({ ...created, _synced: true });
    } catch {
      return normalizeMeeting(payload);
    }
  };

  const updateMeeting = async (id, patch) => {
    try {
      const updated = await apiFetch(`/api/v1/meetings/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      return normalizeMeeting({ ...updated, _synced: true });
    } catch {
      return null;
    }
  };

  const deleteMeeting = async (id) => {
    try {
      await apiFetch(`/api/v1/meetings/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      return true;
    } catch {
      return false;
    }
  };

  const summarizeExistingMeeting = async (id) => {
    try {
      const updated = await apiFetch(`/api/v1/meetings/${encodeURIComponent(id)}/summarize`, {
        method: "POST",
      });
      return normalizeMeeting({ ...updated, _synced: true });
    } catch {
      return null;
    }
  };

  const createTask = async (meetingId, payload) => {
    try {
      return await apiFetch(`/api/v1/meetings/${encodeURIComponent(meetingId)}/tasks`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    } catch {
      return null;
    }
  };

  const updateTask = async (taskId, patch) => {
    try {
      return await apiFetch(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
    } catch {
      return null;
    }
  };

  const deleteTask = async (taskId) => {
    try {
      await apiFetch(`/api/v1/tasks/${encodeURIComponent(taskId)}`, {
        method: "DELETE",
      });
      return true;
    } catch {
      return false;
    }
  };

  const fetchOverview = async () => {
    try {
      return await apiFetch("/api/v1/analytics/overview");
    } catch {
      return null;
    }
  };

  const getExportUrl = (meetingId, fmt = "txt") =>
    `${API_BASE}/api/v1/meetings/${encodeURIComponent(meetingId)}/export?fmt=${encodeURIComponent(fmt)}`;

  const buildGeneratedMeetingPayload = async ({
    title,
    fileName,
    fileFormat,
    sourceType = "Uploaded",
    platform = "Clario Workspace",
    duration = "12:30",
    durationSeconds = 750,
    fileObj = null,
  }) => {
    if (fileObj) {
      try {
        const fd = new FormData();
        fd.append("file", fileObj);
        fd.append("title", title);
        fd.append("source_type", sourceType);
        fd.append("platform", platform);
        fd.append("duration", duration);
        fd.append("save", "true");
        const data = await apiFetch("/api/v1/meetings/summarize", {
          method: "POST",
          body: fd,
        });
        if (data && data.id) {
          return normalizeMeeting({ ...data, _synced: true });
        }
      } catch {
        // Fallback to structured frontend demo output if backend is offline
      }
    }

    const draft = normalizeMeeting({
      id: `mtg-${Date.now()}`,
      title,
      dateLabel: formatNowLabel(),
      createdAt: new Date().toISOString(),
      sourceType,
      format: fileFormat,
      duration,
      durationSeconds,
      platform,
      participants: ["Host", "Team Member 1", "Team Member 2"],
      status: "Completed",
      summary: `Clario AI analyzed "${title}" (${fileName}) in offline preview mode. Start the FastAPI backend to store recordings and extract real transcripts.`,
      discussionPoints: [
        {
          time: "00:25",
          seconds: 25,
          topic: "Opening Objectives & Context",
          detail: `Aligned participants on core goals and deliverables for ${title}.`,
        },
        {
          time: "04:10",
          seconds: 250,
          topic: "Blockers & Timeline Tradeoffs",
          detail: "Reviewed dependencies and prioritized high-impact milestones.",
        },
        {
          time: "09:45",
          seconds: 585,
          topic: "Action Ownership & Next Sync",
          detail: "Assigned action items with deadlines and confirmed follow-up schedule.",
        },
      ],
      decisions: [
        {
          text: `Approved execution plan and task priorities discussed during ${title}.`,
          owner: "Host",
          time: "06:15",
          seconds: 375,
        },
      ],
      tasks: [
        {
          id: `t-${Date.now()}-1`,
          title: `Review and share "${title}" summary with stakeholders`,
          assignee: "Host",
          priority: "Urgent",
          dueDate: "Tomorrow",
          completed: false,
        },
      ],
      transcript: [
        {
          time: "00:10",
          seconds: 10,
          speaker: "Host",
          text: `Thanks for joining ${title}. Let's review our top priorities and finalize action items.`,
        },
      ],
    });

    draft.summaryText = buildPlainTextReport(draft);
    return draft;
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
    TOKEN_KEY,
    API_BASE,
    ALLOWED_EXTENSIONS,
    MAX_FILE_BYTES,
    apiFetch,
    resolveMediaUrl,
    formatNowLabel,
    formatIsoToLabel,
    buildPlainTextReport,
    normalizeMeeting,
    loadMeetings,
    saveMeetings,
    getCurrentUser,
    logoutUser,
    fetchMeetings,
    fetchMeeting,
    createMeeting,
    updateMeeting,
    deleteMeeting,
    summarizeExistingMeeting,
    createTask,
    updateTask,
    deleteTask,
    fetchOverview,
    getExportUrl,
    buildGeneratedMeetingPayload,
    downloadTextFile,
  };
})(window);
