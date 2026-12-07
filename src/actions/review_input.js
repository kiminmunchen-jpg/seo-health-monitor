// Review input — what the reviewer sees: the facts, the actions, and the pages the agent fetched with its tool.
// Without the fetched pages the reviewer can't verify findings the agent made there (on 7 Dec it dropped a correct
// "add the existing young-driver page to the sitemap" action because that URL was only in a fetched page).
const PAGE_CHARS = 2500;
const facts = $('Facts').first().json.prompt;
const out = $input.first().json;
const pages = (out.intermediateSteps || []).map((s, i) => {
  const input = s.action?.toolInput ?? s.action?.tool_input ?? {};
  const url = typeof input === 'string' ? input : input.url || JSON.stringify(input);
  const text = typeof s.observation === 'string' ? s.observation : JSON.stringify(s.observation ?? '');
  return `PAGE ${i + 1}: ${url}\n${text.replace(/\s+/g, ' ').slice(0, PAGE_CHARS)}`;
});
const prompt = `FACTS:\n${facts}\n\nPAGES THE ANALYST FETCHED:\n${pages.join('\n\n') || 'none'}\n\nACTIONS:\n${out.output || 'none'}`;
return [{ json: { ...out, reviewPrompt: prompt } }];
