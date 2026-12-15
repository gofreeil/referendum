// ============================================================
// viewAsAuth.ts — מי רשאי/ת "לצפות כ…", והסשן של "גולש מחובר" (ראו viewAs.ts).
//
// ההרשאה נבדקת בכל בקשה מחדש מול Strapi, לפי הסשן האמיתי (העוגייה לבדה לא נותנת כלום):
// כל מנהל/ת של האתר — אדמין משאלי העם, סופר-אדמין, בעל/ת האתר (resolveRole).
//
// "גולש מחובר" = חשבון אמיתי משותף לכל הרשת ב-Strapi ("גולש לדוגמה", בלי תפקידים ובלי תוכן).
// מוצאים אותו לפי האימייל בטוקן השרת (לא לפי מזהה קבוע), ובונים את הסשן שלו באותה פונקציה
// ש-auth.ts בונה בה סשן כשחשבון מתחבר — כולל ה-JWT האישי שלו, כי האתר קורא את /users/me
// (תפקיד הניהול, תמונת הפרופיל) עם ה-JWT שבסשן. ה-JWT מונפק בשרת (issue-jwt), נשמר רק בזיכרון
// השרת (~10 דקות), משמש רק לקריאות (כל כתיבה חסומה בצפייה), ולא יוצא לדפדפן, לעוגייה או ליומן.
// ============================================================

import type { Session } from '@auth/sveltekit';
import type { JWT } from '@auth/core/jwt';
import { sessionFromToken } from '../../auth';
import { bestStrapiName, type StrapiUser } from './strapiAuth';
import { findStrapiUpUsers, issueUserJwt } from './strapiClient';
import { resolveRole } from './admin';
import { avatarSrc } from './userAvatar';

export const MEMBER_EMAIL = 'viewas-member@gofreeil.com';
const MEMBER_TTL_MS = 10 * 60 * 1000;

type MemberAccount = StrapiUser & { blocked?: boolean };

let memberCache: { at: number; user: MemberAccount; jwt: string } | null = null;

/** האם מי שמחובר/ת באמת (לא בצפייה) מנהל/ת של האתר — בדיקה טרייה מול Strapi */
export async function mayViewAs(real: Session | null): Promise<boolean> {
    if (!real?.user) return false;
    return !!(await resolveRole(real).catch(() => null));
}

/**
 * החשבון "גולש לדוגמה" וה-JWT שלו (במטמון ~10 דקות), או null אם לא נמצא / חסום / ההנפקה נכשלה.
 * ה-JWT נבדק: ה-userId שהבאקאנד החזיר חייב להיות של החשבון שנמצא לפי האימייל.
 */
export async function memberAccount(): Promise<{ user: MemberAccount; jwt: string } | null> {
    if (memberCache && Date.now() - memberCache.at < MEMBER_TTL_MS) return memberCache;
    memberCache = null;
    const rows = await findStrapiUpUsers({ 'filters[email][$eqi]': MEMBER_EMAIL, limit: '1' }).catch(() => []);
    const user = rows[0] as unknown as MemberAccount | undefined;
    if (!user?.id || (user.email ?? '').trim().toLowerCase() !== MEMBER_EMAIL || user.blocked) {
        console.warn('[view-as] member account unavailable:', user ? 'blocked or mismatched' : 'not found');
        return null;
    }
    const issued = await issueUserJwt(MEMBER_EMAIL);
    if (!issued || issued.userId !== Number(user.id)) {
        console.warn('[view-as] member jwt unavailable:', issued ? 'user id mismatch' : 'issue failed');
        return null;
    }
    memberCache = { at: Date.now(), user, jwt: issued.jwt };
    return memberCache;
}

/**
 * הסשן כפי ש-auth.ts בונה אותו כשהחשבון מתחבר באימייל וסיסמה: authorize מחזיר מזהה Strapi, שם
 * (bestStrapiName), אימייל ו-JWT; ה-callback של jwt מוסיף ספק ותמונה; sessionFromToken בונה את הסשן.
 */
export function memberSession(m: { user: MemberAccount; jwt: string }, expires: string): Session {
    const token: JWT = {
        name: bestStrapiName(m.user),
        email: m.user.email,
        picture: avatarSrc(m.user.avatar_url) || undefined,
        sub: String(m.user.id),
        dbUserId: String(m.user.id),
        provider: 'credentials',
        strapiJwt: m.jwt,
    };
    const base = { user: { name: token.name, email: token.email, image: token.picture }, expires } as Session;
    return sessionFromToken(base, token);
}
