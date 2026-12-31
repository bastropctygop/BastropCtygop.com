/**
 * Browser script for the staff print calendar. Served as /admin/assets/calendar-print.js.
 * Kept as a string so the Worker bundle does not run it.
 */
export const CALENDAR_PRINT_SCRIPT = `function fitPrintDays() {
  document.querySelectorAll(".print-day").forEach((day) => {
    const items = Array.from(day.querySelectorAll(".print-item"));
    const more = day.querySelector(".print-more");
    items.forEach((item) => {
      item.hidden = false;
    });
    if (more) {
      more.hidden = true;
      more.textContent = "";
    }
    let hiddenCount = 0;
    while (day.scrollHeight > day.clientHeight + 1 && items.length - hiddenCount > 0) {
      hiddenCount += 1;
      items[items.length - hiddenCount].hidden = true;
      if (more) {
        more.hidden = false;
        more.textContent = "+" + hiddenCount + " more";
      }
    }
  });
}

function startPrint() {
  fitPrintDays();
  window.print();
}

document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest(".print-now")) startPrint();
});

window.addEventListener("load", () => {
  startPrint();
});

window.addEventListener("beforeprint", () => {
  fitPrintDays();
});
`;
