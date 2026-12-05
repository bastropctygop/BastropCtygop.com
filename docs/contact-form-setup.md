# Contact form setup

Visitors send a message from `/contact/`. The website never shows an individual person’s email address. The Cloudflare Worker checks the form, then asks a Google Apps Script (running as bastropctygop@gmail.com) to deliver it.

Until the three secrets below are set, the contact page says the form is temporarily unavailable and gives the office phone number. The rest of the site keeps working.

The Turnstile widget already exists. Its public site key is in `src/config/site.ts`:

`0x4AAAAAAGfIPZB7U_Z888TM`

Domains on that widget: bastropctygop.com, www.bastropctygop.com, and bastropctygop-com.bastropctygop.workers.dev. Do not create a second widget.

## Secrets to set on the Worker

Set these on the Worker named `bastropctygop-com`. Run each command from the project folder and paste the value when asked. Do not put these values in `wrangler.jsonc` or in git.

| Secret name | What to paste |
| --- | --- |
| `TURNSTILE_SECRET_KEY` | The secret key for the existing Turnstile widget (Cloudflare dashboard → Turnstile → the bastropctygop widget → secret key). |
| `APPS_SCRIPT_URL` | The Apps Script web app URL. It ends in `/exec`. |
| `APPS_SCRIPT_TOKEN` | A long random password you invent. The same text goes in the Apps Script property of the same name. |

```sh
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put APPS_SCRIPT_URL
npx wrangler secret put APPS_SCRIPT_TOKEN
```

There is one plain setting, not a secret, in `wrangler.jsonc`:

| Name | Default | Meaning |
| --- | --- | --- |
| `BCC_PARTY` | `true` | The party inbox bastropctygop@gmail.com also receives a copy. Set this to `false` and redeploy to stop the copy. |

The Apps Script has the same switch as a script property named `BCC_PARTY_INBOX`. Leave it unset to keep the copy. Set it to the text `false` to stop the copy from the Google side.

## 1. Create the Apps Script

1. Sign in to Google as **bastropctygop@gmail.com**.
2. Open [script.google.com](https://script.google.com) and click **New project**.
3. Replace the sample code with the full contents of `apps-script/Code.gs` in this repository. Name the project something like `BCRP contact form`.
4. Click the gear (**Project settings**). Under **Script properties**, add:

   | Property | Value |
   | --- | --- |
   | `APPS_SCRIPT_TOKEN` | The same long password you will store as the Worker secret `APPS_SCRIPT_TOKEN`. |

5. Click **Deploy** → **New deployment**.
6. Click the gear next to “Select type” and choose **Web app**.
7. Set **Execute as** to **Me (bastropctygop@gmail.com)**.
8. Set **Who has access** to **Anyone**.
9. Click **Deploy** and authorize the script when Google asks. It needs permission to send email as that Gmail account.
10. Copy the **Web app URL** (the one that ends in `/exec`). That URL is the Worker secret `APPS_SCRIPT_URL`.
11. Open that URL in a browser. You should see the sentence `Bastrop County Republican Party contact relay is on.` If Google asks you to sign in, the access setting is not **Anyone**. Deploy a new version and choose **Anyone** again.

When you change `Code.gs` later: **Deploy** → **Manage deployments** → pencil → **New version** → **Deploy**. The URL stays the same.

## 2. Set the Worker secrets

Use the three `wrangler secret put` commands in the table above. `secret put` publishes a new Worker version, so do this after the site code that contains `/api/contact` is deployed.

## 3. Check the form

Open `https://bastropctygop.com/contact/` (or the workers.dev address). The form should show the person list and the Turnstile box, not the “temporarily unavailable” message. Send a test message to **Bastrop County Republican Party — General office**. It should arrive at bastropctygop@gmail.com, with Reply-To set to the address you typed, and the subject starting with `[bastropctygop.com]`.

## Who is in the dropdown

Names and roles are in `src/data/contacts.json`. That file has no email addresses. Addresses are only in `worker/contact-directory.js`, which the website build does not publish.

Three leaders had no personal address on the site, so their messages go to the party inbox until you change `worker/contact-directory.js`: Justin Bezner (County Chair), Charitty Alexander (Vice Chairwoman), and Reed Lewis (Secretary). Monica Carson was listed with two different addresses; the comment on her line in that file says which one the form uses.

To change who receives a person’s messages, edit that person’s line in `worker/contact-directory.js`, then deploy. To add or remove someone from the dropdown, edit both `src/data/contacts.json` and `worker/contact-directory.js` so the slugs match, then run:

```sh
node scripts/generate-contact-directory.mjs
```

That command checks the two files against each other and writes `contact-directory.local.json` for your own notes. That JSON is gitignored. Do not commit it. The live Worker does not read it.
