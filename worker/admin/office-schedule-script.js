/**
 * Browser script for office scheduling forms. Served as /admin/assets/office-schedule.js.
 * Kept as a string so the Worker bundle does not run it.
 */
export const OFFICE_SCHEDULE_SCRIPT = `function pad(value) {
  return String(value).padStart(2, "0");
}

function monthBounds(year, monthIndex) {
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  return {
    start: start.getUTCFullYear() + "-" + pad(start.getUTCMonth() + 1) + "-" + pad(start.getUTCDate()),
    end: end.getUTCFullYear() + "-" + pad(end.getUTCMonth() + 1) + "-" + pad(end.getUTCDate()),
  };
}

function chicagoToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const map = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return { year: Number(map.year), month: Number(map.month) };
}

function applyMonth(form, offset) {
  const today = chicagoToday();
  const monthIndex = today.month - 1 + offset;
  const bounds = monthBounds(today.year, monthIndex);
  const start = form.querySelector("[name=start_date]");
  const end = form.querySelector("[name=end_date]");
  if (start) start.value = bounds.start;
  if (end) end.value = bounds.end;
  const target = form.querySelector("[name=target_month]");
  if (target) target.value = bounds.start.slice(0, 7);
}

document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest("[data-month-pick]");
  if (!(button instanceof HTMLElement)) return;
  const form = button.closest("form");
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  applyMonth(form, Number(button.getAttribute("data-month-pick") || "0"));
});

document.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.name !== "weekday") return;
  const row = target.closest(".shift-day");
  if (!row) return;
  row.querySelectorAll("input[type=time], input[type=number]").forEach((input) => {
    if (input instanceof HTMLInputElement) input.disabled = !target.checked;
  });
});
`;
