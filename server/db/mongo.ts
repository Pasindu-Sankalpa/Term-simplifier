// Lazy MongoDB connection. Called only for signed-in users; failures fall back to local mode.
import mongoose from 'mongoose';
import { config, mongoUri } from '../config';
import type { CloudStatus } from '../../shared/types';

let pending: Promise<CloudStatus> | null = null;
let lastError: string | null = null;
let lastAttempt = 0;
let lastUri = '';
/** Between unforced attempts (e.g. page loads), wait the same interval the app uses for automatic retries. */
const retryCooldownMs = () => (config.mongodb.retrySeconds || 60) * 1000;

export const isConnected = () => mongoose.connection.readyState === 1;

export async function ensureMongo(force = false): Promise<CloudStatus> {
  if (isConnected()) return { connected: true, error: null };
  const uri = mongoUri(); // re-reads .env, so a URI added after start-up is used
  if (!uri) return { connected: false, error: 'MongoDB is not configured (set MONGODB_URI in .env).' };
  if (pending) return pending;
  // A changed URI is tried at once; the same failing URI waits for the retry interval unless forced.
  if (!force && lastError && uri === lastUri && Date.now() - lastAttempt < retryCooldownMs()) return { connected: false, error: lastError };

  lastAttempt = Date.now();
  lastUri = uri;
  pending = (async () => {
    try {
      await mongoose.connect(uri, {
        dbName: config.mongodb.dbName,
        serverSelectionTimeoutMS: config.mongodb.connectTimeoutMs,
        connectTimeoutMS: config.mongodb.connectTimeoutMs,
      });
      lastError = null;
      console.log(`[mongo] connected to ${config.mongodb.dbName}`);
      return { connected: true, error: null };
    } catch (err) {
      lastError = `Could not connect to MongoDB: ${(err as Error).message}`;
      console.warn(`[mongo] ${lastError}`);
      await mongoose.disconnect().catch(() => {});
      return { connected: false, error: lastError };
    } finally {
      pending = null;
    }
  })();
  return pending;
}
