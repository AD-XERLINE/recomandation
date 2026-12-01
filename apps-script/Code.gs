// Paste this into the Google Sheet: Extensions > Apps Script. Deploy as a Web app.
var HEADER = ["timestamp", "nickname", "guessed_menu", "guess_correct", "ordered_menu"];

function sheet_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  if (sh.getLastRow() === 0) sh.appendRow(HEADER);
  return sh;
}

function norm_(x) {
  return String(x == null ? "" : x).trim().toLowerCase();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// GET ?name=<nickname>  ->  {"orders": ["<ordered_menu>", ...]}
function doGet(e) {
  try {
    var name = norm_(e && e.parameter && e.parameter.name);
    if (!name) return json_({ ok: false, error: "missing name" });
    var rows = sheet_().getDataRange().getValues().slice(1);
    var orders = rows
      .filter(function (r) { return norm_(r[1]) === name; })
      .map(function (r) { return String(r[4]); });
    return json_({ ok: true, orders: orders });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

// POST text/plain JSON {nickname, guessed_menu, guess_correct, ordered_menu}  ->  {"ok": true}
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    var nickname = norm_(d.nickname);
    var ordered = String(d.ordered_menu || "").trim();
    if (!nickname || !ordered) return json_({ ok: false, error: "missing nickname or ordered_menu" });
    var correct = d.guess_correct === true || d.guess_correct === false ? d.guess_correct : "";
    lock.waitLock(10000);
    sheet_().appendRow([new Date(), nickname, String(d.guessed_menu || ""), correct, ordered]);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
