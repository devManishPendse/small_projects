import { Router } from 'express';

export function healthRoutes(config) {
  const router = Router();
  router.get('/', (req, res) => res.json({ ok: true, mode: config.mode, chat: config.chat }));
  return router;
}
