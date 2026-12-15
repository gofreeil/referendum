// ============================================================
// sessionUser.ts — רשומת ה-Strapi של מי שבסשן.
//
// בדרך כלל נקראת מ-/users/me עם ה-JWT האישי שבסשן. ב"התחבר כ…" (viewAs.ts) הסשן הוחלף
// לאדם שנבחר ונבנה *בלי* ה-JWT שלו, ולכן הרשומה נקראת לפי המזהה, בטוקן השרת. כך כל מה
// שנשען על /users/me (תפקיד הניהול, תמונת הפרופיל) רואה את האדם הנבחר ולא את המנהל/ת.
// ============================================================

import type { Session } from '@auth/sveltekit';
import { getRequestEvent } from '$app/server';
import { getStrapiMe, type StrapiUser } from './strapiAuth';
import { findStrapiUpUsers } from './strapiClient';

export type DbUser = StrapiUser & { blocked?: boolean; provider?: string };

/** משתמש לפי המזהה המספרי של Strapi (טוקן השרת) */
export async function getUserByIdRaw(id: string | number): Promise<DbUser | undefined> {
    const key = String(id ?? '').trim();
    if (!/^\d+$/.test(key)) return undefined;
    const arr = await findStrapiUpUsers({ 'filters[id][$eq]': key, limit: '1' });
    return (arr[0] as unknown as DbUser | undefined) ?? undefined;
}

/** האם זה הסשן שה-hook בנה בשם האדם הנבחר (ולא סשן אמיתי עם JWT) */
function isViewAsSession(session: Session): boolean {
    try {
        const v = getRequestEvent().locals.viewAs;
        return !!v && !v.guest && v.id === String(session.user?.id ?? '') && !session.user?.strapiJwt;
    } catch {
        return false; // מחוץ לבקשה
    }
}

/** הרשומה ב-Strapi של מי שבסשן, או null (אין סשן / JWT שפג / Strapi לא זמין) */
export async function strapiUserOf(session: Session | null): Promise<DbUser | null> {
    const u = session?.user;
    if (!u) return null;
    if (u.strapiJwt) return getStrapiMe(u.strapiJwt);
    if (isViewAsSession(session)) return (await getUserByIdRaw(u.id).catch(() => undefined)) ?? null;
    return null;
}
