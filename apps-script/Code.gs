// Paste this into the Google Sheet: Extensions > Apps Script.
// Deploy as a Web app; after edits use Manage deployments > edit > New version.
var ORDERS = "orders";
var ORDER_HEADER = [
  "timestamp", "nickname",
  "predicted_menu", "predicted_said", "predicted_in_cart",
  "recommended_menu", "recommended_said", "recommended_in_cart",
  "cart_items", "source",
];
var PROFILES = "profiles";
var PROFILE_HEADER = ["timestamp", "nickname", "liked", "disliked", "source"];
var SEP = ", ";
var VERSION = 4;

function tab_(name, header) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(header);
  } else if (sh.getLastColumn() < header.length) {
    // tab made by an older version: add the missing header cells
    sh.getRange(1, 1, 1, header.length).setValues([header]);
  }
  return sh;
}

function source_(s) {
  return s === "sim" ? "sim" : "real";
}

function norm_(x) {
  return String(x == null ? "" : x).trim().toLowerCase();
}

// A leading ' makes Sheets keep the value as text: no formulas, no "007" -> 7, no "1/2" -> date.
function text_(s) {
  return s ? "'" + s : "";
}

function bool_(b) {
  return b === true || b === false ? b : "";
}

function list_(a) {
  return (Array.isArray(a) ? a : []).map(function (x) { return String(x).trim(); }).filter(String);
}

function split_(s) {
  s = String(s == null ? "" : s);
  return s ? s.split(SEP) : [];
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function isDate_(x) {
  return Object.prototype.toString.call(x) === "[object Date]" && !isNaN(x.getTime());
}

// Only simulated rows (sim_ nickname, source sim) may carry their own time; real rows get server time.
function when_(d, now) {
  if (source_(d.source) !== "sim" || norm_(d.nickname).indexOf("sim_") !== 0 || !d.timestamp) return now;
  var t = new Date(d.timestamp);
  return isDate_(t) ? t : now;
}

function orderRow_(d, now) {
  var nickname = norm_(d.nickname);
  var cart = list_(d.cart_items);
  if (!nickname || cart.length === 0) return null;
  return [
    when_(d, now),
    text_(nickname),
    text_(String(d.predicted_menu || "")),
    bool_(d.predicted_said),
    bool_(d.predicted_in_cart),
    text_(String(d.recommended_menu || "")),
    bool_(d.recommended_said),
    bool_(d.recommended_in_cart),
    text_(cart.join(SEP)),
    source_(d.source),
  ];
}

function profileRow_(d, now) {
  var nickname = norm_(d.nickname);
  var liked = list_(d.liked);
  if (!nickname || liked.length < 1 || liked.length > 3) return null;
  return [when_(d, now), text_(nickname), text_(liked.join(SEP)), text_(list_(d.disliked).join(SEP)), source_(d.source)];
}

// Everyone's rows, for training the recommender in the browser. Blank source = real.
function all_(orderRows, profileRows) {
  return {
    orders: orderRows.map(function (r) {
      return {
        timestamp: isDate_(r[0]) ? r[0].toISOString() : "",
        nickname: norm_(r[1]),
        recommended_menu: String(r[5] == null ? "" : r[5]),
        recommended_said: bool_(r[6]),
        cart_items: split_(r[8]),
        source: source_(r[9]),
      };
    }),
    profiles: profileRows.map(function (r) {
      return { nickname: norm_(r[1]), liked: split_(r[2]), disliked: split_(r[3]), source: source_(r[4]) };
    }),
  };
}

// Rows come from getValues() without headers; the ' prefix is not returned.
function history_(orderRows, profileRows, name) {
  var carts = orderRows
    .filter(function (r) { return norm_(r[1]) === name; })
    .map(function (r) { return split_(r[8]); });
  var profile = null;
  profileRows.forEach(function (r) {
    if (norm_(r[1]) === name) profile = { liked: split_(r[2]), disliked: split_(r[3]) };
  });
  return { carts: carts, profile: profile };
}

// GET ?name=<nickname>  ->  {"ok", "version", "carts", "profile", "all": {"orders", "profiles"}}
// GET ?all=1             ->  {"ok", "version", "all"}   (back office)
function doGet(e) {
  try {
    var p = (e && e.parameter) || {};
    var name = norm_(p.name);
    if (!name && p.all !== "1") return json_({ ok: false, error: "missing name" });
    var orders = tab_(ORDERS, ORDER_HEADER).getDataRange().getValues().slice(1);
    var profiles = tab_(PROFILES, PROFILE_HEADER).getDataRange().getValues().slice(1);
    if (!name) return json_({ ok: true, version: VERSION, all: all_(orders, profiles) });
    var h = history_(orders, profiles, name);
    return json_({ ok: true, version: VERSION, carts: h.carts, profile: h.profile, all: all_(orders, profiles) });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

// POST text/plain JSON {type: "order" | "profile", ...}  ->  {"ok": true}
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    var now = new Date();
    var row, sh;
    if (d.type === "order") {
      row = orderRow_(d, now);
      sh = ORDERS;
    } else if (d.type === "profile") {
      row = profileRow_(d, now);
      sh = PROFILES;
    } else {
      return json_({ ok: false, error: "unknown type" });
    }
    if (!row) return json_({ ok: false, error: "invalid " + d.type });
    lock.waitLock(10000);
    tab_(sh, sh === ORDERS ? ORDER_HEADER : PROFILE_HEADER).appendRow(row);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
