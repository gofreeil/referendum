// ============================================================
// viewAs.ts — "צפה כ…" למנהלים: רואים את האתר *בדיוק* כמו גולש מחובר רגיל או כמו אורח.
//
// שני מצבים בלבד (אין צפייה בשם אדם מסוים). hooks.server.ts מחליף את הסשן עצמו:
//   'member' — הסשן הוא של החשבון המשותף "גולש לדוגמה" (viewAsAuth.ts): חבר/ה רגיל/ה,
//              בלי תפקידים ובלי תוכן, כך שכל דף, API ובדיקת הרשאה רואים גולש מחובר רגיל;
//   'guest'  — אין סשן בכלל (כמו מבקר שלא התחבר).
// הצפייה כגולש מחובר לקריאה בלבד: כל בקשת שינוי נחסמת ב-hook עם הסבר,
// וכל כתיבה ל-Strapi באותה בקשה נעצרת ב-strapiClient (רשת ביטחון).
// הבחירה: הפס הצף ViewAsUser.svelte ותפריט הפרופיל → /api/view-as.
// החוזה המשותף לכל אתרי הרשת: ~/.claude/patterns/view-as.md
// הקובץ בלי תלויות בשרת, כדי ש-strapiClient יוכל לייבא אותו בלי מעגל.
// ============================================================

import type { Cookies } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';

export const VIEW_AS_COOKIE = 'view_as';
/** עוגייה קריאה בדפדפן (לא httpOnly): צפייה פעילה — 'member' או 'guest' */
export const VIEW_AS_ON_COOKIE = 'view_as_on';
/** עוגיות של גרסאות קודמות (מסכת תפקיד / צפייה בשם אדם) — נמחקות כשנראות */
export const LEGACY_VIEW_COOKIES = ['view_as_user', 'view_as_mm', 'super_view_role', 'role_sim_active'] as const;
export const VIEW_AS_MAX_AGE = 60 * 60 * 12;

export type ViewAsMode = 'member' | 'guest';

/** השם שמוצג בפס הצף */
export const VIEW_AS_NAME: Record<ViewAsMode, string> = { member: 'גולש מחובר', guest: 'אורח' };

/** ערך העוגייה → המצב (null = התצוגה האמיתית; ערך אחר, כמו 'u:<id>' הישן, לא מוכר) */
export function parseViewAs(value: string | undefined | null): ViewAsMode | null {
    return value === 'member' || value === 'guest' ? value : null;
}

/** קובע/מוחק את שתי העוגיות יחד (null = חזרה לתצוגה האמיתית) */
export function setViewAs(cookies: Cookies, mode: ViewAsMode | null, secure = true): void {
    if (!mode) {
        cookies.delete(VIEW_AS_COOKIE, { path: '/' });
        cookies.delete(VIEW_AS_ON_COOKIE, { path: '/' });
        return;
    }
    const base = { path: '/', sameSite: 'lax' as const, secure, maxAge: VIEW_AS_MAX_AGE };
    cookies.set(VIEW_AS_COOKIE, mode, { ...base, httpOnly: true });
    cookies.set(VIEW_AS_ON_COOKIE, mode, { ...base, httpOnly: false });
}

/** האם הבקשה הנוכחית בצפייה כגולש מחובר — לקריאה בלבד */
export function isViewingAsMember(): boolean {
    try {
        return getRequestEvent().locals.viewAs?.mode === 'member';
    } catch {
        return false; // מחוץ לבקשה (cron / build)
    }
}

/**
 * טוקן כניסה לאתר אחר ברשת נחתם תמיד בזהות האמיתית: בצפייה — של המנהל/ת.
 * (כרגע אין באתר הזה טוקן כזה; מי שמוסיף אחד חותם דרך הפונקציה הזאת.)
 */
export function signingEmail(email: string): string {
    try {
        const v = getRequestEvent().locals.viewAs;
        if (v) return v.realEmail;
    } catch {
        /* מחוץ לבקשה */
    }
    return email;
}
