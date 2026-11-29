// Repo Viewer: Anthropic Messages API (user's own key, called directly from the browser).
import { SECRETS } from './core.js';
const apiMsg = t => {
  try {
    return JSON.parse(t).error.message;
  } catch (e) {
    return (t || '').slice(0, 200);
  }
};
export async function claudeStream(prompt, o = {}) {
  const key = SECRETS.get('anthropic');
  if (!key) throw { code: 'no_key', message: 'No API key' };
  const bodyObj = { model: o.model, max_tokens: 16000, stream: true, messages: [{ role: 'user', content: prompt }] };
  if (o.effort) bodyObj.output_config = { effort: o.effort };
  const call = () =>
    fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: o.signal,
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
        'content-type': 'application/json',
      },
      body: JSON.stringify(bodyObj),
    });
  let r;
  try {
    r = await call();
  } catch (e) {
    if (o.signal?.aborted) throw { code: 'cancelled' };
    throw { code: 'upstream_error', message: e.message };
  }
  if (r.status === 400 && bodyObj.output_config) {
    const t = await r.text();
    if (/effort|output_config/i.test(t)) {
      delete bodyObj.output_config;
      r = await call();
    } else throw { code: 'invalid_request', message: apiMsg(t) };
  }
  if (!r.ok) {
    const t = await r.text();
    throw {
      code: { 401: 'bad_key', 403: 'bad_key', 429: 'rate_limited', 529: 'overloaded' }[r.status] || 'upstream_error',
      message: apiMsg(t) || 'HTTP ' + r.status,
    };
  }
  const rd = r.body.getReader(),
    dec = new TextDecoder();
  let buf = '',
    text = '',
    stop = '';
  try {
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const ev = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const dl = ev.split('\n').find(l => l.startsWith('data:'));
        if (!dl) continue;
        let j;
        try {
          j = JSON.parse(dl.slice(5));
        } catch (e) {
          continue;
        }
        if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta') {
          text += j.delta.text;
          o.onText && o.onText({ text });
        } else if (j.type === 'message_delta' && j.delta && j.delta.stop_reason) stop = j.delta.stop_reason;
        else if (j.type === 'error')
          throw {
            code: j.error && j.error.type === 'overloaded_error' ? 'overloaded' : 'upstream_error',
            message: j.error && j.error.message,
          };
      }
    }
  } catch (e) {
    if (o.signal?.aborted) throw { code: 'cancelled' };
    throw e && e.code ? e : { code: 'upstream_error', message: e && e.message };
  }
  /* an answer cut off at max_tokens is not the whole answer */
  if (stop === 'max_tokens') throw { code: 'max_tokens', message: 'The answer was cut off at the length limit' };
  if (!text.trim()) throw { code: 'empty_completion', message: 'Empty answer' };
  return { text };
}
