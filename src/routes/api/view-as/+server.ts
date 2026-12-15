import { json } from '@sveltejs/kit';
import { getUserByIdRaw } from '$lib/server/sessionUser';
import { setViewAs } from '$lib/server/viewAs';
import { displayName, mayViewAs, viewAsRoleOf } from '$lib/server/viewAsAuth';
import { listAdmins, searchPeople, toPerson } from '$lib/server/viewAsPeople';
import type { RequestHandler } from './$types';

// "התחבר כ…" (הפס הצף ViewAsUser.svelte) — ראו viewAs.ts. החוזה: ~/.claude/patterns/view-as.md
// כאן תמיד לפי הסשן האמיתי (locals.realAuth), גם כשכבר צופים בשם מישהו אחר.

const realSession = async (locals: App.Locals) => {
    try {
        return await (locals.realAuth ?? locals.auth)();
    } catch {
        return null;
    }
};

const LISTS = [
    { key: 'admins', icon: '🛡️', label: 'התחבר כמנהל/ת' },
    { key: 'users', icon: '👤', label: 'התחבר כמשתמש/ת', search: true },
];

/**
 * בלי list — המצב: מה מותר לפי הסשן האמיתי, ובשם מי צופים עכשיו.
 * ?list=admins | users (&q=) — את מי אפשר לבחור. למנהלים בלבד.
 */
export const GET: RequestHandler = async ({ locals, url, setHeaders }) => {
    setHeaders({ 'cache-control': 'private, no-store' });
    const real = await realSession(locals);
    const role = await viewAsRoleOf(real);
    if (!url.searchParams.has('list')) {
        return json({
            success: true,
            admin: !!role,
            superAdmin: role === 'super_admin',
            guestOk: !!role,
            viewAs: locals.viewAs ? { guest: locals.viewAs.guest, name: locals.viewAs.name } : null,
            lists: role ? LISTS : [],
        });
    }
    if (!real || !role) {
        return json({ success: false, people: [], message: 'הצפייה בשם אחרים פתוחה למנהלי האתר בלבד' }, { status: 403 });
    }
    const list = url.searchParams.get('list');
    if (!LISTS.some((l) => l.key === list)) {
        return json({ success: false, people: [], message: 'רשימה לא מוכרת — רעננו את הדף ונסו שוב' }, { status: 400 });
    }
    const q = (url.searchParams.get('q') ?? '').slice(0, 80);
    try {
        const users = list === 'admins' ? await listAdmins() : await searchPeople(q);
        // רק מי שמותר לצפות בשמו (לא את עצמי; אדמין המשאלים — לא סופר-אדמין ולא בעל האתר)
        return json({ success: true, people: users.filter((u) => mayViewAs(role, real, u)).map(toPerson) });
    } catch (e) {
        console.warn('[view-as] list failed:', list, e instanceof Error ? e.message.slice(0, 200) : e);
        return json({ success: false, people: [], message: 'הרשימה לא נטענה — נסו שוב בעוד רגע' }, { status: 503 });
    }
};

/**
 * { mode: 'real' } — חזרה לחשבון שלי · { mode: 'guest' } — אורח (רק מוריד הרשאות)
 * { mode: 'as', userId } — צפייה בשם אדם, למנהלים בלבד (נבדק שוב בכל בקשה ב-hooks.server.ts)
 */
export const POST: RequestHandler = async ({ locals, request, cookies, url }) => {
    let body: { mode?: unknown; userId?: unknown } = {};
    try {
        body = await request.json();
    } catch {
        /* גוף ריק */
    }
    const mode = String(body?.mode ?? '');
    const secure = url.protocol === 'https:';

    if (mode === 'real') {
        setViewAs(cookies, null);
        return json({ success: true });
    }
    if (mode === 'guest') {
        setViewAs(cookies, { guest: true }, secure);
        return json({ success: true });
    }
    if (mode === 'as') {
        const real = await realSession(locals);
        if (!real?.user) return json({ success: false, message: 'צריך להתחבר כדי לצפות בשם מישהו אחר' }, { status: 401 });
        const role = await viewAsRoleOf(real);
        if (!role) return json({ success: false, message: 'הצפייה בשם אחרים פתוחה למנהלי האתר בלבד' }, { status: 403 });
        const u = await getUserByIdRaw(String(body?.userId ?? '').trim()).catch(() => undefined);
        if (!u) return json({ success: false, message: 'המשתמש/ת לא נמצא/ה — אולי החשבון נמחק. רעננו את הרשימה' }, { status: 404 });
        if (!mayViewAs(role, real, u)) {
            return json({ success: false, message: 'אי אפשר לצפות בשם עצמך, ומנהל/ת אתר לא יכול/ה לצפות בשם סופר-אדמין' }, { status: 403 });
        }
        setViewAs(cookies, { guest: false, id: String(u.id) }, secure);
        return json({ success: true, name: displayName(u) });
    }
    return json({ success: false, message: 'בחירה לא מוכרת — רעננו את הדף ונסו שוב' }, { status: 400 });
};
