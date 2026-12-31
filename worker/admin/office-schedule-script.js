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

function timesOverlap(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function renumberDay(day) {
  const weekday = day.getAttribute("data-weekday");
  const slots = Array.from(day.querySelectorAll(".shift-slot"));
  const count = day.querySelector("[name='rowcount_" + weekday + "']");
  if (count instanceof HTMLInputElement) count.value = String(slots.length);
  slots.forEach((slot, index) => {
    slot.querySelectorAll("input").forEach((input) => {
      if (!(input instanceof HTMLInputElement)) return;
      const kind = input.name.split("_")[0];
      if (kind !== "start" && kind !== "end" && kind !== "needed") return;
      input.name = kind + "_" + weekday + "_" + index;
      input.id = input.name;
      const label = slot.querySelector("label[for='" + kind + "_" + weekday + "_" + index + "']") || input.closest(".form-row")?.querySelector("label");
      if (label) label.setAttribute("for", input.name);
    });
  });
}

function setDayEnabled(day, enabled) {
  day.querySelectorAll("input[type=time], input[type=number], .add-slot, .remove-slot").forEach((input) => {
    if (input instanceof HTMLInputElement || input instanceof HTMLButtonElement) input.disabled = !enabled;
  });
}

function dayRows(day) {
  return Array.from(day.querySelectorAll(".shift-slot")).map((slot) => {
    const start = slot.querySelector("input[name^='start_']");
    const end = slot.querySelector("input[name^='end_']");
    const needed = slot.querySelector("input[name^='needed_']");
    return {
      start: start instanceof HTMLInputElement ? start.value : "",
      end: end instanceof HTMLInputElement ? end.value : "",
      needed: needed instanceof HTMLInputElement ? needed.value : "1",
    };
  });
}

function showDayError(day, message) {
  let error = day.querySelector(".error");
  if (!message) {
    if (error) error.remove();
    return;
  }
  if (!error) {
    error = document.createElement("p");
    error.className = "error";
    day.appendChild(error);
  }
  error.textContent = message;
}

function validateDay(day) {
  const box = day.querySelector("input[name=weekday]");
  if (!(box instanceof HTMLInputElement) || !box.checked) {
    showDayError(day, "");
    return true;
  }
  const rows = dayRows(day);
  for (const row of rows) {
    if (!row.start || !row.end || row.end <= row.start) {
      showDayError(day, "Each shift needs a start and a later end time.");
      return false;
    }
  }
  for (let i = 0; i < rows.length; i += 1) {
    for (let j = i + 1; j < rows.length; j += 1) {
      if (timesOverlap(rows[i].start, rows[i].end, rows[j].start, rows[j].end)) {
        showDayError(day, "These shifts overlap. Back-to-back times such as 10:00-14:00 and 14:00-18:00 are allowed.");
        return false;
      }
    }
  }
  showDayError(day, "");
  return true;
}

document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const monthButton = target.closest("[data-month-pick]");
  if (monthButton instanceof HTMLElement) {
    const form = monthButton.closest("form");
    if (form instanceof HTMLFormElement) {
      event.preventDefault();
      applyMonth(form, Number(monthButton.getAttribute("data-month-pick") || "0"));
    }
    return;
  }
  const add = target.closest(".add-slot");
  if (add instanceof HTMLElement) {
    const day = add.closest(".shift-day");
    const slots = day && day.querySelector(".shift-slots");
    const last = slots && slots.lastElementChild;
    if (day && slots && last) {
      event.preventDefault();
      slots.appendChild(last.cloneNode(true));
      renumberDay(day);
    }
    return;
  }
  const remove = target.closest(".remove-slot");
  if (remove instanceof HTMLElement) {
    const day = remove.closest(".shift-day");
    const slot = remove.closest(".shift-slot");
    if (day && slot && day.querySelectorAll(".shift-slot").length > 1) {
      event.preventDefault();
      slot.remove();
      renumberDay(day);
    }
    return;
  }
  const copy = target.closest("[data-copy-saturday]");
  if (copy instanceof HTMLElement) {
    const form = copy.closest("form");
    const saturday = form && form.querySelector(".shift-day[data-weekday='6']");
    if (!(form instanceof HTMLFormElement) || !saturday) return;
    event.preventDefault();
    const rows = dayRows(saturday);
    form.querySelectorAll(".shift-day").forEach((day) => {
      if (day === saturday) return;
      const box = day.querySelector("input[name=weekday]");
      if (!(box instanceof HTMLInputElement) || !box.checked) return;
      const slots = day.querySelector(".shift-slots");
      const template = slots && slots.querySelector(".shift-slot");
      if (!slots || !template) return;
      slots.innerHTML = "";
      rows.forEach((row) => {
        const clone = template.cloneNode(true);
        slots.appendChild(clone);
        const start = clone.querySelector("input[name^='start_']");
        const end = clone.querySelector("input[name^='end_']");
        const needed = clone.querySelector("input[name^='needed_']");
        if (start instanceof HTMLInputElement) start.value = row.start;
        if (end instanceof HTMLInputElement) end.value = row.end;
        if (needed instanceof HTMLInputElement) needed.value = row.needed;
      });
      renumberDay(day);
    });
  }
});

document.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.name !== "weekday") return;
  const day = target.closest(".shift-day");
  if (day) setDayEnabled(day, target.checked);
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (!form.querySelector("[name=_action][value=preview-recurring]")) return;
  let ok = true;
  form.querySelectorAll(".shift-day").forEach((day) => {
    if (!validateDay(day)) ok = false;
  });
  if (!ok) event.preventDefault();
});

document.querySelectorAll(".shift-day").forEach((day) => {
  const box = day.querySelector("input[name=weekday]");
  if (box instanceof HTMLInputElement) setDayEnabled(day, box.checked);
});
`;
