import type { RequestHandler } from './$types';
import { strapiUserOf } from '$lib/server/sessionUser';
import { myAvatarResponse } from '$lib/server/userAvatar';

/**
 * GET /api/me/avatar — תמונת פרופיל שהועלתה ידנית של המשתמש המחובר (ראה userAvatar.ts).
 * "התחבר כ…" (viewAs.ts) — התמונה של האדם שבשמו צופים (sessionUser.ts), לא של המנהל/ת.
 */
export const GET: RequestHandler = async ({ locals }) => {
    const me = await strapiUserOf(await locals.auth());
    return myAvatarResponse(me?.avatar_url);
};
