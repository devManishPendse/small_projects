import { Router } from 'express';
import { z } from 'zod';
import { parseWith } from '../validation.js';
import { describeWindow } from '../limits.js';

const instant = z.string().refine((value) => !Number.isNaN(Date.parse(value)), 'must be an ISO date-time');
const listQuery = z.object({ from: instant.optional(), to: instant.optional() }).refine(
  ({ from, to }) => !from || !to || Date.parse(from) <= Date.parse(to),
  { message: '"from" must not be after "to"', path: ['from'] },
);

export function taskRoutes({ now }) {
  const router = Router();

  router.get('/', async (req, res) => {
    const { tasks, timezone } = req.ctx;
    const range = parseWith(listQuery, req.query);
    res.json({ tasks: await tasks.list(range), limits: describeWindow(timezone, now()) });
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await req.ctx.tasks.create(req.body ?? {}));
  });

  router.patch('/:id', async (req, res) => {
    res.json(await req.ctx.tasks.update(req.params.id, req.body ?? {}));
  });

  router.delete('/:id', async (req, res) => {
    await req.ctx.tasks.remove(req.params.id);
    res.status(204).end();
  });

  return router;
}
