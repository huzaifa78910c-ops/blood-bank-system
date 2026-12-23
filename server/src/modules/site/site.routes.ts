/**
 * Public website content.
 *   GET   /api/site              organisation details + donor rules (public)
 *   PUT   /api/site              change organisation details (System Administrator)
 *   POST  /api/site/contact      send a message from the Contact page (public, rate-limited)
 *   GET   /api/site/contact      list messages (System Administrator, Blood Bank Administrator)
 *   PATCH /api/site/contact/:id  mark New / Read / Closed (same roles)
 */
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { contactListQuerySchema, contactMessageSchema, contactStatusSchema, siteInfoSchema } from '@bbms/shared';
import { isTest } from '../../config/env.js';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import * as service from './site.service.js';

export const siteRouter = Router();

siteRouter.get('/', async (_req, res) => {
  res.json({ data: await service.getSiteInfo() });
});

siteRouter.put('/', ...requireRole('SYS_ADMIN'), async (req, res) => {
  const input = parseBody(siteInfoSchema, req.body);
  res.json({ data: await service.updateSiteInfo(input, req), message: 'Website details saved.' });
});

const contactLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => isTest,
  message: { error: { code: 'RATE_LIMITED', message: 'You have sent several messages already. Please wait a few minutes or call us.' } },
});

siteRouter.post('/contact', contactLimiter, async (req, res) => {
  const input = parseBody(contactMessageSchema, req.body);
  const id = await service.createMessage(input, req);
  res.status(201).json({ data: { id }, message: 'Thank you. Your message has been sent; our team will reply by email or phone.' });
});

siteRouter.get('/contact', ...requireRole('SYS_ADMIN', 'BB_ADMIN'), async (req, res) => {
  res.json(await service.listMessages(parseQuery(contactListQuerySchema, req.query)));
});

siteRouter.patch('/contact/:id', ...requireRole('SYS_ADMIN', 'BB_ADMIN'), async (req, res) => {
  const { status } = parseBody(contactStatusSchema, req.body);
  await service.setMessageStatus(parseId(req.params.id), status, req);
  res.json({ message: `Marked as ${status}.` });
});
