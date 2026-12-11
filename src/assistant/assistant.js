// The TrustGap assistant (POST /api/assistant): answers questions and checks pasted chats and deals
// for scam signs, with Claude (Claude Haiku 5.5 by default; ASSISTANT_MODEL to change it).
//
// Built so there is nothing to hijack: the model gets only public TrustGap information (knowledge.js),
// the conversation, and on a payment link that deal's numbers. It has no tools, no database access and
// no logins: admin and team sessions are never read here. Its reply is plain text; the only links it
// can produce are a fixed list of buttons (ACTIONS), never a URL or number of its own.
//
// Limits: a message is at most 3,000 characters, a conversation the last 10 messages, each connection
// 20 messages an hour (lib/limits.js) and the whole site ASSISTANT_DAILY_LIMIT messages a day.
import Anthropic from '@anthropic-ai/sdk';
import { run, all } from '../lib/db.js';
import { hit } from '../lib/limits.js';
import { UserError, iso, str } from '../core/common.js';
import { ASSISTANT_RULES, BUYER_REQUEST_FACTS, RECEIPT_FACTS, BUYER_RECEIPT_FACTS, PROFILE_FACTS, dealFacts } from './knowledge.js';

export const ACTIONS = ['ask_for_link', 'create_link', 'early_access', 'check', 'game', 'how', 'fees', 'support'];
const VERDICTS = ['high', 'careful', 'clear'];
const PAGES = ['public', 'deal', 'seller', 'buyer'];
const MAX_CHARS = 3000;
const MAX_TURNS = 10;

// Account numbers, phone numbers, card numbers, NINs/BVNs, emails and links are masked before anything
// is sent to the model or saved (the page masks them first too).
export function mask(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+|www\.\S+/gi, '[link]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/(?:\+?\d[\s-]?){7,}/g, (m) => (/\d{7,}/.test(m.replace(/[\s-]/g, '')) ? '[number] ' : m))
    .trim();
}

// The model's reply, made safe for the page: the verdict and actions pulled out of their lines, any
// URL or long number the model wrote replaced, and nothing but plain text left.
export function parseReply(text) {
  let verdict = null;
  const actions = [];
  const lines = [];
  for (const line of String(text || '').split('\n')) {
    const v = line.match(/^\s*VERDICT:\s*(\w+)/i);
    const a = line.match(/^\s*ACTION:\s*(\w+)/i);
    if (v) { if (VERDICTS.includes(v[1].toLowerCase())) verdict = v[1].toLowerCase(); continue; }
    if (a) { const id = a[1].toLowerCase(); if (ACTIONS.includes(id) && !actions.includes(id)) actions.push(id); continue; }
    lines.push(line);
  }
  const reply = mask(lines.join('\n').replace(/[#*_`]{2,}/g, '').replace(/\n{3,}/g, '\n\n')).slice(0, 2400);
  return { reply, verdict, actions: actions.slice(0, 2) };
}

// The conversation from the page: user and assistant turns only, masked and trimmed.
function conversation(input) {
  const list = Array.isArray(input) ? input.slice(-MAX_TURNS) : [];
  const turns = [];
  for (const m of list) {
    const role = m?.role === 'assistant' ? 'assistant' : m?.role === 'user' ? 'user' : null;
    const content = mask(str(m?.content)).slice(0, MAX_CHARS);
    if (!role || !content) continue;
    if (turns.length && turns.at(-1).role === role) turns.at(-1).content += `\n\n${content}`;
    else turns.push({ role, content });
  }
  while (turns.length && turns[0].role !== 'user') turns.shift();
  if (!turns.length || turns.at(-1).role !== 'user') throw new UserError('Type a question first.');
  return turns;
}

export async function askAssistant(ctx, body, { dealView } = {}) {
  const { config, env } = ctx;
  if (!config.assistant.enabled) throw new UserError('The assistant isn’t switched on yet. Contact support@trustgap.co or WhatsApp 0703 705 8330.', 503);
  if (str(body.message).length > MAX_CHARS || (Array.isArray(body.messages) && body.messages.some((m) => str(m?.content).length > MAX_CHARS))) {
    throw new UserError(`That’s a long message. Paste at most ${MAX_CHARS.toLocaleString('en-NG')} characters (the most important part of the chat).`);
  }
  const messages = conversation(body.messages || [{ role: 'user', content: body.message }]);
  const page = PAGES.includes(body.page) ? body.page : 'public';
  const day = iso(ctx.now()).slice(0, 10);
  if (!(await hit(ctx, `assistant-day:${day}`, config.assistant.dailyLimit, 86_400))) {
    throw new UserError('The assistant is very busy today. Please contact support@trustgap.co or WhatsApp 0703 705 8330, or try again tomorrow.', 429);
  }

  const system = [{ type: 'text', text: ASSISTANT_RULES }];
  const where = { public: 'The person is on the TrustGap website.', seller: 'The person is a TrustGap seller, on their seller pages. Help them use TrustGap. You cannot see their orders, money or account.', buyer: 'The person is a buyer on their order tracking page. You cannot see their order.', deal: 'The person is a buyer looking at a TrustGap payment link, deciding whether to pay.' }[page];
  system.push({ type: 'text', text: `${config.buyerRequests ? `${BUYER_REQUEST_FACTS}\n\n` : ''}${config.statusReceipts ? `${RECEIPT_FACTS}\n\n` : ''}${config.buyerReceipts ? `${BUYER_RECEIPT_FACTS}\n\n` : ''}${config.trustProfiles ? `${PROFILE_FACTS}\n\n` : ''}${where}${dealView ? `\n\n${dealFacts(dealView)}` : ''}` });

  const client = new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    maxRetries: 1,
    timeout: 30_000,
    fetch: (...args) => globalThis.fetch(...args),
  });
  let response;
  try {
    response = await client.messages.create({
      model: config.assistant.model,
      max_tokens: 1500,
      // Quick, inexpensive answers: little thinking needed for FAQ and scam checks.
      output_config: { effort: 'low' },
      cache_control: { type: 'ephemeral' },
      system,
      messages,
    });
  } catch (err) {
    console.error('assistant', err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err.message);
    if (err instanceof Anthropic.RateLimitError) throw new UserError('The assistant is busy right now. Please try again in a minute.', 503);
    throw new UserError('The assistant couldn’t answer just now. Please try again, or contact support@trustgap.co.', 503);
  }
  let result;
  if (response.stop_reason === 'refusal') {
    result = { reply: 'I can’t help with that one. For anything about a TrustGap deal, contact support.', verdict: null, actions: ['support'] };
  } else {
    result = parseReply(response.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'));
    if (!result.reply) result.reply = 'Sorry, I didn’t get that. Could you say it another way?';
  }

  // What people ask (masked, no names or contact details, no conversation), for Admin: kept 90 days.
  try {
    await run(env, 'INSERT INTO assistant_questions (page, question, verdict, created_at) VALUES (?, ?, ?, ?)',
      page, messages.at(-1).content.slice(0, 400), result.verdict, iso(ctx.now()));
  } catch (err) {
    console.error('assistant log', err.message);
  }
  return result;
}

export const recentQuestions = (ctx) => all(ctx.env, 'SELECT page, question, verdict, created_at FROM assistant_questions ORDER BY id DESC LIMIT 200');
export const clearOldQuestions = (ctx) => run(ctx.env, 'DELETE FROM assistant_questions WHERE created_at < ?', iso(new Date(ctx.now().getTime() - 90 * 86_400_000)));
