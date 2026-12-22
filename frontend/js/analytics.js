/* ==========================================================================
   Clario — Analytics Page Logic (Pure JavaScript)
   Backend-ready structure: update API_BASE to load live FastAPI metrics.
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
  const API = window.ClarioAPI;

  /* ------------------------------------------------------------------------
     Fallback Sample Datasets (Used only if backend server is offline)
  ------------------------------------------------------------------------ */
  const ANALYTICS_DATA = {
    week: {
      label: "This Week",
      activitySubtitle: "Meetings conducted across the week",
      totalMeetings: 24,
      meetingHours: "18 hrs",
      tasksExtracted: 56,
      tasksCompleted: 42,
      completionRate: 75,
      taskStatus: {
        completed: 42,
        inProgress: 8,
        pending: 6,
      },
      activity: [
        { day: "Mon", fullDay: "Monday", value: 45 },
        { day: "Tue", fullDay: "Tuesday", value: 75 },
        { day: "Wed", fullDay: "Wednesday", value: 55 },
        { day: "Thu", fullDay: "Thursday", value: 90 },
        { day: "Fri", fullDay: "Friday", value: 65 },
        { day: "Sat", fullDay: "Saturday", value: 30 },
        { day: "Sun", fullDay: "Sunday", value: 45 },
      ],
    },
    month: {
      label: "This Month",
      activitySubtitle: "Weekly average meeting activity this month",
      totalMeetings: 94,
      meetingHours: "72 hrs",
      tasksExtracted: 218,
      tasksCompleted: 174,
      completionRate: 80,
      taskStatus: {
        completed: 174,
        inProgress: 26,
        pending: 18,
      },
      activity: [
        { day: "Mon", fullDay: "Monday", value: 62 },
        { day: "Tue", fullDay: "Tuesday", value: 84 },
        { day: "Wed", fullDay: "Wednesday", value: 70 },
        { day: "Thu", fullDay: "Thursday", value: 95 },
        { day: "Fri", fullDay: "Friday", value: 74 },
        { day: "Sat", fullDay: "Saturday", value: 28 },
        { day: "Sun", fullDay: "Sunday", value: 36 },
      ],
    },
    year: {
      label: "This Year",
      activitySubtitle: "Average weekday meeting distribution this year",
      totalMeetings: 1120,
      meetingHours: "846 hrs",
      tasksExtracted: 2640,
      tasksCompleted: 2165,
      completionRate: 82,
      taskStatus: {
        completed: 2165,
        inProgress: 295,
        pending: 180,
      },
      activity: [
        { day: "Mon", fullDay: "Monday", value: 58 },
        { day: "Tue", fullDay: "Tuesday", value: 80 },
        { day: "Wed", fullDay: "Wednesday", value: 68 },
        { day: "Thu", fullDay: "Thursday", value: 88 },
        { day: "Fri", fullDay: "Friday", value: 64 },
        { day: "Sat", fullDay: "Saturday", value: 25 },
        { day: "Sun", fullDay: "Sunday", value: 34 },
      ],
    },
  };

  let activeRange = "week";
  let currentData = ANALYTICS_DATA.week;

  /* ------------------------------------------------------------------------
     Elements
  ------------------------------------------------------------------------ */
  const dateFilterBtns = document.querySelectorAll(".date-filter-btn");
  const downloadPdfBtn = document.getElementById("downloadPdfBtn");

  const valTotalMeetings = document.getElementById("valTotalMeetings");
  const valMeetingHours = document.getElementById("valMeetingHours");
  const valTasksExtracted = document.getElementById("valTasksExtracted");
  const valTasksCompleted = document.getElementById("valTasksCompleted");

  const completionRateText = document.getElementById("completionRateText");
  const completionProgressBar = document.getElementById("completionProgressBar");
  const completionProgressFill = document.getElementById("completionProgressFill");
  const completionSummaryNote = document.getElementById("completionSummaryNote");
  const completionRangeLabel = document.getElementById("completionRangeLabel");

  const activitySubtitle = document.getElementById("activitySubtitle");
  const chartYAxis = document.getElementById("chartYAxis");
  const meetingActivityBars = document.getElementById("meetingActivityBars");

  const statusCompletedCount = document.getElementById("statusCompletedCount");
  const statusInProgressCount = document.getElementById("statusInProgressCount");
  const statusPendingCount = document.getElementById("statusPendingCount");
  const statusCompletedBar = document.getElementById("statusCompletedBar");
  const statusInProgressBar = document.getElementById("statusInProgressBar");
  const statusPendingBar = document.getElementById("statusPendingBar");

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

  /* ------------------------------------------------------------------------
     Real-Time Backend Data Loader (GET /api/v1/analytics?range=...)
  ------------------------------------------------------------------------ */
  const fetchAnalyticsData = async (range) => {
    if (API) {
      try {
        const payload = await API.apiFetch(`/analytics?range=${encodeURIComponent(range)}`, {
          method: "GET",
        });
        if (payload && typeof payload.totalMeetings !== "undefined") {
          return payload;
        }
      } catch {
        // Fallback to sample data below when backend is offline
      }
    }
    return ANALYTICS_DATA[range] || ANALYTICS_DATA.week;
  };

  /* ------------------------------------------------------------------------
     Render Analytics Dashboard
  ------------------------------------------------------------------------ */
  const renderAnalytics = (data) => {
    currentData = data;

    // 1. Statistics Cards
    valTotalMeetings.textContent = String(data.totalMeetings);
    valMeetingHours.textContent = data.meetingHours;
    valTasksExtracted.textContent = String(data.tasksExtracted);
    valTasksCompleted.textContent = String(data.tasksCompleted);

    // 2. Task Completion Progress Bar
    const rate = Math.max(0, Math.min(100, Number(data.completionRate) || 0));
    completionRateText.textContent = `${rate}%`;
    completionProgressBar.setAttribute("aria-valuenow", String(rate));
    completionProgressFill.style.width = `${rate}%`;
    completionSummaryNote.textContent = `${data.tasksCompleted} of ${data.tasksExtracted} extracted tasks completed`;
    completionRangeLabel.textContent = data.label;

    // 3. Meeting Activity Vertical Bar Chart (Dynamic Y-axis scaling for live counts!)
    activitySubtitle.textContent = data.activitySubtitle;
    const rawMax = Math.max(4, ...data.activity.map((item) => item.value));
    const axisMax = rawMax <= 10 ? Math.ceil(rawMax / 4) * 4 : Math.ceil(rawMax / 20) * 20;
    chartYAxis.innerHTML = [
      axisMax,
      Math.round(axisMax * 0.75),
      Math.round(axisMax * 0.5),
      Math.round(axisMax * 0.25),
      0,
    ]
      .map((tick) => `<span>${tick}</span>`)
      .join("");

    meetingActivityBars.innerHTML = "";
    data.activity.forEach((item) => {
      const heightPct = Math.max(4, Math.round((item.value / axisMax) * 100));
      const col = document.createElement("div");
      col.className = "chart-col";
      col.innerHTML = `
        <span class="chart-bar-val">${item.value}</span>
        <div class="chart-bar" style="height: ${heightPct}%;" title="${item.fullDay}: ${item.value} meetings"></div>
        <span class="chart-day-label">${item.day}</span>
      `;
      meetingActivityBars.appendChild(col);
    });

    // 4. Task Status Breakdown
    const { completed, inProgress, pending } = data.taskStatus;
    const statusTotal = Math.max(1, completed + inProgress + pending);

    statusCompletedCount.textContent = String(completed);
    statusInProgressCount.textContent = String(inProgress);
    statusPendingCount.textContent = String(pending);

    statusCompletedBar.style.width = `${Math.round((completed / statusTotal) * 100)}%`;
    statusInProgressBar.style.width = `${Math.round((inProgress / statusTotal) * 100)}%`;
    statusPendingBar.style.width = `${Math.round((pending / statusTotal) * 100)}%`;
  };

  /* ------------------------------------------------------------------------
     Date Filter Interaction
  ------------------------------------------------------------------------ */
  dateFilterBtns.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const range = btn.dataset.range;
      if (!range || range === activeRange) return;

      activeRange = range;
      dateFilterBtns.forEach((b) => b.classList.toggle("active", b === btn));

      const data = await fetchAnalyticsData(range);
      renderAnalytics(data);
    });
  });

  /* ------------------------------------------------------------------------
     Download Report as PDF (jsPDF + Print-to-PDF Fallback)
  ------------------------------------------------------------------------ */
  const exportAnalyticsPdf = () => {
    const data = currentData;

    if (window.jspdf && window.jspdf.jsPDF) {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ unit: "pt", format: "a4" });

      // Header Banner
      doc.setFillColor(14, 14, 14);
      doc.rect(0, 0, 595, 92, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(22);
      doc.text("CLARIO — Analytics Report", 40, 46);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.setTextColor(200, 200, 200);
      doc.text(
        `Period: ${data.label}   |   Generated: ${new Date().toLocaleDateString()}`,
        40,
        68
      );

      // Key Statistics
      doc.setTextColor(20, 20, 20);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text("1. Performance Statistics", 40, 130);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      const statsLines = [
        `Total Meetings: ${data.totalMeetings}`,
        `Meeting Hours: ${data.meetingHours}`,
        `Tasks Extracted: ${data.tasksExtracted}`,
        `Tasks Completed: ${data.tasksCompleted}`,
        `Task Completion Rate: ${data.completionRate}%`,
      ];
      statsLines.forEach((line, idx) => {
        doc.text(line, 52, 154 + idx * 20);
      });

      // Meeting Activity
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text("2. Weekly Meeting Activity", 40, 282);

      let y = 308;
      const maxVal = Math.max(100, ...data.activity.map((a) => a.value));
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      data.activity.forEach((item) => {
        doc.setTextColor(30, 30, 30);
        doc.text(item.fullDay, 52, y);
        doc.setFillColor(230, 230, 230);
        doc.rect(145, y - 9, 320, 10, "F");
        doc.setFillColor(45, 45, 45);
        doc.rect(145, y - 9, Math.round((item.value / maxVal) * 320), 10, "F");
        doc.text(String(item.value), 480, y);
        y += 24;
      });

      // Task Status
      doc.setTextColor(20, 24, 38);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text("3. Task Status Breakdown", 40, y + 24);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(11);
      doc.text(`Completed: ${data.taskStatus.completed}`, 52, y + 48);
      doc.text(`In Progress: ${data.taskStatus.inProgress}`, 52, y + 68);
      doc.text(`Pending: ${data.taskStatus.pending}`, 52, y + 88);

      const fileSlug = data.label.toLowerCase().replace(/\s+/g, "-");
      doc.save(`clario-analytics-${fileSlug}.pdf`);
      showToast(`Downloaded clario-analytics-${fileSlug}.pdf`);
      return;
    }

    // Offline fallback: browser Print-to-PDF dialog
    window.print();
  };

  downloadPdfBtn.addEventListener("click", exportAnalyticsPdf);

  // Initial load
  fetchAnalyticsData(activeRange).then(renderAnalytics);
});
