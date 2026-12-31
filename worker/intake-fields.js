/**
 * Field rules for the public event and volunteer forms.
 * Length limits match the inputs on those pages.
 */

export const EVENT_CATEGORIES = [
  "Monthly Meeting",
  "Fundraiser",
  "Convention",
  "Election",
  "Community",
];

export const VOLUNTEER_INTERESTS = [
  "Door Knocking & Block Walking",
  "Phone Banking & Outreach",
  "Poll Watching & Election Clerk",
  "Event Set-Up & Planning",
  "Office Administration",
  "Host a House Meeting",
];

export const VOLUNTEER_AVAILABILITY = [
  "weekday_mornings",
  "weekday_afternoons",
  "weekday_evenings",
  "saturday_morning",
  "saturday_afternoon",
];

export const VOLUNTEER_HOURS = [
  ["under_5", "Less than 5 hours per month"],
  ["5_10", "5 - 10 hours per month"],
  ["10_20", "10 - 20 hours per month"],
  ["over_20", "20+ hours per month"],
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {string} value
 */
export function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * @param {string} value
 */
export function validEmail(value) {
  return EMAIL_RE.test(value) && !/[\r\n]/.test(value);
}

/**
 * @param {string} value
 */
export function validHttpUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * First and second clock times in a phrase such as "6:00 PM – 8:00 PM".
 * @param {string} text
 * @returns {{ start: string | null, end: string | null }}
 */
export function parseClockRange(text) {
  const found = [];
  const pattern = /(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/gi;
  let match = pattern.exec(text);
  while (match && found.length < 2) {
    let hour = Number(match[1]);
    const minute = Number(match[2] || "0");
    const pm = match[3].toLowerCase().startsWith("p");
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59) {
      if (pm && hour !== 12) hour += 12;
      if (!pm && hour === 12) hour = 0;
      found.push(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`);
    }
    match = pattern.exec(text);
  }
  return { start: found[0] || null, end: found[1] || null };
}

/**
 * Calendar start and end from the submitted date and free-text time.
 * The original time phrase is kept on the request either way.
 * @param {{ event_date: string, event_end_date: string, event_time: string }} input
 */
export function calendarTimes(input) {
  const clocks = parseClockRange(input.event_time);
  const startClock = clocks.start || "09:00";
  const startsAt = `${input.event_date}T${startClock}`;
  let endsAt = "";
  if (input.event_end_date) {
    endsAt = `${input.event_end_date}T${clocks.end || clocks.start || "17:00"}`;
  } else if (clocks.end && clocks.end > startClock) {
    endsAt = `${input.event_date}T${clocks.end}`;
  }
  return { startsAt, endsAt };
}

/**
 * @param {Record<string, string>} input
 * @param {{ staff?: boolean }} [options]
 */
export function validateEventRequest(input, options = {}) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!input.submitter_name) errors.submitter_name = "Enter your name.";
  if (!validEmail(input.submitter_email)) errors.submitter_email = "Enter a valid email address.";
  if (!input.title) errors.title = "Enter the event title.";
  if (!EVENT_CATEGORIES.includes(input.category)) errors.category = "Choose a category.";
  if (!isIsoDate(input.event_date)) errors.event_date = "Enter the event date.";
  if (input.event_end_date && !isIsoDate(input.event_end_date)) {
    errors.event_end_date = "Enter a valid end date, or leave it blank.";
  }
  if (!errors.event_date && !errors.event_end_date && input.event_end_date && input.event_end_date < input.event_date) {
    errors.event_end_date = "The end date is before the start date.";
  }
  if (!input.event_time) errors.event_time = "Enter the time.";
  if (!input.location) errors.location = "Enter the venue name.";
  if (!input.address) errors.address = "Enter the address.";
  if (!input.description) errors.description = "Enter a description.";
  if (!validHttpUrl(input.registration_url)) errors.registration_url = "Enter a web address that starts with http:// or https://.";
  if (!options.staff && !input.turnstile) errors.turnstile = "Complete the verification check.";
  return errors;
}

/**
 * @param {Record<string, string> & { interests: string[] }} input
 */
export function validateVolunteerSignup(input) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!input.name) errors.name = "Enter your name.";
  if (!validEmail(input.email)) errors.email = "Enter a valid email address.";
  if (!input.phone) errors.phone = "Enter a phone number.";
  const unknown = input.interests.filter((item) => !VOLUNTEER_INTERESTS.includes(item));
  if (unknown.length) errors.interests = "Choose interests from the list.";
  if (!VOLUNTEER_HOURS.some(([value]) => value === input.hours)) {
    errors.hours = "Choose how much time you can give.";
  }
  const unknownAvailability = (input.availability || []).filter((item) => !VOLUNTEER_AVAILABILITY.includes(item));
  if (unknownAvailability.length) errors.availability = "Choose availability from the list.";
  if (!input.turnstile) errors.turnstile = "Complete the verification check.";
  return errors;
}

/**
 * @param {string} value
 */
export function hoursLabel(value) {
  return VOLUNTEER_HOURS.find(([item]) => item === value)?.[1] || value;
}
