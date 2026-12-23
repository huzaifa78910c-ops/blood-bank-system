/**
 * /api/chat (EXT-01 AI assistant), open to everyone (visitors too).
 *   GET  /status   { ai: true|false } whether Claude answers or the built-in FAQ
 *   POST /         { messages: [{ role, content }...], page? } -> { reply, source }
 * Limited to 20 questions per minute per device so the API key can't be abused.
 */
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { chatRequestSchema } from '@bbms/shared';
import { isTest } from '../../config/env.js';
import { parseBody } from '../../middleware/validate.js';
import { aiEnabled, answer } from './chat.service.js';

export const chatRouter = Router();

const limiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => isTest,
  message: { error: { code: 'RATE_LIMITED', message: 'You are sending messages very fast. Wait a minute and try again.' } },
});

chatRouter.get('/status', (_req: Request, res: Response) => {
  res.json({ data: { ai: aiEnabled() } });
});

chatRouter.post('/', limiter, async (req: Request, res: Response) => {
  res.json({ data: await answer(parseBody(chatRequestSchema, req.body), req) });
});
