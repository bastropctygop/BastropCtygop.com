# Staff area

The staff tools live at `/admin`. The public site stays a static Astro build. The Cloudflare Worker renders the staff pages and checks the session before it sends any of them.

A small **Staff Login** link in the site footer points here. The pages send `noindex, nofollow`, and `/admin` is not part of the sitemap.

## Sign in

Leave the username blank to use the shared office password (`ADMIN_PASSWORD`). The optional name on that sign-in is stored on the change history. If it is blank, those edits are labeled Admin. A username signs in as that account. The account’s display name is stored on the history, and the password is a PBKDF2 hash on the user row, not the shared secret.

The cookie signature key is `ADMIN_SESSION_SECRET`. Both secrets are set with `wrangler secret put`. They are not in git. A wrong password is limited to 10 failures per IP per 15 minutes.

The session cookie is HttpOnly, SameSite=Strict, and lasts 12 hours. It is marked Secure on HTTPS. Local `http://127.0.0.1` omits Secure so a browser on the dev server will keep the cookie.

Account roles are Admin, Event Coordinator, and Precinct chair. A login can hold more than one at the same time. Admin can do every task. Event Coordinator can review event requests. A person with both can do everything. The shared office login remains the row `shared-admin` and stays an Admin.

## Database

The D1 database is `bcrp-admin` (`f8bc8d63-6db4-46b0-ba7c-77b21c23a75c`), bound as `DB`.

The Worker creates the tables itself the first time someone opens `/admin`, `/rsvp`, submits a public event or volunteer form, or the morning job runs. The SQL is in `migrations/0001_admin.sql`, `migrations/0002_user_accounts.sql`, and `migrations/0003_intake.sql`. You do not need to run a remote migration.

Public event submissions are `POST /api/event-request` and land in `event_requests`. Volunteer sign-ups are `POST /api/volunteer-signup`, create a People row, and land in `volunteer_signups`. Both store a hash of the IP address, not the address itself. The contact form is unchanged.

Nothing is hard-deleted. Remove crosses a row out, records who did it and when, and leaves it visible. Restore brings it back. Every create and update writes a revision with the before and after fields.

## Email

The reminder switch on **Settings** starts off. No reminder, RSVP, coverage, office, or thank-you mail goes out until a chair turns it on.

A second switch, **Email admins on new event requests / volunteer sign-ups**, also starts off. When it is on, a new volunteer sign-up emails bastropctygop@gmail.com, and the morning job lists sign-ups still marked New.

New event requests email every active admin or event coordinator who has an email on Users, whether or not that switch is on. Approving a request emails the submitter the same way. The Apps Script relay delivers to the address in `to`. Approval and request mail are logged on the email log. A failed email does not undo the approval.

The morning job runs at about 8:00 AM Central (13:00 UTC during daylight time, 14:00 UTC during standard time). It sends only when the Chicago clock says 8.

Mail uses the same Google Apps Script relay as the contact form. That script already delivers to any valid address: its `doPost` checks the token, then calls `GmailApp.sendEmail` with the `to` field. No Apps Script change and no new deployment are required.

Staff mail sends this JSON:

```json
{
  "token": "<APPS_SCRIPT_TOKEN>",
  "to": "volunteer@example.com",
  "replyTo": "bastropctygop@gmail.com",
  "subject": "[bastropctygop.com] Reminder: you are scheduled tomorrow",
  "message": "Hello ...",
  "bccParty": false
}
```

`bccParty: false` keeps a copy out of the party inbox. The staff email log is the record. Reply-To is the party inbox.

The contact form is unchanged and still looks up recipients in `worker/contact-directory.js`.

## Local check

```sh
# .dev.vars is gitignored
# ADMIN_PASSWORD=...
# ADMIN_SESSION_SECRET=...

npm run build
npx wrangler dev --local --port 8787
```

`remote: false` on the D1 binding keeps `wrangler dev` on a local database.
