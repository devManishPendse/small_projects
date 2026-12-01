// Loads server/.env (whatever the current working directory is). Import this first: some settings
// (RETRIEVAL_TOP_K, MAX_PAGES) are read when their modules load.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '.env') });
