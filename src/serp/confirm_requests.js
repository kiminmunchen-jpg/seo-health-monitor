// Confirm requests — one more fetch for every keyword that changed, with exactly the same request as before.
const changed = new Set($input.first().json.changes.map(c => c.keyword));
return $('Pick keywords').all().filter(item => changed.has(item.json.keyword)).map(item => ({ json: item.json }));
