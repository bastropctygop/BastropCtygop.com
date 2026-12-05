# Staff area

The staff tools live at `/admin`. The public site stays a static Astro build. The Cloudflare Worker renders the staff pages and checks the session before it sends any of them.

A small **Staff Login** link in the site footer points here. The pages send `noindex, nofollow`, and `/admin` is not part of the sitemap.

## Sign in

There is one shared office password and no username. The optional name on the login form is stored on the change history. If it is blank, edits are labeled Admin.

The password is `ADMIN_PASSWORD` and the cookie signature key is `ADMIN_SESSION_SECRET`. Both are Worker secrets. They are not in git. A wrong password is limited to 10 failures per IP per 15 minutes.

The session cookie is HttpOnly, SameSite=Strict, and lasts 12 hours. It is marked Secure on HTTPS. Local `http://127.0.0.1` omits Secure so a browser on the dev server will keep the cookie.

Two roles exist in the database: Admin (the shared login) and Precinct chair (reserved). A later per-chair login can be a row in `users` with `login_kind = individual`, a `password_hash`, and a link to a person. That login is not built yet.

## Database

The D1 database is `bcrp-admin` (`f8bc8d63-6db4-46b0-ba7c-77b21c23a75c`), bound as `DB`.

The Worker creates the tables itself the first time someone opens `/admin`, `/rsvp`, or the morning job runs. The same SQL is in `migrations/0001_admin.sql`. You do not need to run a remote migration.

Nothing is hard-deleted. Remove crosses a row out, records who did it and when, and leaves it visible. Restore brings it back. Every create and update writes a revision with the before and after fields.

## Email

The switch on **Settings** starts off. No reminder, RSVP, coverage, office, or thank-you mail goes out until a chair turns it on.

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
