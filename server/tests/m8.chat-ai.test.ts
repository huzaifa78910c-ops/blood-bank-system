/**
 * EXT-01 with an API key: the request sent to Claude (model, cached system
 * prompt with current rules, visitor context, fallbacks) and the switch to
 * built-in answers when the AI service fails. The Anthropic SDK is mocked, so
 * no key or network is needed and nothing is billed.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type * as Helpers from './helpers.js';
import type { Knex } from 'knex';

const create = vi.fn();
vi.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error {
    status = 500;
  }
  class Anthropic {
    static APIError = APIError;
    beta = { messages: { create } };
  }
  return { default: Anthropic };
});

process.env.ANTHROPIC_API_KEY = 'test-key';
process.env.ANTHROPIC_MODEL = 'claude-opus-5-5';

let helpers: typeof Helpers;
let db: Knex;

beforeAll(async () => {
  helpers = await import('./helpers.js');
  db = (await import('../src/db/knex.js')).db;
});
afterAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_MODEL;
  await db.destroy();
});

describe('EXT-01 AI assistant with Claude', () => {
  it('reports AI on and sends a well-formed request', async () => {
    create.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Yes, if you are **18 to 60**.' }] });
    const { agent } = await helpers.loginAs('DONOR');
    expect((await agent.get('/api/chat/status')).body.data.ai).toBe(true);
    const res = await agent
      .post('/api/chat')
      .set('X-CSRF-Token', agent.csrf)
      .send({ messages: [{ role: 'user', content: 'Can I donate?' }], page: '/app' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ reply: 'Yes, if you are **18 to 60**.', source: 'ai' });

    const req = create.mock.calls[0]![0];
    expect(req.model).toBe('claude-opus-5-5');
    expect(req.fallbacks).toBe('default');
    expect(req.betas).toEqual(['server-side-fallback-2026-07-01']);
    expect(req.output_config).toEqual({ effort: 'low' });
    expect(req.thinking).toBeUndefined();
    expect(req.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(req.system[0].text).toContain('Age 18 to 60 years');
    expect(req.system[1].text).toContain('signed in as Blood Donor');
    expect(req.system[1].text).toContain('/app/donor/donations');
    expect(req.system[1].text).toContain('Available blood units right now: ');
    expect(req.messages).toEqual([{ role: 'user', content: 'Can I donate?' }]);
  });

  it('does not tell anonymous visitors about stock', async () => {
    create.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hello' }] });
    const anon = await helpers.anonymousAgent();
    await anon.post('/api/chat').set('X-CSRF-Token', anon.csrf).send({ messages: [{ role: 'user', content: 'hi' }] });
    const req = create.mock.calls.at(-1)![0];
    expect(req.system[1].text).toContain('not signed in');
    expect(req.system[1].text).not.toContain('Available blood units');
  });

  it('falls back to built-in answers when the AI service fails', async () => {
    create.mockRejectedValueOnce(new Error('network down'));
    const anon = await helpers.anonymousAgent();
    const res = await anon.post('/api/chat').set('X-CSRF-Token', anon.csrf).send({ messages: [{ role: 'user', content: 'How do I register?' }] });
    expect(res.status).toBe(200);
    expect(res.body.data.source).toBe('faq');
    expect(res.body.data.reply).toContain('/register');
    expect(res.body.data.notice).toMatch(/unavailable/);
  });

  it('answers politely when Claude declines', async () => {
    create.mockResolvedValueOnce({ stop_reason: 'refusal', content: [] });
    const anon = await helpers.anonymousAgent();
    const res = await anon.post('/api/chat').set('X-CSRF-Token', anon.csrf).send({ messages: [{ role: 'user', content: 'something off-topic' }] });
    expect(res.body.data.source).toBe('ai');
    expect(res.body.data.reply).toMatch(/can't help with that/);
  });
});
