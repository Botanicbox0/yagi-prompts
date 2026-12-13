/**
 * Pure URL builders for the personal render surface — dependency-free (no `node:crypto`,
 * no `server-only`) so client components and static pages can import them cleanly.
 */
export const RENDERS_PATH = '/renders';
export const SHARE_REST = '/r';
export const RENDER_MEDIA_REST = '/api/renders/media';

/** The owner's page. */
export function renderHref(id: string): string {
  return `${RENDERS_PATH}/${id}`;
}

/** The 3-day link inside the completion message. */
export function shareHref(id: string, token: string): string {
  return `${SHARE_REST}/${id}/${token}`;
}

/**
 * The bytes. `share` carries the token so an inbox (or the share page) can load the preview
 * without a session; `download` asks for `Content-Disposition: attachment`.
 * `poster`: the film's captured frame (0055 `poster_key`) behind the same two doors, never a download.
 * `frame`: a set's Nth picture (1 = the job's own result), behind the same two doors.
 * `clip`: a multi-clip film's Nth individual scene clip (1..10), behind the same two doors.
 */
export function renderMediaHref(
  id: string,
  options: { share?: string; download?: boolean; poster?: boolean; frame?: number; clip?: number } = {},
): string {
  const query = new URLSearchParams();
  if (options.share) query.set('s', options.share);
  if (options.frame !== undefined) query.set('frame', String(options.frame));
  if (options.clip !== undefined) query.set('clip', String(options.clip));
  if (options.poster) query.set('poster', '1');
  else if (options.download) query.set('download', '1');
  const suffix = query.toString();
  return `${RENDER_MEDIA_REST}/${id}${suffix ? `?${suffix}` : ''}`;
}
