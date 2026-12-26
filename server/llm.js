// One small client for any OpenAI-compatible API. Tries Groq, then Gemini; returns null on failure
// so every caller must have a non-AI fallback.
export function createLlm(cfg, fetchImpl = fetch) {
  const providers = [];
  if (cfg.groqKey) providers.push({ url: 'https://api.groq.com/openai/v1/chat/completions', key: cfg.groqKey, model: cfg.groqModel });
  if (cfg.geminiKey) providers.push({ url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: cfg.geminiKey, model: cfg.geminiModel });
  for (const p of providers) p.pausedUntil = 0;

  async function complete(system, user, { timeoutMs = 7000, maxTokens = 600 } = {}) {
    for (const p of providers) {
      if (Date.now() < p.pausedUntil) continue;
      try {
        const res = await fetchImpl(p.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${p.key}` },
          body: JSON.stringify({
            model: p.model, temperature: 0.4, max_tokens: maxTokens,
            ...(p.model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
          if (res.status === 429) p.pausedUntil = Date.now() + 30000;
          console.warn('llm', p.model, res.status);
          continue;
        }
        const text = (await res.json()).choices?.[0]?.message?.content?.trim();
        if (text) {
          if (!p.confirmed) console.log('llm', p.model, 'ok'); // one line per start, so logs show AI is working
          p.confirmed = true;
          return text;
        }
      } catch (e) {
        console.warn('llm', p.model, e.name);
      }
    }
    return null;
  }
  return { enabled: providers.length > 0, complete };
}
