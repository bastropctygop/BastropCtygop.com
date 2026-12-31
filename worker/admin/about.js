import { esc, page } from "./html.js";

/**
 * Volunteer guide. Each section is one entry so a new topic is a new item.
 * @type {{ id: string, title: string, html: string }[]}
 */
const SECTIONS = [
  {
    id: "overview",
    title: "Overview",
    html: `
      <p>The staff area is the office notebook for Bastrop County Republican Party volunteers. Use it to keep the people list, the calendar, office shifts, meetings, and volunteer hours in one place.</p>
      <p>It is separate from the public website. Visitors do not see these pages. Anyone who opens them is asked for the office password first.</p>
      <p>A <strong>Staff Login</strong> link at the bottom of the public site footer opens the sign-in page.</p>`,
  },
  {
    id: "signing-in",
    title: "Signing in",
    html: `
      <p>The sign-in page asks for a username and a password. The password is not written down here. One account can hold any combination of <strong>Admin</strong>, <strong>Event Coordinator</strong>, and <strong>Precinct Chair</strong>. Access is the combination of those roles. Admin can do every task. Event Coordinator can use the dashboard, the calendar, and Event Requests, including Approve and Decline. Precinct Chair can view the dashboard, the calendar, and People, and can sign up for events, but cannot edit people, approve requests, or open Users or Settings. Someone who has Admin as well can do everything.</p>
      <p>If you have a named account, type the username. Capitalization does not matter, and spaces around it are ignored. The password is case-sensitive. Spaces only at the very start or end of the password are removed. The change history uses the display name saved on that account. You do not type a separate name.</p>
      <p>Leave the username blank to use the shared office password. Then the optional <strong>Your name</strong> field is the label on the change history. If you leave that blank too, the history says Admin.</p>
      <p>After you sign in, you stay signed in for <strong>12 hours</strong>. Then you will need the password again.</p>
      <p>A wrong password is rejected. After <strong>10 wrong tries from the same network within 15 minutes</strong>, sign-in is locked for the rest of that 15-minute window, even if the next try is correct. Wait and try again. An inactive account cannot sign in.</p>
      <p>Use <strong>Log out</strong> in the header when you are done. That ends the session right away.</p>`,
  },
  {
    id: "menu",
    title: "The header and the pages",
    html: `
      <p>The blue header has a link for each main page: Dashboard, Calendar, Event Requests, Office, People, Hours, Coverage, Settings, Users, and About. Those links are on every signed-in page, and the page you are on is highlighted. <strong>Event Requests</strong> shows a count when any request is still pending, such as Event Requests (2). <strong>Log out</strong> stays in that header. On a phone the links wrap onto extra lines so they stay tappable.</p>
      <h3>Dashboard</h3>
      <p>The home page after you sign in. It shows your name and four lists for the period from today through the end of the month that is two months ahead (this month and the next two):</p>
      <ul>
        <li><strong>Upcoming</strong> events, meetings, and office shifts that have not been removed.</li>
        <li><strong>Open volunteer spots</strong> that still need people, with a link to Coverage.</li>
        <li><strong>Meetings</strong> in that same stretch of time.</li>
        <li><strong>Recent changes</strong>, the latest edits, with a link to each record’s history.</li>
        <li><strong>Event requests</strong> that are still pending, with a link to Event Requests.</li>
        <li><strong>New volunteer sign-ups</strong> from the public volunteer form, until someone marks them contacted.</li>
      </ul>
      <p>From here you can add an event or add a person.</p>
      <h3>Calendar</h3>
      <p>The calendar covers this month, next month, and the month after that. Times are Central. Every signed-in account can use <strong>Sign me up</strong> and <strong>Cancel my sign-up</strong> on an event. The event page lists who signed up. An Admin or Event Coordinator can remove someone from that list. A Precinct Chair can view the calendar and People, and can change only their own sign-up. They cannot edit people, approve requests, or open Users or Settings.</p>
      <p>An event or meeting that has not been removed also appears on the public events page, usually within a minute. Office shifts stay off that page. Approving a public event request adds that event to the calendar and to the public page. The older event write-ups that were already on the website, such as Dr. Truth and the 2025 meetings, are pages in the site files. They are not rows in this calendar, so this editor cannot change them.</p>
      <ul>
        <li><strong>Month</strong> shows a grid for each of those three months, including earlier days of the current month. Removed items stay on the day, crossed out. Under each item, the calendar lists who is signed up. <strong>Print</strong> opens a one-page monthly calendar you can print.</li>
        <li><strong>List</strong> is a table of items from today forward, with the type, the owner, and who is signed up.</li>
        <li><strong>By person</strong> asks you to choose someone, then lists their shifts and spots, and their meeting invitations, from today through the end of that window.</li>
      </ul>
      <h3>Office coverage</h3>
      <p>The Office page is only office shifts, for the same three months. Open shifts have a sign-up box, with the names already signed up beside it. <strong>Add a shift</strong> starts a new office shift. Precinct chairs are asked to cover one office shift each month.</p>
      <h3>Events, spots, and owners</h3>
      <p>An item on the calendar is an <strong>event</strong>, a <strong>meeting</strong>, or an <strong>office shift</strong>. Each one has a title, a start, an optional end, a location, a description, and an <strong>owner</strong>. The owner is a person from the directory. When email is turned on, the owner gets the daily note about spots that are still open.</p>
      <p>A <strong>volunteer spot</strong> is a job at that item, such as Caller or Office coverage, plus how many people are needed. You can also set how many hours that spot should count. If you leave hours blank, the hours come from the start and end times. Office shifts need an end time so the hours can be counted. A new office shift starts with one Office coverage spot.</p>
      <h3>Coverage gaps</h3>
      <p>The Coverage page lists spots that are not full, from today through the end of the three-month window. They are grouped by owner. This shared login sees every owner. An event with no owner is grouped under “No owner.” The same gap is also shown at the top of that event. Removed events and removed spots are left off this list.</p>
      <h3>People</h3>
      <p>The directory stores a name, email, phone, precinct, role, a trained flag, and notes. Directory roles are precinct chair, event coordinator, volunteer, officer, election worker, and other. If a person is linked to a login, People also shows a badge for each account role that login holds, such as Admin and Event coordinator together. The page lists active Event Coordinator accounts from Users. Email is what reminders use, so add it when you have it. Search the list, hide people who have been removed, show only <strong>New sign-ups</strong>, or filter by typical availability such as Tuesday afternoon. A person who used the public volunteer form is a volunteer, with their interests, availability, and comments in the notes, and a <strong>New</strong> badge until you choose <strong>Mark contacted</strong>. Open a person to edit them, to set <strong>Typical availability</strong>, and to see their shifts, spots, and meeting invitations in the next three months. Admins and Event Coordinators can edit anyone’s availability. A precinct chair can edit only their own linked record, from <strong>My availability</strong> on the Dashboard.</p>
      <h3>Meetings</h3>
      <p>A meeting is a calendar item with minutes and an invitation list. Check the people you want, then choose <strong>Invite selected</strong>. For each guest you can record Yes, No, Maybe, or No response. Each invitation has an <strong>RSVP link</strong> the guest can open without signing in. They can answer Yes, No, or Maybe, and they can change that answer with the same link. The link stops working if the invitation is removed.</p>
      <p><strong>Email RSVP links</strong> sends those links only when the email switch is on, and only to guests who have an email address. You can still copy a link and send it yourself when email is off. Save the minutes on the meeting page. They stay with that meeting.</p>
      <h3>Hours</h3>
      <p>Hours are kept per person, by the date the work was done. The page shows a <strong>monthly total</strong> for each person. Removed hour rows stay on the list, crossed out, and are not counted in the total.</p>
      <p>Hours are filled in when you <strong>Mark complete</strong> on a signup, and when you use <strong>Fill in from completed shifts</strong>. That button also picks up shifts and spots whose end (or start, if there is no end) is already past. If the spot has its own hours, those are used. Otherwise the hours are the length of the item. If there is no length to use, mark the signup complete and type the hours by hand. You can edit any row: the person, the date, the hours (from 0.25 to 24), and the note. Rows filled in from a shift are marked “From a shift,” and you can still change them.</p>
      <h3>History</h3>
      <p>There is no separate history page for the whole office. Each person, event, and hours row has a <strong>History</strong> link. It lists every saved version: who made it, when, and what changed, with the old value crossed out and the new value beside it. The dashboard also lists the latest changes.</p>
      <h3>Settings</h3>
      <p>Settings is where the email switches live, along with a dry run that previews mail without sending it. <strong>Send notification email</strong> covers reminders and RSVP mail. <strong>Email admins on new event requests / volunteer sign-ups</strong> is a separate switch and starts off. The <strong>Email log</strong> link on that page opens the list of messages that were actually sent.</p>
      <h3>Users</h3>
      <p>Admins open <strong>Users</strong> from the header. Add a display name, a username, one or more roles, an optional email, whether the account is active, and a password of at least 4 characters. The roles are Admin, Event Coordinator, and Precinct chair. Check every role that person should have. At least one is required. The last remaining Admin cannot take Admin off their own account. The password is not shown again. You can change the roles and email later, reset the password, or deactivate the account so it cannot sign in, and reactivate it later. Accounts are not deleted. The shared office login stays on this list and is not given a stored password here. Each account has a History link. That history records the name, username, email, roles, and whether a password was set or changed. It never includes the password itself.</p>`,
  },
  {
    id: "remove-restore",
    title: "How Remove and Restore work",
    html: `
      <p>Nothing in the staff area is thrown away. <strong>Remove</strong> crosses the item out and records who removed it and when. You will see “Removed by [name] on [date].” The item stays on the page and on the calendar, with a line through it.</p>
      <p>The note beside the button says: “Remove this item? It will stay visible, crossed out, and can be restored.”</p>
      <p><strong>Restore</strong> brings it back. The history keeps both steps, and it keeps the before-and-after of every edit, not only removals.</p>
      <p>Removing a signup also crosses out the hours that were filled in from that signup. Restoring the signup restores those hours too. Hours you typed by hand are left as they are.</p>
      <p>People you have removed can be hidden with “Hide removed people.” They are still in the directory until you choose to show them again.</p>`,
  },
  {
    id: "email",
    title: "Email notifications",
    html: `
      <p>Email is <strong>off until a chair turns it on</strong> in Settings. While it is off, the morning job plans messages and then sends nothing. RSVP links still work; they are just not emailed for you.</p>
      <p>The job runs <strong>once a day at about 8:00 AM Central</strong>. It does not run at other hours. Each message is sent only once for that day, person, and reason, so a second run the same morning does not repeat it.</p>
      <ul>
        <li><strong>Shift and spot reminders.</strong> Two days before, and again one day before, each person who is signed up and has an email address is reminded of what they are scheduled to do that day.</li>
        <li><strong>Meeting reminders.</strong> Two days before and one day before, guests who did not answer No are reminded. The note includes their RSVP link. Guests who said No are not reminded.</li>
        <li><strong>Coverage-gap alerts.</strong> Each morning, an event owner with an email address gets one note listing their spots that are still open, for events that start today through the end of the three-month window. Events with no owner, or an owner with no email, are not emailed. They still show on the Coverage page.</li>
        <li><strong>Office-duty nudge.</strong> On the first seven days of the month, each precinct chair who has an email address and is not yet signed up for an office shift that month gets one reminder, but only when at least one office shift later that month still has an open spot. The note lists those open shifts. If every remaining shift is full, nobody gets the nudge.</li>
        <li><strong>Open-shift match.</strong> Each morning, a person with an email address can get one note listing office shifts from tomorrow through seven days out that still have an open spot and fit their typical availability. They are skipped if they already have an office shift that calendar month, if they asked for no shift emails, or if they already received two of these notes in the last seven days. Each listed shift has a Take this shift link. The note also has a link to stop these emails.</li>
        <li><strong>Thank-you.</strong> On the last day of the month, each person with more than zero hours that month, and an email address, gets a thank-you that lists those hours. If that note was not sent, the first or second day of the next month can still send it for the month that just ended. It is not sent twice.</li>
      </ul>
      <p>To turn reminder email on: open <strong>Settings</strong>, check <strong>Send notification email</strong>, and choose <strong>Save settings</strong>. Uncheck it and save again to turn email off.</p>
      <p>The second switch, <strong>Email admins on new event requests / volunteer sign-ups</strong>, is also off until a chair turns it on. When it is on, bastropctygop@gmail.com gets a message for a new volunteer sign-up, and the morning job lists sign-ups still marked New. That volunteer mail is not sent when the switch is off.</p>
      <p>A new <strong>event request</strong> is different. As soon as the public form is submitted, every active admin or event coordinator who has an email on the Users page is notified, once per address, with the request details and a link to Event Requests. Precinct chairs are not emailed. That note does not wait on either Settings switch. When someone clicks <strong>Add to the calendar</strong>, the person who submitted the event is emailed that it was approved, with the title, date, time, location, and a link to the public calendar. That approval email also ignores the switches. If the mail cannot be sent, the approval is still saved and the page says so.</p>
      <p><strong>Run dry run</strong> on Settings shows what the morning job would send for the date you pick. You can use the last day of a month to preview thank-you notes. A dry run never sends mail, even when the switch is on.</p>
      <p>The <strong>Email log</strong>, linked from Settings, lists messages that were sent or that failed. If the log says none have been sent, nobody has been emailed yet.</p>
      <p>On a meeting, <strong>Email RSVP links</strong> is separate from the morning job. It also waits until the switch is on, and it only emails guests who have an address.</p>`,
  },
  {
    id: "how-tos",
    title: "Step by step",
    html: `
      <h3>Add a person</h3>
      <ol>
        <li>Open <strong>People</strong> and choose <strong>Add person</strong>.</li>
        <li>Enter the name. Add email, phone, and precinct if you have them.</li>
        <li>Choose a role. Check <strong>Trained</strong> after they have been trained.</li>
        <li>Choose <strong>Save</strong>. You can edit the same page later.</li>
      </ol>
      <h3>Create an event and ask for volunteers</h3>
      <ol>
        <li>Open <strong>Calendar</strong> and choose <strong>Add</strong>, or use <strong>Add event</strong> on the dashboard.</li>
        <li>Set the type to Event. Enter the title, start, and end. Times are Central.</li>
        <li>Choose an owner if someone should watch the open spots.</li>
        <li>Under volunteer spot, name the job, how many people are needed, and the hours if you do not want them calculated from the start and end.</li>
        <li>Choose <strong>Create</strong>. On the event page, <strong>Add a spot</strong> adds another job.</li>
      </ol>
      <h3>Sign someone up</h3>
      <ol>
        <li>Open the event and find the spot.</li>
        <li>Under <strong>Sign someone up</strong>, choose the person and choose <strong>Sign up</strong>.</li>
        <li>The count shows how many of the needed places are filled. Signing the same person up twice for the same spot is refused.</li>
      </ol>
      <h3>Set typical availability</h3>
      <ol>
        <li>Open the person in <strong>People</strong>, or choose <strong>My availability</strong> on the Dashboard if your login is linked to your People record.</li>
        <li>Use a preset such as <strong>Weekday afternoons</strong>, or add one weekday and time window.</li>
        <li><strong>Remove</strong> crosses a window out. It stays in History.</li>
        <li><strong>No shift emails</strong> stops the open-shift notes. The office can turn them back on from the same page.</li>
      </ol>
      <h3>Schedule an office shift</h3>
      <ol>
        <li>Open <strong>Office</strong> and choose <strong>Add a shift</strong> for one day, or use <strong>Add recurring shifts</strong> for a whole month.</li>
        <li>For one shift, enter the title, start, and end. The end is required. The location is usually the party office.</li>
        <li>Leave the volunteer spot as Office coverage unless this shift needs a different job, and set how many people are needed.</li>
        <li>Choose <strong>Create</strong>. The shift appears on the office calendar. Use the sign-up box on an open shift, or open the shift and sign someone up there.</li>
        <li>For a weekly pattern, open <strong>Add recurring shifts</strong>. The dates default to next month. Check Tuesday and Saturday, or any other days. Each day can have more than one shift: use <strong>+ Add another shift</strong> for a second time, such as Saturday 10:00 AM–2:00 PM and 2:00 PM–6:00 PM. Back-to-back times are allowed. Overlapping times on the same day are refused. Preview the list, then choose <strong>Create shifts</strong>. A new shift is skipped only when it overlaps an office shift that is already on that date.</li>
        <li><strong>Copy last month</strong> repeats last month’s office shifts on the same weekday pattern, including more than one shift on the same day. It copies times and people needed, not the sign-ups.</li>
        <li>An Admin can use <strong>Remove shifts in range</strong> to clear a stretch of shifts before entering new hours. Those shifts stay restorable.</li>
      </ol>
      <h3>Set up a meeting, invite people, and record minutes</h3>
      <ol>
        <li>Add a calendar item and set the type to <strong>Meeting</strong>. Save it.</li>
        <li>On the meeting, check the people to invite and choose <strong>Invite selected</strong>.</li>
        <li>Copy an RSVP link to send yourself, or choose <strong>Email RSVP links</strong> if email is turned on.</li>
        <li>As answers come in, they show as Yes, No, Maybe, or No response. You can set a response yourself.</li>
        <li>Type the minutes and choose <strong>Save minutes</strong>.</li>
      </ol>
      <h3>Log or correct hours</h3>
      <ol>
        <li>On a signup, choose <strong>Mark complete</strong> when the work is done. If the item has a length, the hours are recorded.</li>
        <li>Or open <strong>Hours</strong>, pick the month, and choose <strong>Fill in from completed shifts</strong> to record hours for finished shifts and spots that do not have an hours row yet.</li>
        <li>To type hours yourself, use <strong>Add hours by hand</strong>: person, date, hours, and a note.</li>
        <li>Choose <strong>Edit</strong> on a row to correct it, then <strong>Save</strong>.</li>
      </ol>
      <h3>Remove and restore an item</h3>
      <ol>
        <li>Open the person, event, spot, signup, invitation, or hours row.</li>
        <li>Choose <strong>Remove</strong>. It stays visible, crossed out, with your name and the time.</li>
        <li>Choose <strong>Restore</strong> to bring it back. Open <strong>History</strong> to see both steps and the earlier edits.</li>
      </ol>
      <h3>Review an event request</h3>
      <ol>
        <li>Open <strong>Event Requests</strong>. Pending, approved, and declined requests are listed with the details the visitor typed.</li>
        <li><strong>Edit</strong> sits beside <strong>Add to the calendar</strong> and <strong>Remove</strong> on every request, including ones already approved. On a pending request, <strong>Save</strong> keeps it pending and <strong>Save &amp; approve</strong> publishes the edited details. The approval email uses those saved details. On a published request, <strong>Save</strong> updates the request and the live calendar event together, records the change in History, and the public events page follows within about a minute. It does not send email.</li>
        <li>Choose <strong>Add to the calendar</strong> to publish the request as it stands. The request stays, linked to that calendar event. The submitter is emailed that it was approved. If that email cannot be sent, the event is still added and the page says the email failed.</li>
        <li>After it is published, open it from the calendar and edit the title, date, time, location, or description. An Admin or Event Coordinator can do that. A Precinct Chair cannot. The public events page and homepage use the new date within about a minute. Each save is kept in History.</li>
        <li>Or type an optional reason and choose <strong>Decline</strong>. The request stays on the page as declined.</li>
        <li>Choose <strong>Remove</strong> to cross a request out. It can be restored. It is not deleted. If that request was published, the confirmation says the calendar event will come off the public site too. Removing the event from the calendar does the same thing. Both saves are kept in History, and the public pages follow within about a minute.</li>
      </ol>
      <h3>Mark a new volunteer as contacted</h3>
      <ol>
        <li>Open <strong>People</strong> and check <strong>New sign-ups only</strong>, or use the list on the dashboard.</li>
        <li>Open the person. The page shows their interests, availability, and comments, with a <strong>New</strong> badge.</li>
        <li>Choose <strong>Mark contacted</strong> after you have reached them. The badge comes off. The record stays.</li>
      </ol>
      <h3>Turn email on</h3>
      <ol>
        <li>Open <strong>Settings</strong>.</li>
        <li>Check <strong>Send notification email</strong> and choose <strong>Save settings</strong>.</li>
        <li>Optional: choose a date and <strong>Run dry run</strong> to read what would go out. Nothing is sent.</li>
        <li>After a real morning run, open <strong>Email log</strong> on the Settings page to see what was sent.</li>
      </ol>`,
  },
  {
    id: "coming",
    title: "What's coming",
    html: `
      <p>Named accounts are on the Users page. Check Admin, Event Coordinator, Precinct Chair, or any combination. The shared office password still works when the username is left blank, and that login stays an Admin.</p>`,
  },
  {
    id: "tips",
    title: "Tips and FAQ",
    html: `
      <h3>The password is rejected, and I think it is right</h3>
      <p>Check for a space in the middle of the password. Spaces only at the start or end are ignored. If the office has had many wrong tries from the same network, wait 15 minutes.</p>
      <h3>I removed the wrong thing</h3>
      <p>Open it and choose Restore. If you removed a signup, the hours that came from that signup come back with it.</p>
      <h3>Why did nobody get an email?</h3>
      <p>The usual reasons: the switch on Settings is still off, the person has no email address, the guest already said No to a meeting, the owner is missing, or it is not yet the 8:00 AM Central run. A dry run shows the plan and does not send. The Email log shows what really went out.</p>
      <h3>Can a guest answer without a password?</h3>
      <p>Yes. The RSVP link is enough. They do not see the rest of the staff area.</p>
      <h3>Which time zone are the dates in?</h3>
      <p>Central time. Enter start and end the way you would say them in Bastrop.</p>
      <h3>Where do I see who changed a record?</h3>
      <p>Open the record and choose History. A named account is labeled with the display name on that account. The shared password uses the name typed at sign-in, or Admin if that was left blank.</p>
      <h3>Does Remove erase the record?</h3>
      <p>No. It stays crossed out, with who and when, until someone restores it.</p>`,
  },
];

/**
 * @param {{ session: { name: string }, path: string, url: URL }} ctx
 */
export function aboutPage(ctx) {
  const body = `<article class="guide">
    <h1>About the staff area</h1>
    <p class="meta">A guide for county party volunteers. Signed in as ${esc(ctx.session.name)}.</p>
    ${SECTIONS.map(
      (section) => `<section class="card" id="${section.id}"><h2>${section.title}</h2>${section.html}</section>`,
    ).join("")}
  </article>`;
  return page({
    title: "About",
    session: ctx.session,
    path: ctx.path,
    notice: ctx.url.searchParams.get("notice"),
    body,
  });
}
