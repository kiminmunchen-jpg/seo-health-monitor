// Read redirect map — one line per redirect: old URL, then the URL it should end up at.
// Accepts commas, tabs, semicolons, spaces or arrows between the two, and skips headers,
// empty lines and lines starting with #.
const MAX_ROWS = 300;
const input = $input.first().json;
const text = String(input['Redirect map'] ?? input.map ?? '');

const rows = [];
const problems = [];
const seen = new Set();

text.split(/\r?\n/).forEach((raw, index) => {
  const line = raw.trim();
  if (!line || line.startsWith('#')) return;
  const urls = line.match(/https?:\/\/[^\s,;"'<>]+/gi) || [];
  if (urls.length === 0 && /old|from|source/i.test(line)) return; // header row
  if (urls.length < 2) {
    problems.push(`Line ${index + 1}: needs two URLs (old and expected), found ${urls.length}`);
    return;
  }
  const [oldUrl, expected] = urls;
  if (seen.has(oldUrl)) {
    problems.push(`Line ${index + 1}: ${oldUrl} is listed twice; the first one is used`);
    return;
  }
  seen.add(oldUrl);
  rows.push({ line: index + 1, old: oldUrl, expected });
});

if (rows.length > MAX_ROWS) {
  problems.push(`${rows.length} redirects given; only the first ${MAX_ROWS} are checked`);
  rows.length = MAX_ROWS;
}
if (rows.length === 0) throw new Error('No redirects to check. ' + (problems.join(' ') || 'Paste lines like: https://old.example/a, https://new.example/a'));

return [{ json: { rows, inputProblems: problems } }];
