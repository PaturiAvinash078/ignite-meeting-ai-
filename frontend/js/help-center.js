/* ==========================================================================
   Clario AI – Help Center Interactive Engine (Pure JavaScript)
   Covers: Live Article Search, Step-by-Step Guide Modal, Video Tutorials,
   System Status Modal, Article Feedback, and Support Request Form.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const HELP_ARTICLES = {
    /* 1. Getting Started */
    "what-is-clario": {
      category: "1. Getting Started",
      title: "What is Clario AI?",
      body: `
        <p>Clario AI is an AI-powered meeting summarization and task management system that transforms raw meeting recordings into executive summaries, verified decisions, and actionable team tasks.</p>
        <ul>
          <li><strong>Capture:</strong> Record live audio in your browser or upload existing recordings.</li>
          <li><strong>Summarize:</strong> Get structured key points, speaker transcripts, and decisions.</li>
          <li><strong>Execute:</strong> Turn commitments into tracked tasks with owners and deadlines.</li>
        </ul>
      `,
    },
    "create-account": {
      category: "1. Getting Started",
      title: "How to create an account and log in",
      body: `
        <ol>
          <li>Click any <strong>Get Started</strong> button on the homepage to open the Login screen.</li>
          <li>Choose <strong>Sign Up</strong> if you are a new user, enter your work email and password, and verify your account.</li>
          <li>Returning users can sign in directly with their registered credentials to access their workspace.</li>
        </ol>
      `,
    },
    "dashboard-overview": {
      category: "1. Getting Started",
      title: "Dashboard overview",
      body: `
        <p>Your Clario AI dashboard brings all meeting intelligence into one place:</p>
        <ul>
          <li><strong>Recent Meetings:</strong> Quickly reopen transcripts, recordings, and summaries.</li>
          <li><strong>Task Board:</strong> Track To Do, In Progress, Blocked, and Completed action items.</li>
          <li><strong>Productivity Metrics:</strong> Monitor meeting efficiency, time saved, and pending tasks.</li>
        </ul>
      `,
    },
    "start-using-clario": {
      category: "1. Getting Started",
      title: "How to start using Clario AI",
      body: `
        <ol>
          <li>Log in to your Clario AI dashboard.</li>
          <li>Click <strong>New Meeting</strong> to either start a live recording or upload an audio/video file.</li>
          <li>Wait a few seconds for transcription and AI summarization to finish.</li>
          <li>Review the generated summary, approve extracted tasks, and assign due dates.</li>
        </ol>
      `,
    },
    "supported-formats": {
      category: "1. Getting Started",
      title: "Supported audio and video formats",
      body: `
        <p>Clario AI supports industry-standard audio, video, and transcript formats:</p>
        <ul>
          <li><strong>Audio:</strong> MP3, WAV, M4A, WebM, OGG</li>
          <li><strong>Video:</strong> MP4, MOV, WebM</li>
          <li><strong>Transcripts:</strong> VTT, SRT, TXT</li>
        </ul>
      `,
    },
    "navigate-website": {
      category: "1. Getting Started",
      title: "How to navigate the website",
      body: `
        <p>Use the top pill navigation bar to switch smoothly between <strong>Home</strong>, <strong>About Us</strong>, <strong>Features</strong>, and <strong>Help</strong>. Once signed in, the workspace sidebar gives one-click access to Meetings, Tasks, Analytics, Copilot, and Settings.</p>
      `,
    },

    /* 2. Meeting Recording */
    "start-live-recording": {
      category: "2. Meeting Recording",
      title: "How to start a live recording",
      body: `
        <ol>
          <li>Open <strong>New Meeting</strong> from your workspace dashboard.</li>
          <li>Select <strong>Start Live Recording</strong> and confirm microphone access when prompted by your browser.</li>
          <li>Speak naturally &mdash; Clario captures live audio and prepares it for speaker-diarized processing.</li>
        </ol>
      `,
    },
    "stop-save-recording": {
      category: "2. Meeting Recording",
      title: "How to stop and save a recording",
      body: `
        <ol>
          <li>Click the <strong>Stop Recording</strong> button once your meeting finishes.</li>
          <li>Add a meeting title or keep the auto-generated title.</li>
          <li>Click <strong>Save &amp; Process</strong> to store the audio and automatically generate the transcript, summary, and tasks.</li>
        </ol>
      `,
    },
    "upload-file": {
      category: "2. Meeting Recording",
      title: "How to upload an existing audio/video file",
      body: `
        <ol>
          <li>Go to <strong>New Meeting &rarr; Upload File</strong>.</li>
          <li>Drag and drop your recording or click <strong>Browse Files</strong> to choose it from your device.</li>
          <li>Click <strong>Process Meeting</strong> to trigger transcription and AI summarization.</li>
        </ol>
      `,
    },
    "formats-size-limits": {
      category: "2. Meeting Recording",
      title: "Supported file formats and size limits",
      body: `
        <p>Clario AI accepts <strong>MP3, WAV, M4A, OGG, MP4, MOV, and WebM</strong> files up to <strong>200 MB</strong> per upload (approximately 2 hours of standard meeting audio). For larger videos, exporting audio-only MP3/M4A speeds up processing.</p>
      `,
    },
    "mic-permissions": {
      category: "2. Meeting Recording",
      title: "How to enable microphone permissions",
      body: `
        <ol>
          <li>Click the <strong>lock / site settings icon</strong> in your browser&apos;s address bar.</li>
          <li>Locate <strong>Microphone</strong> and switch it to <strong>Allow</strong>.</li>
          <li>Refresh the page and click <strong>Start Live Recording</strong> again.</li>
        </ol>
      `,
    },
    "recording-interrupted": {
      category: "2. Meeting Recording",
      title: "What happens if recording is interrupted?",
      body: `
        <p>If your connection drops or a browser tab closes unexpectedly, Clario buffers recorded chunks locally so completed segments can be recovered when you return to the recording screen.</p>
      `,
    },
    "previous-recordings": {
      category: "2. Meeting Recording",
      title: "How to access previous recordings",
      body: `
        <p>Open the <strong>Meetings</strong> section from your dashboard to browse, search, filter by date, and replay any previously saved meeting recording along with its synced transcript.</p>
      `,
    },

    /* 3. AI Meeting Summarization */
    "how-ai-summarizes": {
      category: "3. AI Meeting Summarization",
      title: "How does AI generate meeting summaries?",
      body: `
        <p>Clario converts speech into a speaker-labeled transcript, segments the conversation by topic, and applies structured AI extraction to produce an executive TL;DR, key decisions, blockers, and action items grounded in exact timestamps.</p>
      `,
    },
    "view-transcript": {
      category: "3. AI Meeting Summarization",
      title: "How to view the complete transcript",
      body: `
        <p>Open any processed meeting and select the <strong>Transcript</strong> tab or side panel. Every line displays the speaker name and clickable timestamp synchronized with the audio player.</p>
      `,
    },
    "important-points": {
      category: "3. AI Meeting Summarization",
      title: "How to identify important discussion points",
      body: `
        <p>Clario automatically organizes long discussions into labeled <strong>Topic Chapters</strong> and highlights high-impact points, risks, and unresolved questions at the top of the meeting view.</p>
      `,
    },
    "extract-decisions": {
      category: "3. AI Meeting Summarization",
      title: "How to extract decisions and conclusions",
      body: `
        <p>Every confirmed agreement or approval is surfaced inside the <strong>Key Decisions</strong> card along with the decision owner and the exact supporting quote from the transcript.</p>
      `,
    },
    "identify-participants": {
      category: "3. AI Meeting Summarization",
      title: "How to identify meeting participants",
      body: `
        <p>Speaker diarization separates voices into distinct speaker labels (e.g., Speaker 1, Speaker 2). Click any label to rename it to the participant&apos;s real name across the entire transcript and task list.</p>
      `,
    },
    "edit-summaries": {
      category: "3. AI Meeting Summarization",
      title: "Can users regenerate or edit summaries?",
      body: `
        <p>Yes. Where editing is enabled in your workspace, you can refine wording inline, adjust decisions, or click <strong>Regenerate Summary</strong> to re-run extraction with updated speaker names.</p>
      `,
    },
    "unclear-audio": {
      category: "3. AI Meeting Summarization",
      title: "What happens if the audio is unclear?",
      body: `
        <p>Background noise or overlapping speech can lower transcription confidence. Clario flags lower-confidence items so you can jump to that timestamp, listen directly, and correct any words manually.</p>
      `,
    },

    /* 4. Task Management */
    "tasks-auto-generated": {
      category: "4. Task Management",
      title: "How are tasks automatically generated?",
      body: `
        <p>Clario detects verbal commitments (such as &ldquo;I&apos;ll send the report by Friday&rdquo;), extracts the task title, owner, urgency priority, and due date, and links each task to its exact audio quote.</p>
      `,
    },
    "assign-tasks": {
      category: "4. Task Management",
      title: "How to assign tasks to team members",
      body: `
        <p>Click any task card in the meeting view or Kanban board, open the <strong>Assignee</strong> selector, and choose a team member. Auto-matched assignees can be reassigned anytime.</p>
      `,
    },
    "set-deadlines": {
      category: "4. Task Management",
      title: "How to set deadlines",
      body: `
        <p>Relative dates mentioned in meetings (like &ldquo;tomorrow&rdquo; or &ldquo;next Wednesday&rdquo;) are parsed automatically. You can update any due date via the calendar picker inside the task card.</p>
      `,
    },
    "edit-delete-tasks": {
      category: "4. Task Management",
      title: "How to edit or delete tasks",
      body: `
        <p>Open a task card to update its title, description, priority, assignee, or due date. To remove an unnecessary item, click <strong>Delete Task</strong> inside the task detail view.</p>
      `,
    },
    "mark-completed": {
      category: "4. Task Management",
      title: "How to mark tasks as completed",
      body: `
        <p>Drag a task card into the <strong>Done</strong> column on the Kanban board or click its completion checkbox in the list view.</p>
      `,
    },
    "track-pending-overdue": {
      category: "4. Task Management",
      title: "How to track pending and overdue tasks",
      body: `
        <p>Filter your Tasks board by <strong>Pending</strong>, <strong>Blocked</strong>, or <strong>Overdue</strong>. Clario also highlights carry-over tasks from earlier meetings so unresolved items never slip through.</p>
      `,
    },
    "export-share-tasks": {
      category: "4. Task Management",
      title: "How to export or share action items",
      body: `
        <p>Use the <strong>Export</strong> menu to download tasks as CSV, PDF/Markdown minutes, or ICS calendar invites, or push them directly to connected tools like Slack or GitHub.</p>
      `,
    },

    /* 5. Analytics & Productivity */
    "meeting-efficiency": {
      category: "5. Analytics & Productivity",
      title: "What does meeting efficiency mean?",
      body: `
        <p>Meeting efficiency measures how well a meeting produced concrete outcomes &mdash; balancing duration, participation distribution, clear decisions recorded, and assigned action items.</p>
      `,
    },
    "productivity-calculated": {
      category: "5. Analytics & Productivity",
      title: "How is productivity calculated?",
      body: `
        <p>Productivity combines your task completion rate, on-time delivery ratio, and reduction in unresolved carry-over items across meetings within your selected timeframe.</p>
      `,
    },
    "time-saved": {
      category: "5. Analytics & Productivity",
      title: "What does time saved represent?",
      body: `
        <p>Time saved estimates the manual hours avoided on note-taking, transcript review, writing minutes of meeting (MoM), and manually logging tasks for your team.</p>
      `,
    },
    "view-meeting-history": {
      category: "5. Analytics & Productivity",
      title: "How to view meeting history",
      body: `
        <p>Navigate to <strong>Meetings</strong> or <strong>Analytics &rarr; History</strong> to inspect past sessions, compare efficiency trends, and revisit older decisions.</p>
      `,
    },
    "completed-pending-tasks": {
      category: "5. Analytics & Productivity",
      title: "How to understand completed and pending tasks",
      body: `
        <p>Your task breakdown displays total extracted tasks split across <strong>Completed</strong>, <strong>In Progress</strong>, <strong>Pending</strong>, and <strong>Overdue</strong> so team leads can spot bottlenecks quickly.</p>
      `,
    },
    "productivity-reports": {
      category: "5. Analytics & Productivity",
      title: "How to interpret productivity reports",
      body: `
        <p>Review speaker talk-time balance alongside workload charts to ensure meetings remain inclusive and no single team member is overloaded with critical deadlines.</p>
      `,
    },

    /* 6. Privacy & Security */
    "recordings-stored": {
      category: "6. Privacy & Security",
      title: "How are recordings stored?",
      body: `
        <p>Meeting recordings and transcripts are stored in access-controlled workspace storage using encrypted transport (HTTPS/TLS) and encrypted storage at rest according to your workspace configuration.</p>
      `,
    },
    "who-can-access": {
      category: "6. Privacy & Security",
      title: "Who can access meeting recordings?",
      body: `
        <p>Only authenticated owners and authorized workspace members with permission to that meeting can view recordings, transcripts, and extracted tasks.</p>
      `,
    },
    "third-party-sharing": {
      category: "6. Privacy & Security",
      title: "Are recordings shared with third parties?",
      body: `
        <p>Clario AI does not sell your meeting recordings or transcripts. External sharing only occurs when you explicitly trigger an export or integration sync (such as Slack or GitHub).</p>
      `,
    },
    "personal-info-protected": {
      category: "6. Privacy & Security",
      title: "How is personal information protected?",
      body: `
        <p>Account credentials are protected using secure authentication practices, strict access checks, and environment-isolated API keys. Review the Privacy Policy for full details.</p>
      `,
    },
    "delete-recordings": {
      category: "6. Privacy & Security",
      title: "How to delete recordings permanently",
      body: `
        <ol>
          <li>Open the meeting inside the <strong>Meetings</strong> library.</li>
          <li>Click the options menu and choose <strong>Delete Meeting Permanently</strong>.</li>
          <li>Confirm deletion to remove the audio file, transcript, and associated summary.</li>
        </ol>
      `,
    },
    "delete-account": {
      category: "6. Privacy & Security",
      title: "How to delete an account",
      body: `
        <p>Go to <strong>Settings &rarr; Account &amp; Privacy</strong> and select <strong>Delete Account</strong>, or submit a deletion request through Contact Support.</p>
      `,
    },
    "ai-data-processing": {
      category: "6. Privacy & Security",
      title: "How is AI used to process meeting data?",
      body: `
        <p>Audio is transcribed into text with speaker labels, then analyzed strictly to generate your requested summaries, decisions, tasks, and workspace Q&amp;A citations.</p>
      `,
    },
    "data-retention": {
      category: "6. Privacy & Security",
      title: "How long is meeting data retained?",
      body: `
        <p>Meeting records remain available in your workspace until you manually delete them or until your configured workspace retention window expires.</p>
      `,
    },

    /* Video Tutorials */
    "tutorial-live-recording": {
      category: "Video Tutorial (2 min)",
      title: "Live Recording & Instant Summary Walkthrough",
      body: `
        <p>Follow this quick demonstration flow to capture and summarize a live meeting:</p>
        <ol>
          <li>Click <strong>Get Started</strong> and open <strong>New Meeting</strong>.</li>
          <li>Allow microphone permissions and click <strong>Start Live Recording</strong>.</li>
          <li>Click <strong>Stop</strong> &mdash; Clario diarizes speakers and builds your Executive Summary, Decisions, and Action Items within seconds.</li>
        </ol>
      `,
    },
    "tutorial-task-board": {
      category: "Video Tutorial (3 min)",
      title: "Managing Auto-Generated Tasks & Deadlines",
      body: `
        <p>Learn how to turn meeting commitments into finished deliverables:</p>
        <ol>
          <li>Verify extracted tasks by clicking each task&apos;s source timestamp.</li>
          <li>Adjust assignee, priority, or deadline inline.</li>
          <li>Drag cards across <strong>To Do &rarr; In Progress &rarr; Done</strong> on the Kanban board.</li>
        </ol>
      `,
    },
    "tutorial-analytics-export": {
      category: "Video Tutorial (2 min)",
      title: "Reading Analytics & Exporting Minutes",
      body: `
        <p>Get the most from Clario AI&apos;s reporting and sharing tools:</p>
        <ol>
          <li>Inspect speaker talk-time and team task workload inside <strong>Analytics</strong>.</li>
          <li>Open any meeting and click <strong>Export</strong> to download PDF, Markdown, JSON, CSV, or ICS calendar files.</li>
        </ol>
      `,
    },
  };

  /* ------------------------------------------------------------------------
     Elements
  ------------------------------------------------------------------------ */
  const searchInput = document.getElementById("helpSearchInput");
  const searchClear = document.getElementById("helpSearchClear");
  const searchMeta = document.getElementById("helpSearchMeta");
  const categoryCards = document.querySelectorAll(".help-category-card");
  const troubleRows = document.querySelectorAll("#troubleshootingTableBody tr");
  const faqItems = document.querySelectorAll("#faqList .faq-item");

  const isLocalBackendOrigin =
    window.location.protocol.startsWith("http") &&
    ["8000"].includes(window.location.port);
  const API_BASE = isLocalBackendOrigin ? "" : "http://127.0.0.1:8000";
  let activeArticleId = "";

  const modalBackdrop = document.getElementById("helpModalBackdrop");
  const modalCategory = document.getElementById("helpModalCategory");
  const modalTitle = document.getElementById("helpModalTitle");
  const modalBody = document.getElementById("helpModalBody");
  const modalClose = document.getElementById("helpModalClose");
  const feedbackBar = document.getElementById("articleFeedbackBar");
  const feedbackBtns = document.querySelectorAll(".feedback-btn");
  const feedbackThanks = document.getElementById("articleFeedbackThanks");

  const statusBtn = document.getElementById("openStatusModalBtn");
  const utilScrollBtns = document.querySelectorAll(".help-util-pill[data-scroll-target]");
  const supportQuickBtns = document.querySelectorAll(".support-quick-btn");
  const supportCategory = document.getElementById("supportCategory");
  const supportForm = document.getElementById("supportForm");
  const supportEmail = document.getElementById("supportEmail");
  const supportMessage = document.getElementById("supportMessage");
  const supportFeedback = document.getElementById("supportFeedback");

  /* ------------------------------------------------------------------------
     1. Utility Pills Smooth Scroll
  ------------------------------------------------------------------------ */
  utilScrollBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.scrollTarget);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });

  /* ------------------------------------------------------------------------
     2. Live Search Across Guides, Troubleshooting & FAQs
  ------------------------------------------------------------------------ */
  const runHelpSearch = () => {
    if (!searchInput) return;
    const query = searchInput.value.trim().toLowerCase();

    if (searchClear) {
      searchClear.hidden = query.length === 0;
    }

    let matchCount = 0;

    // Filter Guide Categories & Topics
    categoryCards.forEach((card) => {
      const catTitle = (card.querySelector("h4")?.textContent || "").toLowerCase();
      const topicItems = card.querySelectorAll(".help-topic-list li");
      let visibleInCard = 0;

      topicItems.forEach((li) => {
        const text = li.textContent.toLowerCase();
        const isMatch = !query || text.includes(query) || catTitle.includes(query);
        li.classList.toggle("is-hidden", !isMatch);
        if (isMatch) {
          visibleInCard += 1;
          if (query) matchCount += 1;
        }
      });

      card.classList.toggle("is-hidden", query.length > 0 && visibleInCard === 0);
    });

    // Filter Troubleshooting Rows
    troubleRows.forEach((row) => {
      const isMatch = !query || row.textContent.toLowerCase().includes(query);
      row.classList.toggle("is-hidden", !isMatch);
      if (query && isMatch) matchCount += 1;
    });

    // Filter FAQs
    faqItems.forEach((item) => {
      const isMatch = !query || item.textContent.toLowerCase().includes(query);
      item.classList.toggle("is-hidden", !isMatch);
      if (query && isMatch) matchCount += 1;
    });

    if (searchMeta) {
      if (!query) {
        searchMeta.hidden = true;
        searchMeta.textContent = "";
      } else {
        searchMeta.hidden = false;
        searchMeta.textContent =
          matchCount > 0
            ? `Showing ${matchCount} matching help result${matchCount === 1 ? "" : "s"} for "${searchInput.value.trim()}".`
            : `No matching articles found for "${searchInput.value.trim()}". Try another keyword or contact support below.`;
      }
    }
  };

  if (searchInput) {
    searchInput.addEventListener("input", runHelpSearch);
  }

  if (searchClear) {
    searchClear.addEventListener("click", () => {
      searchInput.value = "";
      runHelpSearch();
      searchInput.focus();
    });
  }

  /* ------------------------------------------------------------------------
     3. Interactive Article & System Status Modal + Article Feedback
  ------------------------------------------------------------------------ */
  const resetFeedbackBar = () => {
    feedbackBtns.forEach((btn) => btn.classList.remove("selected"));
    if (feedbackThanks) {
      feedbackThanks.hidden = true;
      feedbackThanks.textContent = "";
    }
  };

  const openModal = ({ category, title, bodyHtml, showFeedback = true }) => {
    if (!modalBackdrop) return;
    modalCategory.textContent = category;
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    feedbackBar.hidden = !showFeedback;
    resetFeedbackBar();

    modalBackdrop.hidden = false;
    document.body.classList.add("modal-open");
  };

  const closeModal = () => {
    if (!modalBackdrop) return;
    modalBackdrop.hidden = true;
    document.body.classList.remove("modal-open");
  };

  document.querySelectorAll("[data-article]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const article = HELP_ARTICLES[btn.dataset.article];
      if (!article) return;
      activeArticleId = btn.dataset.article;
      openModal({
        category: article.category,
        title: article.title,
        bodyHtml: article.body,
        showFeedback: true,
      });
    });
  });

  if (statusBtn) {
    statusBtn.addEventListener("click", async () => {
      let services = [
        { name: "Live Recording & Audio Upload", status: "Operational" },
        { name: "AI Transcription & Summarization", status: "Operational" },
        { name: "Task Extraction & Database Sync", status: "Operational" },
        { name: "Analytics & Export Services", status: "Operational" },
      ];
      let overallTitle = "All Clario AI Services Operational";
      let note = "Real-time service availability across core Clario AI components:";
      try {
        const res = await fetch(`${API_BASE}/api/v1/health/status`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.services)) services = data.services;
          overallTitle =
            data.overall === "Operational"
              ? "All Clario AI Services Operational"
              : "Some Clario AI Services Degraded";
          note = "Live status reported directly by the FastAPI backend:";
        }
      } catch {
        note = "Backend unreachable — showing default frontend status:";
      }
      const rowsHtml = services
        .map(
          (svc) => `
            <li class="status-row">
              <span>${svc.name}</span>
              <span class="status-badge-ok"><span class="status-dot"></span> ${svc.status}</span>
            </li>`
        )
        .join("");
      openModal({
        category: "System Status",
        title: overallTitle,
        bodyHtml: `<p>${note}</p><ul class="status-list">${rowsHtml}</ul>`,
        showFeedback: false,
      });
    });
  }

  if (modalClose) {
    modalClose.addEventListener("click", closeModal);
  }

  if (modalBackdrop) {
    modalBackdrop.addEventListener("click", (event) => {
      if (event.target === modalBackdrop) {
        closeModal();
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modalBackdrop && !modalBackdrop.hidden) {
      closeModal();
    }
  });

  feedbackBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      feedbackBtns.forEach((b) => b.classList.remove("selected"));
      btn.classList.add("selected");
      const vote = btn.dataset.vote === "yes" ? "yes" : "no";
      let msg =
        vote === "yes"
          ? "Thanks for your feedback!"
          : "Thanks — we'll use your feedback to improve this guide.";
      if (activeArticleId) {
        try {
          const res = await fetch(`${API_BASE}/api/v1/support/feedback`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ article_id: activeArticleId, vote }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.message) msg = data.message;
          }
        } catch {
          // Keep friendly offline confirmation
        }
      }
      if (feedbackThanks) {
        feedbackThanks.hidden = false;
        feedbackThanks.textContent = msg;
      }
    });
  });

  /* ------------------------------------------------------------------------
     4. Contact Support Quick Selectors & Form Submission
  ------------------------------------------------------------------------ */
  supportQuickBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (supportCategory && btn.dataset.supportType) {
        supportCategory.value = btn.dataset.supportType;
      }
      if (supportEmail) {
        supportEmail.focus();
      }
    });
  });

  if (supportForm) {
    supportForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = supportEmail.value.trim();
      const message = supportMessage.value.trim();
      const category = supportCategory.value;

      if (!email || !email.includes("@")) {
        supportFeedback.classList.add("is-error");
        supportFeedback.textContent = "Please enter a valid email address.";
        supportEmail.focus();
        return;
      }

      if (message.length < 6) {
        supportFeedback.classList.add("is-error");
        supportFeedback.textContent = "Please enter a brief description of your request.";
        supportMessage.focus();
        return;
      }

      try {
        const res = await fetch(`${API_BASE}/api/v1/support/tickets`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ category, email, message }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.message) {
          supportFeedback.classList.remove("is-error");
          supportFeedback.textContent = data.message;
          supportForm.reset();
          return;
        }
      } catch {
        // Offline fallback below
      }

      supportFeedback.classList.remove("is-error");
      supportFeedback.textContent = `Received your ${category} — our support team will reply to ${email} shortly.`;
      supportForm.reset();
    });
  }
});
