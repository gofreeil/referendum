// ============================================================
// viewAsAuth.ts — מי רשאי/ת "להתחבר כ…" ואת מי, והסשן שנבנה בשם האדם הנבחר (ראו viewAs.ts).
//
// בכל בקשה בודקים מחדש מול Strapi, לפי הסשן האמיתי (העוגייה לבדה לא נותנת כלום):
//   סופר-אדמין (או בעל האתר) — כל אדם חוץ מעצמו/ה;
//   אדמין המשאלים (ref_admin) — כל אדם שאינו סופר-אדמין ואינו בעל האתר.
// ============================================================

import type { Session } from '@auth/sveltekit';
import { OWNER_EMAIL, resolveRole, type AdminRole } from './admin';
import { getUserByIdRaw, type DbUser } from './sessionUser';
import { bestStrapiName, friendlyName } from './strapiAuth';
import { avatarSrc } from './userAvatar';

const lc = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();
const isOwner = (email: string | null | undefined) => lc(email) === OWNER_EMAIL;

/**
 * התפקיד האמיתי של מי שמחובר/ת, אם הוא מתיר "התחבר כ…". resolveRole קורא את app_role טרי מ-Strapi
 * (/users/me עם ה-JWT האישי שבסשן האמיתי); בעל האתר תמיד סופר-אדמין.
 */
export async function viewAsRoleOf(real: Session | null): Promise<AdminRole | null> {
    if (!real?.user) return null;
    return resolveRole(real).catch(() => null);
}

/** האם המחובר/ת (בתפקיד role) רשאי/ת לצפות בשם target */
export function mayViewAs(role: AdminRole, real: Session, target: DbUser): boolean {
    const self = String(target.id) === String(real.user.id ?? '') || (!!lc(target.email) && lc(target.email) === lc(real.user.email));
    if (self) return false;
    if (role === 'super_admin') return true;
    return target.app_role !== 'super_admin' && !isOwner(target.email);
}

/** האדם שבשמו צופים בבקשה הזאת, אחרי אימות — או null (ואז העוגייה נמחקת) */
export async function resolveViewAsTarget(real: Session | null, id: string): Promise<DbUser | null> {
    const role = await viewAsRoleOf(real);
    if (!role || !real) return null;
    const target = await getUserByIdRaw(id).catch(() => undefined);
    return target && mayViewAs(role, real, target) ? target : null;
}

/** הסשן כפי ש-auth.ts היה בונה אותו אילו האדם עצמו התחבר (בלי ה-JWT האישי שלו ל-Strapi) */
export function sessionFor(target: DbUser, expires: string): Session {
    return {
        expires,
        user: {
            id: String(target.id),
            email: target.email ?? '',
            name: friendlyName(bestStrapiName(target), target.email),
            image: avatarSrc(target.avatar_url) || null,
            provider: target.provider || undefined,
        },
    } as Session;
}

/** שם להצגה בפס הצפייה ובהודעת "לקריאה בלבד" */
export const displayName = (u: DbUser): string => friendlyName(u.nickname || bestStrapiName(u), u.email) || 'משתמש/ת';
