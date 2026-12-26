// Excel can save CSV with a locale-specific separator. Detect it from complete
// records, never from punctuation inside a quoted company name or comment.
const separators = [",", ";", "\t"];
function readRows(text, separator, limit = Infinity) {
  const rows = [];
  let row = [], field = "", quoted = false;
  function finishRow() {
    row.push(field);
    if (row.some(value => value.trim())) rows.push(row);
    row = []; field = "";
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i+1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === separator) { row.push(field); field = ""; }
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i+1] === "\n") i++;
      finishRow();
      if (rows.length >= limit) return rows;
    } else field += c;
  }
  if (quoted && limit === Infinity) throw new Error("A quoted cell is incomplete. Re-save the spreadsheet or paste the website column.");
  finishRow();
  return rows;
}
function score(rows) {
  if (!rows.length || rows[0].length < 2) return 0;
  const width = rows[0].length;
  return rows.filter(row => row.length === width).length / rows.length;
}
export function parseDelimited(source, {tsv = false} = {}) {
  const text = source.replace(/^\uFEFF/, "");
  const explicit = /^sep=([,;\t])(?:\r\n|\r|\n)/i.exec(text);
  if (explicit) return readRows(text.slice(explicit[0].length), explicit[1]);
  if (tsv) return readRows(text, "\t");
  // Bound dialect sniffing even for a file with only one huge record.
  const sample = text.slice(0, 32768);
  let delimiter = ",", best = 0;
  for (const sep of separators) {
    const strength = score(readRows(sample, sep, 12));
    if (strength > best) { delimiter = sep; best = strength; }
  }
  return readRows(text, delimiter);
}
