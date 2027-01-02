import path from 'path';
import dotenv from 'dotenv';
dotenv.config();

const isProd = process.env.NODE_ENV === 'production';
const isTest = process.env.NODE_ENV === 'test';

function requireSecret(name: string, devFallback: string): string {
  const val = process.env[name]?.trim();
  if (val && val.length >= 32) return val;
  if (isProd) {
    throw new Error(`Missing or weak production secret: ${name} (must be at least 32 characters)`);
  }
  return val || devFallback;
}

const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

export const ENV = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  isTest,
  port: Number(process.env.PORT) || 5000,
  mongodbUri: process.env.MONGODB_URI?.trim() || 'mongodb://localhost:27017/vyapaarflow',
  frontendUrl: allowedOrigins[0] || 'http://localhost:3000',
  allowedOrigins,
  jwtSecret: requireSecret(
    'JWT_SECRET',
    'dev_only_vyapaarflow_access_secret_replace_in_prod_32chars'
  ),
  refreshTokenSecret: requireSecret(
    'REFRESH_TOKEN_SECRET',
    'dev_only_vyapaarflow_refresh_secret_replace_in_prod_32chars'
  ),
  accessTokenTtl: process.env.JWT_EXPIRES_IN || '15m',
  refreshTokenTtl: process.env.REFRESH_TOKEN_EXPIRES_IN || '7d',
  cookieSecure:
    process.env.COOKIE_SECURE === 'false'
      ? false
      : process.env.COOKIE_SECURE === 'true' || isProd,
  allowEmbeddedDb: process.env.ALLOW_EMBEDDED_DB === 'true' || !isProd,
  allowLanMobile: process.env.ALLOW_LAN_MOBILE === 'true' || !isProd,
  bcryptRounds: isProd ? 12 : 10,
  supabaseUrl:
    process.env.SUPABASE_URL?.trim() ||
    process.env.VITE_SUPABASE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    '',
  supabasePublishableKey:
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    '',
  turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY?.trim() || '',
  sentryDsn: process.env.SENTRY_DSN?.trim() || '',
  serveFrontend: process.env.SERVE_FRONTEND === 'true' || isProd,
  frontendDistDir:
    process.env.FRONTEND_DIST_DIR?.trim() ||
    path.resolve(__dirname, '../../../frontend/dist'),
  localDbPath: process.env.VYAPAAR_DATA_DIR?.trim() || '',
  backupDir:
    process.env.VYAPAAR_BACKUP_DIR?.trim() ||
    path.resolve(__dirname, '../../../backups')
};
