import type { LayoutServerLoad } from './$types';
import { resolveRole } from '$lib/server/admin';

// חושף את הסשן (אם יש) לכל הדפים — כדי שההאדר יציג מצב מחובר/כפתור התחברות.
export const load: LayoutServerLoad = async ({ locals }) => {
	const session = await locals.auth();
	// מנהל/ת — קיצורי הניהול בתפריט המהיר ו"התחבר כ…". תצוגתי בלבד: כל מסך ניהול נשען על getAdminContext
	const isAdmin = session?.user ? !!(await resolveRole(session).catch(() => null)) : false;
	return {
		user: session?.user
			? {
					id: session.user.id,
					name: session.user.name ?? '',
					email: session.user.email ?? '',
					// תמונת הפרופיל; בלעדיה ההדר מציג את האות הראשונה
					image: session.user.image ?? ''
				}
			: null,
		isAdmin
	};
};
