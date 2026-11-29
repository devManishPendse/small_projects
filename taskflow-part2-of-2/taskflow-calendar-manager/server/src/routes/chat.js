import { Router } from 'express';
import { z } from 'zod';
import { handleChat } from '../chat/index.js';
import { parseWith } from '../validation.js';

const HISTORY_USED = 10;

const chatBody = z.object({
  message: z.string().trim().min(1, 'is required').max(1000),
  history: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().max(2000),
  })).max(100).optional(),
});

export function chatRoutes({ env, now }) {
  const router = Router();

  router.post('/', async (req, res) => {
    const { message, history = [] } = parseWith(chatBody, req.body ?? {});
    const { tasks, timezone, mode } = req.ctx;
    res.json(await handleChat({ message, history: history.slice(-HISTORY_USED), timezone, tasks, mode, now: now(), env }));
  });

  return router;
}
