import { json } from '@sveltejs/kit';
import { VIEW_AS_NAME, setViewAs } from '$lib/server/viewAs';
import { mayViewAs, memberAccount } from '$lib/server/viewAsAuth';
import type { RequestHandler } from './$types';

// "צפה כ…" (הפס הצף ViewAsUser.svelte ותפריט הפרופיל) — ראו viewAs.ts. החוזה: ~/.claude/patterns/view-as.md
// כאן תמיד לפי הסשן האמיתי (locals.realAuth), גם כשכבר צופים.

const realSession = async (locals: App.Locals) => {
    try {
        return await (locals.realAuth ?? locals.auth)();
    } catch {
        return null;
    }
};

/** המצב: האם מותר לצפות (לפי הסשן האמיתי), ואיזו צפייה פעילה עכשיו */
export const GET: RequestHandler = async ({ locals, setHeaders }) => {
    setHeaders({ 'cache-control': 'private, no-store' });
    const admin = await mayViewAs(await realSession(locals));
    const v = locals.viewAs;
    return json({ success: true, admin, viewAs: v ? { mode: v.mode, name: v.name } : null });
};

/**
 * { mode: 'member' } — גולש מחובר (חשבון "גולש לדוגמה") · { mode: 'guest' } — אורח · { mode: 'real' } — חזרה.
 * שני המצבים למנהלי האתר בלבד; ההרשאה נבדקת שוב בכל בקשה ב-hooks.server.ts.
 */
export const POST: RequestHandler = async ({ locals, request, cookies, url }) => {
    let body: { mode?: unknown } = {};
    try {
        body = await request.json();
    } catch {
        /* גוף ריק */
    }
    const mode = String(body?.mode ?? '');

    if (mode === 'real') {
        setViewAs(cookies, null);
        return json({ success: true });
    }
    if (mode !== 'member' && mode !== 'guest') {
        return json({ success: false, message: 'בחירה לא מוכרת — רעננו את הדף ונסו שוב' }, { status: 400 });
    }
    const real = await realSession(locals);
    if (!real?.user) {
        return json({ success: false, message: 'צריך להתחבר לחשבון המנהל/ת כדי לצפות באתר כגולש מחובר או כאורח' }, { status: 401 });
    }
    if (!(await mayViewAs(real))) {
        return json({ success: false, message: 'הצפייה כגולש מחובר או כאורח פתוחה למנהלי האתר בלבד' }, { status: 403 });
    }
    if (mode === 'member' && !(await memberAccount())) {
        setViewAs(cookies, null);
        return json(
            {
                success: false,
                message: 'חשבון "גולש לדוגמה" (viewas-member@gofreeil.com) לא נמצא במאגר או חסום, ולכן אי אפשר לצפות כגולש מחובר. אפשר לצפות כאורח, ולבקש מהמפתח להחזיר את החשבון',
            },
            { status: 503 },
        );
    }
    setViewAs(cookies, mode, url.protocol === 'https:');
    return json({ success: true, name: VIEW_AS_NAME[mode] });
};
