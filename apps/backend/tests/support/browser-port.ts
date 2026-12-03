import { randomInt } from 'node:crypto';
import { createServer } from 'node:net';

/** Use private/dynamic ports above Fetch's forbidden service ports. */
export async function availableBrowserPort(): Promise<number> {
  for (let attempt = 0; attempt < 32; attempt++) {
    const port = randomInt(49152, 65536);
    const reservation = createServer();
    try {
      await new Promise<void>((resolve, reject) => {
        reservation.once('error', reject);
        reservation.listen(port, '127.0.0.1', resolve);
      });
      await new Promise<void>((resolve, reject) => {
        reservation.close((error) => (error ? reject(error) : resolve()));
      });
      return port;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    }
  }
  throw new Error('No available private browser test port');
}
