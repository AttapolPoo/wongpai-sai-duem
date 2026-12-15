// Loads .env (if there is one) before anything else reads process.env.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
