/**
 * AI assistant for the chat widget (project extension EXT-01).
 *
 * With ANTHROPIC_API_KEY in server/.env, questions go to Claude through the
 * official Anthropic SDK. The key stays on the server; the browser only talks
 * to /api/chat. Without a key, or if the AI service fails, the built-in FAQ
 * answers instead, so the widget always works.
 *
 * What is sent to Claude: the visitor's recent messages, their role and first
 * name, the page they are on and (signed-in users only) the number of
 * available units per blood group. No other personal data.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { Request } from 'express';
import { BLOOD_GROUPS, ROLE_LABELS, type ChatRequestInput } from '@bbms/shared';
import { env, isTest } from '../../config/env.js';
import { db } from '../../db/knex.js';
import { faqAnswer } from './chat.faq.js';
import { screensFor, systemPrompt } from './chat.knowledge.js';

export type ChatSource = 'ai' | 'faq';

let client: Anthropic | null = null;
function anthropic(): Anthropic | null {
  if (!env.ANTHROPIC_API_KEY) return null;
  client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: 45_000 });
  return client;
}

export function aiEnabled(): boolean {
  return Boolean(env.ANTHROPIC_API_KEY);
}

async function stockLine(): Promise<string> {
  const counted: { code: string; n: number | string }[] = await db('blood_units').where('status', 'Available').groupBy('blood_group').select('blood_group as code', db.raw('COUNT(*) as n'));
  const rows = BLOOD_GROUPS.map((code) => ({ code, n: counted.find((r) => r.code === code)?.n ?? 0 }));
  return rows.map((r) => `${r.code}: ${Number(r.n)}`).join(', ');
}

async function visitorContext(req: Request, page?: string): Promise<string> {
  const u = req.user;
  const lines = [
    u ? `The visitor is signed in as ${ROLE_LABELS[u.role]} (first name ${u.fullName.split(' ')[0]}).` : 'The visitor is not signed in.',
    `Screens this visitor can open: ${screensFor(u?.role ?? null)
      .map((s) => s.path)
      .join(', ')}.`,
  ];
  if (page) lines.push(`They are on the page ${page}.`);
  if (u) lines.push(`Available blood units right now: ${await stockLine()}.`);
  return lines.join('\n');
}

async function askClaude(input: ChatRequestInput, req: Request): Promise<string> {
  const c = anthropic()!;
  const response = await c.beta.messages.create({
    model: env.ANTHROPIC_MODEL,
    max_tokens: 4000,
    // Short help answers: low effort keeps replies fast and cheap.
    output_config: { effort: 'low' },
    // If Claude declines a request, the API retries it on a fallback model.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [
      // The long, unchanging part is cached by the API, so later questions cost less.
      { type: 'text', text: await systemPrompt(), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: await visitorContext(req, input.page) },
    ],
    messages: input.messages.slice(-12).map((m) => ({ role: m.role, content: m.content })),
  });
  if (response.stop_reason === 'refusal') {
    return "Sorry, I can't help with that. I can answer questions about blood donation and using this app.";
  }
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
  if (!text) throw new Error('Empty answer from the AI service');
  return text;
}

export async function answer(input: ChatRequestInput, req: Request): Promise<{ reply: string; source: ChatSource; notice?: string }> {
  const question = input.messages[input.messages.length - 1]!.content;
  if (anthropic()) {
    try {
      return { reply: await askClaude(input, req), source: 'ai' };
    } catch (err) {
      if (!isTest) {
        const detail = err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : (err as Error).message;
        console.error(`[chat] AI service failed, using built-in answers: ${detail}`);
      }
      return { reply: await faqAnswer(question, req.user?.role ?? null), source: 'faq', notice: 'The AI service is unavailable right now, so this is a built-in answer.' };
    }
  }
  return { reply: await faqAnswer(question, req.user?.role ?? null), source: 'faq' };
}
