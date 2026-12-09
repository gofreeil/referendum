// ============================================================
// fieldLimits.ts — מתאימים קלט לאורך ולצורה שהמאגר מקבל, במקום לחסום.
//
// למה: עמודת string ב-Strapi מוגבלת ל-255 תווים (text ו-json — לא). ערך ארוך
// יותר לא נדחה בצורה מסודרת: מסד הנתונים נכשל ו-Strapi מחזיר 500 גנרי, והבקשה
// כולה לא נשמרת בגלל שדה אחד. (באינדקס: קישור וואטסאפ מודבק של 480 תווים הפיל
// הגשת עסק שלמה, והמשתמש לא ראה למה.) בעמוד הזה — כותרת/כפתור/רקע של פרסומת.
//
// הכלל: פרסומת שלמה חשובה משדה אחד, ולכן מתאימים ושומרים, ומחזירים את רשימת
// מה שהותאם — כדי שאפשר יהיה לרשום ביומן ולהודיע לאדמין שמאשר.
//
// הקובץ ללא תלות בשרת, ולכן משמש גם את הדפדפן (תיקון בזמן ההקלדה) וגם את ה-API.
// ============================================================

/** תקרת עמודת string ב-Strapi */
export const STRING_MAX = 255;
/** כתובת אתר: safeHttpUrl בקריאה חותך ל-400, ולכן ארוך מזה היה נשבר באמצע */
export const URL_MAX = 400;

/** חיתוך לאורך מותר בלי להשאיר חצי זוג-סרוגייט (אימוג'י) — מסד הנתונים דוחה אותו */
export function clampText(value: unknown, max = STRING_MAX): string {
	const s = String(value ?? '');
	if (s.length <= max) return s;
	let cut = s.slice(0, max);
	const last = cut.charCodeAt(cut.length - 1);
	if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
	return cut;
}

/**
 * מתאים את עמודות ה-string לאורך המותר. משנה את `cols` במקום.
 * @param labels מפתח העמודה → שמה בעברית (להודעה לאדמין וליומן)
 * @returns תוויות העמודות שנחתכו
 */
export function fitStringColumns(
	cols: Record<string, unknown>,
	labels: Record<string, string>
): string[] {
	const changed: string[] = [];
	for (const [key, label] of Object.entries(labels)) {
		const v = cols[key];
		if (typeof v !== 'string' || v.length <= STRING_MAX) continue;
		cols[key] = clampText(v);
		changed.push(`${label} (נחתך)`);
	}
	return changed;
}

// דומיין (עם או בלי www/נתיב), לזיהוי כתובת שהוקלדה בלי https://. הסיומת
// חייבת להתחיל באות — כך "3.5" ו-"192.168.1.1" לא הופכים לקישור.
const BARE_HOST =
	/^(?:www\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*(?::\d+)?(?:[/?#]\S*)?$/i;

/**
 * מתאים כתובת אתר שהוקלדה בידי אדם:
 *  • הודעה שלמה שהודבקה — מחלצים ממנה את הכתובת;
 *  • בלי https:// (my-site.co.il) — מוסיפים;
 *  • ארוכה מדי — בלי ?query ו-#hash; אם גם זה ארוך מדי, לא שומרים אותה.
 * מחזיר מחרוזת ריקה כשאין כאן כתובת שאפשר להציג כקישור (גם מי שיצא ממנה
 * `javascript:` וכד' — אותם כללים כמו safeHttpUrl בקריאה).
 */
export function normalizeUrl(raw: unknown, max = URL_MAX): string {
	const text = String(raw ?? '').trim();
	if (!text) return '';

	let url = text.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? '';
	if (!url) {
		const bare = text.split(/\s+/).find((t) => BARE_HOST.test(t.replace(/[.,;:!?)\]]+$/, '')));
		if (bare) url = `https://${bare}`;
	}
	url = url.replace(/[.,;:!?)\]]+$/, '');
	if (url.length > max) url = url.split(/[?#]/)[0];
	if (!url || url.length > max) return '';

	try {
		const u = new URL(url);
		if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
		if (u.username || u.password) return '';
		return url;
	} catch {
		return '';
	}
}
