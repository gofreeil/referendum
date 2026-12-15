import { handle as authHandle } from './auth';
import { shareSessionHandle } from '$lib/server/sharedSession';
import { ssoAutoAdopt } from '$lib/server/ssoAdopt';
import { sequence } from '@sveltejs/kit/hooks';
import { json, type Handle } from '@sveltejs/kit';
import { LEGACY_VIEW_COOKIES, VIEW_AS_COOKIE, parseViewAs, setViewAs } from '$lib/server/viewAs';
import { displayName, resolveViewAsTarget, sessionFor } from '$lib/server/viewAsAuth';

// נתיבי סריקה של בוטים (וורדפרס/PHP/קבצי סודות) — לאתר הזה אין אף אחד מהם. בלי הקיצור כל
// ניסיון כזה מרנדר את דף ה-404 המלא (כולל ה-layout) ועולה זמן CPU; עונים בשורה אחת, ו-s-maxage
// נותן ל-CDN של Vercel לזכור את התשובה כך שחזרה על אותו נתיב לא מגיעה לפונקציה.
const JUNK_PATH =
	/\.(?:php\d*|aspx?|jsp|cgi)$|^\/(?:wp-[^/]*|wordpress|phpmyadmin|cgi-bin|\.env[^/]*|\.git|\.aws|\.ssh)(?:\/|$)/i;

// עוגיית הסשן של Auth.js (גם בגרסה המאובטחת __Secure-, וגם כשהיא מפוצלת ל-.0/.1)
const SESSION_COOKIE = /(?:^|;\s*)[^=;\s]*session-token[^=;]*=/;

/**
 * מבקר בלי עוגיית סשן הוא אנונימי בהכרח, ו-Auth.js היה מחזיר לו null בכל מקרה — אבל רק אחרי
 * שבנה את כל ההגדרות מחדש (וזה קורה בכל בקשה, גם של בוטים). בלי עוגייה — null מיד.
 * רץ אחרי authHandle, כך שנתיבי /auth/* (התחברות) ממשיכים להיות מטופלים כרגיל.
 */
const skipAuthWhenAnonymous: Handle = async ({ event, resolve }) => {
	if (!SESSION_COOKIE.test(event.request.headers.get('cookie') ?? '')) {
		event.locals.auth = async () => null;
	}
	return resolve(event);
};

/**
 * נתיב תמונות הפרסומות — ציבורי לחלוטין ולא תלוי-משתמש, ולכן עוקף את
 * שרשרת ה-auth: @auth/sveltekit מוסיף Set-Cookie לכל תשובה, ו-Vercel לעולם
 * לא שומר בקאש הקצה תשובה שנושאת עוגייה. בלי העקיפה ה-CDN היה מחזיר MISS
 * בכל בקשת תמונה, והבייטים היו יוצאים מה-origin מחדש בכל פעם — כלומר כל
 * התועלת שבהגשת התמונות ככתובות הייתה אובדת (נמדד ואומת ברשת).
 */
const PUBLIC_IMAGE_PATH = /^\/api\/ad-image\/[^/]+\/[^/]+$/;

/** בקשות שמותרות גם בצפייה בשם אדם אחר: החלפה/חזרה, התנתקות והתחברות */
const VIEW_AS_OPEN_PATH = /^\/(?:api\/view-as|logout|auth)(?:\/|$)/;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** תשובה לבקשת שינוי בזמן צפייה: הסבר ברור, בפורמט שהמסך ששלח אותה יודע להציג */
function readOnlyResponse(request: Request, name: string): Response {
	const message = `👁️ זו צפייה בשם ${name}, לקריאה בלבד: שום שינוי לא נשמר ושום דבר לא נשלח בשמו/ה. כדי לפעול — "חזרה" בפס שבפינת המסך.`;
	// form action של SvelteKit (use:enhance) — failure, כדי שהטופס יציג את ההודעה (form.error / form.message)
	if (request.headers.get('x-sveltekit-action') === 'true') {
		return json({ type: 'failure', status: 403, data: JSON.stringify([{ error: 1, message: 1 }, message]) });
	}
	const accept = request.headers.get('accept') ?? '';
	if (accept.includes('text/html') && !accept.includes('application/json')) {
		const safe = message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
		return new Response(`<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:sans-serif;padding:2em"><p>${safe}</p><p><a href="javascript:history.back()">← חזרה</a></p>`, {
			status: 403,
			headers: { 'content-type': 'text/html; charset=utf-8' }
		});
	}
	return json({ success: false, ok: false, error: message, message }, { status: 403 });
}

/**
 * "התחבר כ…" (viewAs.ts): מחליפים את הסשן עצמו, ולכן כל דף ו-API רואים את האדם הנבחר בדיוק כמו
 * שהוא/היא — בלי קוד מיוחד בדפים. אורח = אין סשן. בשם אדם אחר — קריאה בלבד: בקשות שינוי נעצרות כאן.
 * העוגייה לבדה לא נותנת כלום: ההרשאה נבדקת בכל בקשה מול הסשן האמיתי (viewAsAuth.ts).
 * כניסה ל-/login או ל-/auth/* מבטלת את מצב האורח (אחרת "התחברות" הייתה משאירה את המסך מנותק).
 */
const viewAsHandle: Handle = async ({ event, resolve }) => {
	const { cookies } = event;
	for (const old of LEGACY_VIEW_COOKIES) if (cookies.get(old) !== undefined) cookies.delete(old, { path: '/' });
	const choice = parseViewAs(cookies.get(VIEW_AS_COOKIE));
	if (!choice) return resolve(event);

	const realAuth = event.locals.auth;
	event.locals.realAuth = realAuth;
	const path = event.url.pathname;

	if (choice.guest) {
		if (path === '/login' || path.startsWith('/auth/')) {
			setViewAs(cookies, null);
			return resolve(event);
		}
		event.locals.auth = async () => null;
		event.locals.viewAs = { guest: true, id: '', name: '', realEmail: '' };
		return resolve(event);
	}

	let real = null;
	try { real = await realAuth(); } catch { /* סשן לא קריא */ }
	const target = await resolveViewAsTarget(real, choice.id).catch(() => null);
	if (!real || !target) {
		setViewAs(cookies, null);
		return resolve(event);
	}
	const name = displayName(target);
	event.locals.viewAs = { guest: false, id: String(target.id), name, realEmail: real.user?.email ?? '' };
	if (!READ_METHODS.has(event.request.method) && !VIEW_AS_OPEN_PATH.test(path)) {
		console.info(`[view-as] read-only: blocked ${event.request.method} ${path}`);
		return readOnlyResponse(event.request, name);
	}
	const session = sessionFor(target, real.expires);
	event.locals.auth = async () => session;
	return resolve(event);
};

/**
 * עוטפים את ה-handle של Auth.js ב-try/catch: אם ה-JWT בעוגייה לא תקין
 * (למשל AUTH_SECRET שונה) @auth/sveltekit עלול לזרוק ולהפיל את כל הדפים.
 * הפתרון: אם זרק — ממשיכים כמשתמש אנונימי.
 */
const appHandle: Handle = async ({ event, resolve }) => {
	if (event.request.method === 'GET' && JUNK_PATH.test(event.url.pathname)) {
		return new Response('Not found', {
			status: 404,
			headers: {
				'content-type': 'text/plain; charset=utf-8',
				'cache-control': 'public, s-maxage=86400'
			}
		});
	}
	if (PUBLIC_IMAGE_PATH.test(event.url.pathname)) {
		event.locals.auth = async () => null;
		return await resolve(event);
	}
	try {
		return await sequence(ssoAutoAdopt, authHandle, skipAuthWhenAnonymous, viewAsHandle, shareSessionHandle)({ event, resolve });
	} catch (err) {
		console.warn('[hooks] auth handle threw - continuing anonymously:', err);
		if (!event.locals.auth) {
			event.locals.auth = async () => null;
		}
		return await resolve(event);
	}
};

export const handle: Handle = appHandle;
