import {randomUUID} from 'node:crypto';
import {HttpsError} from 'firebase-functions/v2/https';

// Preserve expected domain rejections; give unexpected failures a searchable
// reference without returning internal messages or logging customer payloads.
export async function accountErrors(work, log = console.error) {
  try { return await work(); }
  catch (error) {
    if (error instanceof HttpsError) throw error;
    const reference = 'acct-' + randomUUID();
    const code = typeof error?.code === 'number' ? error.code : 'unexpected';
    log('Account service failure', {reference, code});
    throw new HttpsError('internal', 'Account service error. Retry the same request.', {reference});
  }
}
