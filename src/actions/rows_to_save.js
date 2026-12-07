// Rows to save — only the columns of the action_items table (the check's notes stay visible in "Check actions").
const COLUMNS = ['run_id', 'rank', 'priority', 'title', 'owner', 'area', 'evidence', 'next_step', 'is_guess'];
return $input.all().filter(i => i.json.run_id).map(i => ({ json: Object.fromEntries(COLUMNS.map(c => [c, i.json[c]])) }));
