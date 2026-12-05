/**
 * Server-only recipient addresses for the contact form.
 *
 * Import this file only from worker/. It is outside src/, so the Astro build
 * does not copy it into dist or the browser bundle. Addresses stay in git
 * because they were already published on the site; keeping them here is
 * simpler than asking the owner to paste a JSON secret. Change an address
 * in this file, then deploy the Worker.
 *
 * scripts/generate-contact-directory.mjs writes a gitignored JSON copy and
 * checks that every public slug has an address here.
 */

/** Party inbox. Also the fallback when a leader had no personal address on the site. */
export const PARTY_INBOX = "bastropctygop@gmail.com";

/**
 * @type {Record<string, string>}
 */
export const CONTACT_DIRECTORY = {
  party: PARTY_INBOX,
  "justin-bezner": "justin.bcrp@yahoo.com",
  // No personal address was published for the vice chairwoman or secretary.
  "charitty-alexander": PARTY_INBOX,
  "james-page": "jamespageBCRP@gmail.com",
  "reed-lewis": PARTY_INBOX,
  "cliff-sparks": "dewar9893@mypacks.net",
  "cathy-martinez": "cathymartinez141@gmail.com",
  "debbie-denny": "ddenny001@gmail.com",
  "michael-dickson": "mike@goofythat.com",
  // The chairs page listed monicamcarson@yahoo.com. The map and precinct
  // finder listed precinctchair1007@bastropctygop.com. Mail goes to the
  // personal address that was on the chairs page.
  "monica-carson": "monicamcarson@yahoo.com",
  "lesley-guthrie": "lesleygguthrie@gmail.com",
  "kim-casper": "kcaspro2@yahoo.com",
  "chris-kirby": "chris@thebridgefieldgroup.com",
  "beverly-watts": "bevwatts2011@gmail.com",
  "doug-kelsay": "dougk@keltecsystems.com",
  "shari-wyatt": "shari.wyatt.mail@gmail.com",
  "debra-wilson": "villernc1@yahoo.com",
  "mark-torrey": "markltorreybcrp@gmail.com",
  "sue-beck": "smbeck360@yahoo.com",
  "debra-carter": "carter512djwc@gmail.com",
  "amber-wilson": "desertrose2469@yahoo.com",
  "jen-bezner": "Jenbezner@gmail.com",
};

/**
 * @param {string} slug
 * @returns {string | null}
 */
export function lookupRecipient(slug) {
  const email = CONTACT_DIRECTORY[slug];
  return typeof email === "string" && email.includes("@") ? email : null;
}
