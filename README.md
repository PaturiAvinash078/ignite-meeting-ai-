---
title: CLARIO AI
emoji: 🎙️
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# CLARIO AI — AI-Powered Meeting Summarization & Task Management System

> **Turn Conversations into Action.**  
> *Smarter Meetings. Clearer Insights. Better Productivity.*

CLARIO AI is a full-stack meeting intelligence platform built with pure **HTML, CSS, and JavaScript** on the frontend and **FastAPI + SQLite/SQLAlchemy** on the backend. It transforms live and pre-recorded meetings into multilingual transcripts, audio-linked summaries, key discussion bullets, manual & AI-assisted decisions, actionable tasks, and real-time productivity analytics.

---

## Key Features

- **Authentication & Security:** Email/password with instant validation, Phone OTP login, Google & GitHub OAuth 2.0, JWT + HttpOnly cookies, password updates, avatar upload/removal, and single-click permanent account deletion.
- **Audio/Video Upload & Live Recording:**
  - Drag-and-drop or browse **MP3, WAV, M4A, OGG, MP4, MOV, WebM, VTT, SRT, TXT** files.
  - Top floating **Live Recorder** with **Mic Audio**, **Audio / Tab (Google Meet / Zoom / Teams)**, and **Video Area** (snapshot-style drag selection) + live timer, pause/resume, and real-time captions.
- **Multilingual Speech-to-Text & Multi-Speaker Detection:**
  - Recognizes **English, Telugu (తెలుగు), Hindi (हिन्दी)**, and mixed code-switched speech with background noise preprocessing.
  - Supports **STT.ai API** (`Whisper Large V3 Turbo` via `/v1/transcribe` & `/v1/summarize`) with automatic offline fallback to local multilingual **`faster-whisper` (`small`)** + acoustic multi-speaker clustering (`Speaker 1`, `Speaker 2`, ...).
  - Summarizes in the spoken language with a **1-click Convert to English** toggle (`POST /api/v1/meetings/{id}/translate`).
- **Interactive Meeting Details (7 Structured Sections):**
  1. **Meeting Information** (inline **Edit Name**, detected language, speakers, **Re-Analyze Audio**, **Delete Meeting**)
  2. **AI Summary** with **clickable timestamped summary points** that jump directly to that exact second in the original audio
  3. **Key Discussion Points** (quick-look AI bullet list)
  4. **Important Decisions** (manual decision editor + AI suggestions with 1-click Add)
  5. **Extracted Tasks** (review, **Confirm & Save** or **Reject** suggested tasks with `Unassigned` default when owner is unclear) + **Export Summary as Word (`.doc`), PDF (`.pdf`), or Text (`.txt`)**
  6. **Full Transcript** (Timestamped clickable lines + Direct Plain Text mode + Search & Copy)
  7. **Synchronized Audio Playback**
- **Task Management, Scheduling & Analytics:**
  - Dedicated **Tasks** board grouped by meeting with status tracking, deadline urgency highlights, and reminder notifications.
  - **Schedule Meeting** with future-only date/time validation and automated *"Meeting Ahead — Ready to Record"* alerts.
  - Monochrome **Analytics** dashboard (`This Week`, `This Month`, `This Year`) with real-time database metrics and **PDF report download**.
  - **Settings & Help Center:** Global **Dark / Light** theme toggle across all pages, AI & notification preferences, and interactive Help Center with support ticket submission.

---

## Project Structure

```text
Ignite/
├── frontend/                  # Pure HTML, CSS, and Vanilla JS
│   ├── index.html             # Intro, About Us, Features & Help Center
│   ├── login.html / signup.html
│   ├── home.html              # Dashboard, Import Modal & Floating Live Recorder
│   ├── meetings.html          # Meetings Overview, Filters, Schedule, Rename/Delete
│   ├── meeting-detail.html    # 7-Section Interactive Meeting Workspace
│   ├── tasks.html             # Task Management Workspace
│   ├── analytics.html         # Monochrome Analytics & PDF Export
│   ├── settings.html          # Profile, Theme, Notifications, AI & Security
│   ├── css/                   # Stylesheets (Dark & Light Themes)
│   └── js/                    # API client, Store, Capture Engine & Page Logic
└── backend/                   # FastAPI + SQLAlchemy + Whisper / STT.ai
    ├── app/
    │   ├── api/routes/        # auth, meetings, tasks, analytics, settings
    │   ├── core/              # config, database, security, storage
    │   ├── models/            # User, Meeting, Task, UserSettings, SupportTicket
    │   ├── schemas/           # Pydantic request/response schemas
    │   └── services/          # stt_ai_service, llm_extractor, diarizer, translator
    ├── tests/                 # Automated pytest suite (auth + meetings + STT.ai + multilingual)
    ├── requirements.txt
    └── .env.example
```

---

## Quick Start (Local Development)

```powershell
# 1. Clone the repository
git clone https://github.com/PaturiAvinash078/ignite-meeting-ai-.git
cd ignite-meeting-ai-/backend

# 2. Install Python dependencies
python -m pip install -r requirements.txt

# 3. Create your local environment file
copy .env.example .env
# (Optional) Add STT_API_KEY in backend/.env to use STT.ai Whisper Large V3 Turbo,
# or leave it blank to use local offline multilingual Whisper automatically.

# 4. Run the FastAPI server (serves both API & Frontend)
python -m uvicorn app.main:app --reload --reload-dir app --port 8000
```

Open **http://127.0.0.1:8000** in Chrome or Edge.

### Run Automated Tests

```powershell
cd backend
$env:DATABASE_URL="sqlite://"
python -m pytest tests/test_auth.py tests/test_meetings.py -v
```
