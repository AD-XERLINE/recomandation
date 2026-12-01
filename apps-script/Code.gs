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

// A leading ' makes Sheets keep the value as text: no formulas, no "007" -> 7, no "1/2" -> date.
function text_(s) {
  return s ? "'" + s : "";
}

function row_(d, now) {
  var correct = d.guess_correct === true || d.guess_correct === false ? d.guess_correct : "";
  return [
    now,
    text_(norm_(d.nickname)),
    text_(String(d.guessed_menu || "")),
    correct,
    text_(String(d.ordered_menu || "").trim()),
  ];
}

// POST text/plain JSON {nickname, guessed_menu, guess_correct, ordered_menu}  ->  {"ok": true}
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    var row = row_(d, new Date());
    if (!row[1] || !row[4]) return json_({ ok: false, error: "missing nickname or ordered_menu" });
    lock.waitLock(10000);
    sheet_().appendRow(row);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
