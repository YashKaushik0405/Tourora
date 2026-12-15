const plannerForm = document.querySelector("#ai-planner");
const plannerOutput = document.querySelector("#planner-output");
const plannerMessage = document.querySelector("#planner-message");
const plannerSubmit = plannerForm?.querySelector("[type=submit]");
let generatedPlan = null;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function showPlannerMessage(message, isError = false) {
  if (!plannerMessage) return;
  plannerMessage.textContent = message;
  plannerMessage.classList.toggle("error", isError);
}

function renderPlan(plan) {
  plannerOutput.innerHTML = `<div class="planner-result-head"><div><span class="eyebrow">YOUR AI-GENERATED PLAN</span><h2>${escapeHtml(plan.title)}</h2><p>${escapeHtml(plan.summary)}</p></div><button type="button" class="btn btn-small" id="download-plan">Download calendar</button></div>${plan.days.map((day) => `<article class="planner-day"><h3>Day ${day.dayNumber}: ${escapeHtml(day.theme)}</h3><ol>${day.activities.map((activity) => `<li><time>${escapeHtml(activity.startTime)}–${escapeHtml(activity.endTime)}</time><div><b>${escapeHtml(activity.place)}</b><p>${escapeHtml(activity.activity)}</p><small>${escapeHtml(activity.reason)}</small></div></li>`).join("")}</ol></article>`).join("")}<p class="planner-disclaimer">AI suggestions use Tourora’s curated destination list. Opening hours, travel times, and access can change; verify locally before travelling.</p>`;
  plannerOutput.hidden = false;
  document.querySelector("#download-plan")?.addEventListener("click", downloadCalendar);
}

function toIcsDate(dateString, timeString) {
  const date = dateString.replaceAll("-", "");
  const time = timeString.replace(":", "") + "00";
  return `${date}T${time}`;
}

function icsEscape(value) {
  return String(value).replaceAll("\\", "\\\\").replaceAll(";", "\\;").replaceAll(",", "\\,").replace(/[\r\n]/g, "\\n");
}

function downloadCalendar() {
  if (!generatedPlan) return;
  const startDate = plannerForm.elements.namedItem("startDate").value;
  const events = generatedPlan.days.flatMap((day) => day.activities.map((activity) => {
    const eventDate = new Date(`${startDate}T00:00:00`);
    eventDate.setDate(eventDate.getDate() + day.dayNumber - 1);
    const date = `${eventDate.getFullYear()}-${String(eventDate.getMonth() + 1).padStart(2, "0")}-${String(eventDate.getDate()).padStart(2, "0")}`;
    return ["BEGIN:VEVENT", `UID:${crypto.randomUUID()}@tourora`, `DTSTAMP:${new Date().toISOString().replaceAll("-", "").replaceAll(":", "").replace(/\.\d{3}/, "")}`, `DTSTART:${toIcsDate(date, activity.startTime)}`, `DTEND:${toIcsDate(date, activity.endTime)}`, `SUMMARY:${icsEscape(activity.place)} — ${icsEscape(activity.activity)}`, `DESCRIPTION:${icsEscape(activity.reason)}`, "END:VEVENT"].join("\r\n");
  }));
  const calendar = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Tourora//AI Trip Planner//EN", "CALSCALE:GREGORIAN", ...events, "END:VCALENDAR"].join("\r\n");
  const url = URL.createObjectURL(new Blob([calendar], { type: "text/calendar;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "tourora-itinerary.ics";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function initializePlanner() {
  if (!plannerForm) return;
  try {
    const config = await fetch("/api/config", { credentials: "same-origin" }).then((response) => response.json());
    if (!config.aiPlannerEnabled) {
      showPlannerMessage("The AI planner is not configured on this server yet. Add an OpenAI API key to enable it.", true);
      plannerSubmit.disabled = true;
    }
  } catch {
    showPlannerMessage("Could not connect to the Tourora server. Start it with npm start and reload.", true);
    plannerSubmit.disabled = true;
  }

  const interestBoxes = [...plannerForm.querySelectorAll("[name=interests]")];
  interestBoxes.forEach((checkbox) => checkbox.addEventListener("change", () => {
    const selected = interestBoxes.filter((item) => item.checked);
    if (selected.length > 3) {
      checkbox.checked = false;
      showPlannerMessage("Choose no more than three interests.", true);
    } else if (selected.length) {
      showPlannerMessage("");
    }
  }));
  const startDateInput = plannerForm.elements.namedItem("startDate");
  const today = new Date();
  startDateInput.min = [today.getFullYear(), String(today.getMonth() + 1).padStart(2, "0"), String(today.getDate()).padStart(2, "0")].join("-");
  startDateInput.value ||= startDateInput.min;
  plannerForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    plannerSubmit.disabled = true;
    plannerSubmit.textContent = "Building your plan…";
    plannerOutput.hidden = true;
    showPlannerMessage("Creating a personalized itinerary from Tourora’s Jharkhand destination guide…");
    const data = Object.fromEntries(new FormData(plannerForm));
    data.days = Number(data.days);
    data.interests = [...plannerForm.querySelectorAll("[name=interests]:checked")].map((input) => input.value);
    try {
      const response = await fetch("/api/ai/plan", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 401) {
          showPlannerMessage("Sign in to generate and download an AI itinerary.", true);
          if (typeof openLoginModal === "function") openLoginModal();
          return;
        }
        throw new Error(result.error || "The planner could not create an itinerary.");
      }
      generatedPlan = result.plan;
      renderPlan(generatedPlan);
      showPlannerMessage("Your plan is ready. Download it to add the schedule to your calendar.");
    } catch (error) {
      showPlannerMessage(error.message, true);
    } finally {
      plannerSubmit.disabled = false;
      plannerSubmit.textContent = "Generate my itinerary";
    }
  });
}

document.addEventListener("DOMContentLoaded", initializePlanner);