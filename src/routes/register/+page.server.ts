import { redirect, fail } from '@sveltejs/kit';
import { strapiRegister, StrapiAuthError } from '$lib/server/strapiAuth';
import type { PageServerLoad, Actions } from './$types';
import { oauthEnabled } from '../../auth';
import { clampText } from '$lib/fieldLimits';

export const load: PageServerLoad = async ({ locals, url }) => {
	const session = await locals.auth();
	const redirectTo = url.searchParams.get('redirect') ?? '/';
	if (session?.user) throw redirect(302, redirectTo);
	// כפתור Google/Facebook מוצג רק אם הספק באמת מוגדר (מפתחות ב-env)
	return { redirectTo, oauth: oauthEnabled };
};

// username ב-Strapi: מינימום 3 תווים, ייחודי, ועמודת string (255). שם קצר
// ("דן") או שם שכבר תפוס ("יוסי כהן") הוחזרו בעבר כ"משתמש עם אימייל זה כבר קיים"
// — הודעה שגויה שהשאירה את המשתמש תקוע, כי האימייל בכלל היה פנוי.
const USERNAME_MIN = 3;
const NAME_MAX = 100;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PASSWORD_MIN = 6;
// bcrypt (Strapi) מסתכל על 72 הבייטים הראשונים בלבד; עברית היא 2 בייטים לתו
const PASSWORD_MAX_BYTES = 72;

/** username בטוח מהאימייל: אותיות/ספרות בלבד, לפחות 3 תווים */
function usernameFromEmail(email: string): string {
	const local = (email.split('@')[0] ?? '').replace(/[^a-zA-Z0-9_.-]/g, '');
	return local.length >= USERNAME_MIN ? local : `${local}user`.slice(0, 24);
}

/** סיומת מספרית "_48213": שם בצורת מזהה-מכונה, ולכן ההדר מציג את החלק שלפני ה-@ ולא אותה */
function machineSuffix(): string {
	return `_${Math.floor(10000 + Math.random() * 90000)}`;
}

/** מה Strapi אמר על ההרשמה שנכשלה (400): תפוס / קצר מדי / לא תקין */
function classify(detail: string): 'taken' | 'username' | 'email' | 'password' | 'other' {
	if (/already (?:taken|in use|exists?)|taken/i.test(detail)) return 'taken';
	if (/username/i.test(detail)) return 'username';
	if (/email/i.test(detail)) return 'email';
	if (/password/i.test(detail)) return 'password';
	return 'other';
}

// טיפוס אחד לכל הכשלים. עם fail(...) גולמי TypeScript מצמצם את ה-union לחבר
// הכי "קטן" (בלי field/taken) והעמוד לא רואה אותם ב-form
type RegisterFail = { name: string; email: string; error: string; field?: 'name' | 'email' | 'password'; taken?: boolean };
const bad = (status: number, data: RegisterFail) => fail(status, data);

export const actions: Actions = {
	default: async ({ request }) => {
		const form = await request.formData();
		const name = clampText(String(form.get('name') ?? '').trim(), NAME_MAX);
		const email = String(form.get('email') ?? '').trim().toLowerCase();
		const password = String(form.get('password') ?? '');
		// כל התשובות מחזירות גם את מה שהוקלד, כדי שהטופס לא יתרוקן אחרי כשל
		const keep = { name, email };

		if (!email || !password) {
			return bad(400, { ...keep, error: 'יש למלא אימייל וסיסמה', field: email ? 'password' : 'email' });
		}
		if (!EMAIL_RE.test(email) || email.length > 254) {
			return bad(400, { ...keep, error: 'כתובת האימייל לא נראית תקינה. בדקו שהקלדתם אותה נכון (למשל name@gmail.com).', field: 'email' });
		}
		if (password.length < PASSWORD_MIN) {
			return bad(400, { ...keep, error: `הסיסמה חייבת להכיל לפחות ${PASSWORD_MIN} תווים`, field: 'password' });
		}
		if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
			return bad(400, { ...keep, error: 'הסיסמה ארוכה מדי. בחרו סיסמה קצרה יותר (עד 72 תווים באנגלית, או כ-36 בעברית).', field: 'password' });
		}

		// שם מלא אם יש (3 תווים ומעלה), אחרת החלק שלפני ה-@
		const wanted = name.length >= USERNAME_MIN ? name : usernameFromEmail(email);

		const attempt = async (username: string) => {
			try {
				await strapiRegister(username, email, password);
				return null;
			} catch (err) {
				return err instanceof StrapiAuthError ? err : new StrapiAuthError(0, String(err).slice(0, 120));
			}
		};

		let err = await attempt(wanted);
		// "Email or Username are already taken" לא אומר מה תפוס. אם זה היה השם — ניסיון שני
		// עם שם המבוסס על האימייל + סיומת; אם גם הוא תפוס, האימייל באמת רשום.
		if (err && err.status === 400 && classify(err.detail) === 'taken') {
			err = await attempt(`${usernameFromEmail(email)}${machineSuffix()}`);
		}
		if (!err) return { success: true };

		// נרשם ביומן: מה Strapi אמר (בלי אימייל וסיסמה), כדי לא לנחש
		console.warn('[register] failed', JSON.stringify({ status: err.status, detail: err.detail, nameLen: name.length }));

		if (err.status === 400) {
			switch (classify(err.detail)) {
				case 'taken':
					return bad(409, {
						...keep,
						error: 'האימייל הזה כבר רשום אצלנו. התחברו עם הסיסמה שבחרתם אז, או אפסו אותה אם שכחתם.',
						taken: true
					});
				case 'username':
					return bad(400, { ...keep, error: 'השם שהוזן לא התקבל. נסו שם אחר, או השאירו את השדה ריק.', field: 'name' });
				case 'email':
					return bad(400, { ...keep, error: 'כתובת האימייל לא התקבלה. בדקו שהקלדתם אותה נכון.', field: 'email' });
				case 'password':
					return bad(400, { ...keep, error: 'הסיסמה לא התקבלה. נסו סיסמה אחרת (לפחות 6 תווים).', field: 'password' });
				default:
					return bad(400, { ...keep, error: 'ההרשמה לא התקבלה. בדקו את הפרטים ונסו שוב, ואם זה חוזר כתבו לנו בוואטסאפ.' });
			}
		}
		// Strapi לא ענה / קרס: זו לא טעות של המשתמש, והנתונים נשארים בטופס
		return bad(503, { ...keep, error: 'שרת ההרשמה לא זמין כרגע. הפרטים שלכם נשארו בטופס, נסו שוב בעוד רגע.' });
	}
};
