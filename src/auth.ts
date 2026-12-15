import { SvelteKitAuth, CredentialsSignin } from '@auth/sveltekit';
import Google from '@auth/sveltekit/providers/google';
import Facebook from '@auth/sveltekit/providers/facebook';
import Credentials from '@auth/sveltekit/providers/credentials';
import type { Handle } from '@sveltejs/kit';
import type { Session } from '@auth/sveltekit';
import type { JWT } from '@auth/core/jwt';
import {
	strapiLogin,
	StrapiAuthError,
	getStrapiMe,
	getOrCreateStrapiJwt,
	readCookie,
	bestStrapiName,
	friendlyName
} from '$lib/server/strapiAuth';
import { syncAvatar } from '$lib/server/userAvatar';

const AUTH_SECRET          = process.env.AUTH_SECRET          ?? '';
const AUTH_GOOGLE_ID       = process.env.AUTH_GOOGLE_ID       ?? '';
const AUTH_GOOGLE_SECRET   = process.env.AUTH_GOOGLE_SECRET   ?? '';
const AUTH_FACEBOOK_ID     = process.env.AUTH_FACEBOOK_ID     ?? '';
const AUTH_FACEBOOK_SECRET = process.env.AUTH_FACEBOOK_SECRET ?? '';

// סיבות כניסה שנכשלה שהמשתמש צריך לדעת עליהן. בלי זה כל כשל נראה כ"אימייל או סיסמה
// שגויים" — גם כש-Strapi לא ענה, והמשתמש מחליף סיסמה בלי סיבה. ה-code עובר ללקוח
// ב-?code= (signIn(..., {redirect:false}).code) ולכן מכיל רק מילת מפתח, בלי פרטים.
// ה-code נקבע אחרי super() כי הבנאי של CredentialsSignin קובע את ברירת המחדל שלו.
class LoginUnavailable extends CredentialsSignin {
	constructor() {
		super();
		this.code = 'service_unavailable';
	}
}
class LoginUnconfirmed extends CredentialsSignin {
	constructor() {
		super();
		this.code = 'email_unconfirmed';
	}
}
class LoginBlocked extends CredentialsSignin {
	constructor() {
		super();
		this.code = 'account_blocked';
	}
}

// ============================================================
// אם AUTH_SECRET חסר — לא לאתחל SvelteKitAuth (מונע 500 בכל בקשה).
// כל הדפים ייטענו כמשתמש אנונימי.
// ============================================================
const noOpHandle: Handle = async ({ event, resolve }) => {
	event.locals.auth = async () => null;
	return resolve(event);
};
const noOpAction = async (): Promise<never> => {
	throw new Error('Auth disabled: AUTH_SECRET not configured');
};

// ספקי OAuth נטענים רק אם הוגדרו (אחרת Auth.js זורק על clientId ריק)
const providers = [
	Credentials({
		id: 'credentials',
		name: 'Email & Password',
		credentials: { email: {}, password: {} },
		async authorize(credentials) {
			if (!credentials?.email || !credentials?.password) return null;
			const emailLc = (credentials.email as string).trim().toLowerCase();
			try {
				const { jwt, user } = await strapiLogin(emailLc, credentials.password as string);
				return {
					id: String(user.id),
					name: bestStrapiName(user),
					email: user.email ?? emailLc,
					strapiJwt: jwt
				} as { id: string; name: string; email: string; strapiJwt: string };
			} catch (err) {
				const status = err instanceof StrapiAuthError ? err.status : 0;
				const detail = err instanceof StrapiAuthError ? err.detail : String(err).slice(0, 120);
				// יומן בלי אימייל וסיסמה — רק מה שנכשל; הלוג של Vercel נמחק מהר
				console.warn('[auth] credentials login failed', JSON.stringify({ status, detail }));
				// Strapi לא זמין/איטי/קרס: זו לא טעות של המשתמש
				if (status === 0 || status === 429 || status >= 500) throw new LoginUnavailable();
				// הסיסמה נכונה (Strapi בודק אותה קודם) אבל החשבון לא נכנס — אומרים למה
				if (/not confirmed/i.test(detail)) throw new LoginUnconfirmed();
				if (/blocked/i.test(detail)) throw new LoginBlocked();
				return null;
			}
		}
	}),
	// יוצאים לחירות (SSO) — זיהוי לפי העוגייה המשותפת gofreeil-auth
	Credentials({
		id: 'gofreeil-sso',
		name: 'יוצאים לחירות',
		credentials: {},
		async authorize(_credentials, request) {
			const jwt = readCookie(request?.headers?.get('cookie'), 'gofreeil-auth');
			if (!jwt) return null;
			const me = await getStrapiMe(jwt);
			if (!me?.email) return null;
			return {
				id: String(me.id),
				name: bestStrapiName(me),
				email: me.email,
				strapiJwt: jwt
			} as { id: string; name: string; email: string; strapiJwt: string };
		}
	})
];

/**
 * אילו ספקי OAuth באמת רשומים. דף ההתחברות קורא מכאן כדי לא להציג כפתור
 * לספק שלא הוגדר — לחיצה עליו הייתה מחזירה את המשתמש עם שגיאה סתומה.
 */
export const oauthEnabled = {
	google: Boolean(AUTH_GOOGLE_ID && AUTH_GOOGLE_SECRET),
	facebook: Boolean(AUTH_FACEBOOK_ID && AUTH_FACEBOOK_SECRET)
};

if (oauthEnabled.google) {
	providers.unshift(Google({ clientId: AUTH_GOOGLE_ID, clientSecret: AUTH_GOOGLE_SECRET }) as never);
}
if (oauthEnabled.facebook) {
	providers.unshift(Facebook({ clientId: AUTH_FACEBOOK_ID, clientSecret: AUTH_FACEBOOK_SECRET }) as never);
}

/**
 * הסשן מתוך טוקן ה-JWT של Auth.js (ה-callback `session` שלמטה). מיוצא כדי ש"צפה כגולש מחובר"
 * (viewAsAuth.ts) יבנה את הסשן של חשבון הדוגמה באותה פונקציה בדיוק.
 */
export function sessionFromToken(session: Session, token: JWT): Session {
	if (token.dbUserId) session.user.id = token.dbUserId as string;
	if (token.email) session.user.email = token.email as string;
	// שם תצוגה נקי — לעולם לא מזהה־מכונה כמו google_1164… (מנקה גם עוגיות ישנות)
	session.user.name = friendlyName(
		token.name as string | undefined,
		token.email as string | undefined
	);
	if (token.provider) (session.user as { provider?: string }).provider = token.provider as string;
	if (token.strapiJwt) (session.user as { strapiJwt?: string }).strapiJwt = token.strapiJwt as string;
	return session;
}

export const { handle, signIn, signOut } = !AUTH_SECRET
	? (() => {
			console.warn('[auth] AUTH_SECRET missing - auth disabled (no-op fallback)');
			return { handle: noOpHandle, signIn: noOpAction, signOut: noOpAction };
		})()
	: SvelteKitAuth({
			secret: AUTH_SECRET,
			session: { maxAge: 365 * 24 * 60 * 60, updateAge: 24 * 60 * 60 },
			cookies: {
				sessionToken: {
					options: { httpOnly: true, sameSite: 'lax', path: '/', secure: true, maxAge: 365 * 24 * 60 * 60 }
				}
			},
			providers,
			callbacks: {
				async signIn({ user, account }) {
					if (!account || !user) return false;
					// credentials / SSO — ה-JWT כבר קיים על ה-user
					if (account.provider === 'credentials' || account.provider === 'gofreeil-sso') {
						return true;
					}
					// OAuth — משיג JWT של ה-Strapi המשותף
					const tempId = `${account.provider}_${account.providerAccountId}`;
					const jwt = await getOrCreateStrapiJwt(user.email, tempId, AUTH_SECRET);
					if (jwt) (user as { strapiJwt?: string }).strapiJwt = jwt;
					return true;
				},
				async jwt({ token, user, account }) {
					if (user && account) {
						token.provider = account.provider;
						if (user.email) token.email = user.email;
						if (user.name) token.name = user.name;
						token.dbUserId = user.id;
					}
					if (user && (user as { strapiJwt?: string }).strapiJwt) {
						token.strapiJwt = (user as { strapiJwt?: string }).strapiJwt;
					}
					// תמונת הפרופיל לאווטאר בהדר — מ-avatar_url שב-Strapi המשותף (גם בכניסת SSO/סיסמה)
					await syncAvatar(token, token.strapiJwt, getStrapiMe);
					return token;
				},
				session({ session, token }) {
					return sessionFromToken(session, token);
				}
			},
			pages: { signIn: '/login', error: '/login' },
			trustHost: true
		});
