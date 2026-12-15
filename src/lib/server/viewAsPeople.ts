// ============================================================
// viewAsPeople.ts — את מי אפשר לבחור ב"התחבר כ…" (הפס הצף ViewAsUser.svelte → /api/view-as).
// שתי רשימות: מנהלי האתר, וחיפוש משתמש/ת (שם, אימייל או טלפון; בלי חיפוש — מפרסמי האתר,
// ואחריהם מי שנרשם/ה לאחרונה לרשת). הרשאת הצפייה עצמה נבדקת ב-viewAsAuth.ts בכל בקשה.
// ============================================================

import type { DbUser } from './sessionUser';
import { bestStrapiName, friendlyName } from './strapiAuth';
import { findStrapiUpUsers, strapiGet } from './strapiClient';

export interface ViewAsPerson {
    id: string;
    name: string;
    /** שורת זיהוי קטנה: תפקיד / אימייל */
    sub: string;
}

const ROLE_LABEL: Record<string, string> = {
    super_admin: 'סופר אדמין',
    ref_admin: 'אדמין המשאלים',
};

const nameOf = (u: DbUser) => friendlyName(u.nickname || bestStrapiName(u), u.email) || 'משתמש/ת';
/** השורה ברשימה (הרשימות מחזירות DbUser, כדי שהבדיקה מי מותר תיעשה בלי שליפה נוספת) */
export const toPerson = (u: DbUser): ViewAsPerson => ({
    id: String(u.id),
    name: nameOf(u),
    sub: [ROLE_LABEL[u.app_role ?? ''] ?? '', u.email ?? ''].filter(Boolean).join(' · '),
});
const byName = (a: DbUser, b: DbUser) => nameOf(a).localeCompare(nameOf(b), 'he');
const users = async (params: Record<string, string>) => (await findStrapiUpUsers(params)) as unknown as DbUser[];

/** מנהלי האתר (סופר-אדמין, אדמין המשאלים) */
export async function listAdmins(): Promise<DbUser[]> {
    const list = await users({
        'filters[app_role][$in][0]': 'super_admin',
        'filters[app_role][$in][1]': 'ref_admin',
        limit: '200',
    });
    return list.filter((u) => !u.blocked).sort(byName);
}

/** מי שהגיש/ה פרסומת באתר הזה, מהאחרון (שאילתה רזה — בלי התמונות) */
async function advertisers(limit: number): Promise<DbUser[]> {
    const res = await strapiGet<{ data?: { submitted_by_email?: string | null; landing?: { _site?: unknown } | null }[] }>(
        '/api/submitted-ads',
        {
            'fields[0]': 'submitted_by_email',
            'fields[1]': 'landing',
            sort: 'submitted_at:desc',
            'pagination[pageSize]': '100',
        },
    );
    const emails: string[] = [];
    for (const row of res.data ?? []) {
        const email = (row.submitted_by_email ?? '').trim().toLowerCase();
        if (row.landing?._site === 'referendum' && email && !emails.includes(email)) emails.push(email);
        if (emails.length >= limit) break;
    }
    if (!emails.length) return [];
    const q: Record<string, string> = { limit: String(emails.length * 2) };
    emails.forEach((e, i) => (q[`filters[email][$in][${i}]`] = e));
    const found = await users(q);
    return emails.map((e) => found.find((u) => (u.email ?? '').toLowerCase() === e)).filter((u): u is DbUser => !!u);
}

/**
 * חיפוש משתמש/ת לפי שם, אימייל או טלפון (2 תווים לפחות). בלי חיפוש — מפרסמי האתר,
 * ואחריהם מי שנרשם/ה לאחרונה לרשת (כך רואים את האתר כמו מבקר/ת מחובר/ת רגיל/ה).
 */
export async function searchPeople(q: string, limit = 20): Promise<DbUser[]> {
    const term = q.trim();
    if (term.length < 2) {
        const [ads, recent] = await Promise.all([
            advertisers(limit).catch(() => [] as DbUser[]),
            users({ sort: 'createdAt:desc', limit: String(limit) }),
        ]);
        const seen = new Set<string>();
        return [...ads, ...recent]
            .filter((u) => !u.blocked && !seen.has(String(u.id)) && !!seen.add(String(u.id)))
            .slice(0, limit);
    }
    const params: Record<string, string> = {
        'filters[$or][0][email][$containsi]': term,
        'filters[$or][1][username][$containsi]': term,
        'filters[$or][2][nickname][$containsi]': term,
        'filters[$or][3][phone][$containsi]': term,
        limit: String(limit),
        sort: 'id:desc',
    };
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 4 && digits !== term) params['filters[$or][4][phone][$containsi]'] = digits;
    return users(params);
}
