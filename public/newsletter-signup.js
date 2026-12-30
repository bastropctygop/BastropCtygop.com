(function () {
  const form = document.getElementById("newsletter-form");
  if (!form) return;

  const errorBox = document.getElementById("newsletter-error");
  const errorText = document.getElementById("newsletter-error-text");
  const successBox = document.getElementById("newsletter-success");
  const successText = document.getElementById("newsletter-success-text");
  const previewNote = document.getElementById("newsletter-preview-note");
  const previewBanner = document.getElementById("newsletter-preview-banner");
  const submitButton = document.getElementById("newsletter-submit");
  const fieldIds = ["firstName", "lastName", "email", "phone", "street", "city", "state", "zip"];

  function showFieldError(id, message) {
    const field = document.getElementById(id);
    const slot = document.getElementById(id + "-error");
    if (field) field.setAttribute("aria-invalid", message ? "true" : "false");
    if (!slot) return;
    slot.textContent = message || "";
    slot.classList.toggle("hidden", !message);
  }

  function clearErrors() {
    fieldIds.forEach(function (id) {
      showFieldError(id, "");
    });
    if (errorBox) errorBox.classList.add("hidden");
    if (errorText) errorText.textContent = "";
  }

  fetch("/api/subscribe", { headers: { Accept: "application/json" } })
    .then(function (response) {
      return response.json();
    })
    .then(function (data) {
      if (data && data.preview && previewBanner) {
        previewBanner.classList.remove("hidden");
      }
    })
    .catch(function () {});

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    clearErrors();
    if (successBox) successBox.classList.add("hidden");
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Signing up…";
    }

    try {
      const response = await fetch("/api/subscribe", {
        method: "POST",
        body: new FormData(form),
      });
      const data = await response.json().catch(function () {
        return {};
      });

      if (!response.ok || data.ok !== true) {
        const fields = data.fields || {};
        fieldIds.forEach(function (id) {
          showFieldError(id, fields[id] || "");
        });
        if (errorText) errorText.textContent = data.error || "We could not complete that sign-up. Please try again.";
        if (errorBox) errorBox.classList.remove("hidden");
        return;
      }

      if (successText) successText.textContent = data.message || "Thanks! You're signed up.";
      if (previewNote) previewNote.classList.toggle("hidden", !data.preview);
      if (successBox) {
        successBox.classList.remove("hidden");
        successBox.focus();
      }
      form.reset();
      const state = document.getElementById("state");
      if (state) state.value = "TX";
    } catch (err) {
      if (errorText) errorText.textContent = "We could not complete that sign-up. Please try again.";
      if (errorBox) errorBox.classList.remove("hidden");
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = "Subscribe";
      }
    }
  });
})();
