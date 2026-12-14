/**
 * Browser script for staff pages. Served as /admin/assets/password-toggle.js.
 * Kept as a string so the Worker bundle does not run it.
 */
export const PASSWORD_TOGGLE_SCRIPT = `document.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const button = target.closest(".password-toggle");
  if (!(button instanceof HTMLButtonElement)) return;
  const field = button.closest(".password-field");
  const input = field && field.querySelector("input");
  if (!(input instanceof HTMLInputElement)) return;
  const show = input.type === "password";
  input.type = show ? "text" : "password";
  button.setAttribute("aria-pressed", show ? "true" : "false");
  button.setAttribute("aria-label", show ? "Hide password" : "Show password");
  const open = button.querySelector(".icon-show");
  const shut = button.querySelector(".icon-hide");
  if (open instanceof HTMLElement) open.hidden = show;
  if (shut instanceof HTMLElement) shut.hidden = !show;
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const message = form.getAttribute("data-confirm");
  if (message && !window.confirm(message)) {
    event.preventDefault();
    return;
  }
  form.querySelectorAll(".password-field input").forEach((input) => {
    if (input instanceof HTMLInputElement) input.type = "password";
  });
  form.querySelectorAll(".password-toggle").forEach((button) => {
    if (!(button instanceof HTMLButtonElement)) return;
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", "Show password");
    const open = button.querySelector(".icon-show");
    const shut = button.querySelector(".icon-hide");
    if (open instanceof HTMLElement) open.hidden = false;
    if (shut instanceof HTMLElement) shut.hidden = true;
  });
});
`;
