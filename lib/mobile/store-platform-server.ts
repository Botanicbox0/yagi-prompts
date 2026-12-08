import 'server-only';
import { headers } from 'next/headers';
import { detectStorePlatform, type StorePlatform } from './store-bridge';

/**
 * Which shell asked for this page, read from the request (the shell's user agent, or the `x-twings-client`
 * header it sends). A billing page uses it to decide what it may render at all: a store binary never
 * receives the web card checkout, not even hidden — the markup and the payment script are simply not sent.
 */
export async function requestStorePlatform(): Promise<StorePlatform> {
  const list = await headers();
  return detectStorePlatform({ userAgent: list.get('user-agent'), clientHeader: list.get('x-twings-client') });
}
