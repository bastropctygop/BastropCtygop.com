/**
 * Bastrop County Republican Party contact relay.
 *
 * Deploy this from the bastropctygop@gmail.com Google account:
 * Extensions → Apps Script, paste this file, set the script property
 * APPS_SCRIPT_TOKEN, then Deploy → New deployment → Web app.
 * Execute as: Me (bastropctygop@gmail.com)
 * Who has access: Anyone
 *
 * The Worker sends a JSON POST. This script checks the token and sends
 * the message with GmailApp so the From address is that Gmail account.
 * Reply-To is the visitor. A copy goes to the party inbox unless
 * BCC_PARTY_INBOX is the text false, or the Worker sent bccParty false.
 */
var PARTY_INBOX = 'bastropctygop@gmail.com';
var SUBJECT_PREFIX = '[bastropctygop.com]';

function doGet() {
  return ContentService.createTextOutput(
    'Bastrop County Republican Party contact relay is on.'
  );
}

function doPost(e) {
  try {
    var props = PropertiesService.getScriptProperties();
    var expected = props.getProperty('APPS_SCRIPT_TOKEN') || '';
    var data = {};
    try {
      data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    } catch (parseError) {
      return json_({ ok: false, error: 'bad_json' });
    }

    if (!expected || !secureEquals_(String(data.token || ''), expected)) {
      return json_({ ok: false, error: 'unauthorized' });
    }

    var to = String(data.to || '').trim();
    var replyTo = String(data.replyTo || '').trim();
    var message = String(data.message || '');
    if (!isEmail_(to) || !isEmail_(replyTo) || !message) {
      return json_({ ok: false, error: 'invalid' });
    }

    var subject = String(data.subject || '').replace(/[\r\n]/g, ' ').slice(0, 180);
    if (subject.indexOf(SUBJECT_PREFIX) !== 0) {
      subject = SUBJECT_PREFIX + ' ' + subject;
    }

    var options = {
      replyTo: replyTo,
      name: 'Bastrop County GOP website',
    };

    if (shouldBcc_(props, data, to)) {
      options.bcc = PARTY_INBOX;
    }

    GmailApp.sendEmail(to, subject, message, options);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: 'send_failed' });
  }
}

/**
 * Default is to BCC the party inbox.
 * Set script property BCC_PARTY_INBOX to false to turn that off.
 * The Worker can also send bccParty: false (it does that when BCC_PARTY is false,
 * and when the recipient is already the party inbox).
 */
function shouldBcc_(props, data, to) {
  if (to.toLowerCase() === PARTY_INBOX) return false;
  if (data.bccParty === false) return false;
  var flag = props.getProperty('BCC_PARTY_INBOX');
  if (flag === null || flag === '') return true;
  return String(flag).toLowerCase() === 'true';
}

function isEmail_(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.indexOf('\n') === -1 && value.indexOf('\r') === -1;
}

function secureEquals_(left, right) {
  var digest = Utilities.computeDigest;
  var algo = Utilities.DigestAlgorithm.SHA_256;
  var a = digest(algo, left, Utilities.Charset.UTF_8);
  var b = digest(algo, right, Utilities.Charset.UTF_8);
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function json_(body) {
  return ContentService.createTextOutput(JSON.stringify(body)).setMimeType(
    ContentService.MimeType.JSON
  );
}
