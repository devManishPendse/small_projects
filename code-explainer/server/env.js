// Loads server/.env regardless of the directory the server is started from.
// Imported first by index.js so every other module sees the variables.
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('./.env', import.meta.url)) });
