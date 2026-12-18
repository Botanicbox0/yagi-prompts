/**
 * A job waiting on the bank's photo comparison (docs §8.2) carries the asset id in
 * `render_jobs.provider_task_id`, under this prefix.
 *
 * Its own module because the browser reads it too: `components/renders/stage.ts` tells "checking
 * the photo" from "making" by this prefix, and importing it from `./repo` put the whole
 * `render_jobs` statement module (and the zod schemas it parses with) into the `/renders` bundle.
 */
export const ASSET_TASK_PREFIX = 'asset:';
