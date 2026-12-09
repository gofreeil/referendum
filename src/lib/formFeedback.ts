// ============================================================
// formFeedback.ts — טפסים שלא חוסמים בשקט ("לחצתי ולא קרה כלום").
//
// הבעיה: בועת האימות של הדפדפן (required / type=email) לא מוצגת בדפדפני-פנים
// של וואטסאפ וטלגרם, ושם נפתחים רוב הקישורים של הרשת. הלחיצה נבלעת לפני שהיא
// מגיעה אפילו ל-JavaScript שלנו, והמשתמש לא יודע מה חסר.
//
// הפתרון בכל טופס: `novalidate` עליו, ובדיקה משלנו (invalidFields) שמציגה ליד
// הכפתור איזה שדה ומה לעשות, גוללת אל ההודעה (revealFeedback) ומתמקדת בשדה.
// ============================================================

import { tick } from 'svelte';

export type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * השדות שלא עוברים את האימות המובנה של הדפדפן. לא `:invalid` לבד: הוא תופס
 * גם את ה-form וה-fieldset עצמם.
 */
export function invalidFields(form: HTMLFormElement | null | undefined): FormField[] {
	return [...(form?.querySelectorAll('input:invalid, select:invalid, textarea:invalid') ?? [])] as FormField[];
}

/** הסבר קצר בעברית לכל שדה בעייתי — איזה שדה ומה לעשות. labels: name → שם קצר */
export function describeInvalid(fields: FormField[], labels: Record<string, string>): string[] {
	const out = fields.map((el) => {
		const label = labels[el.name] ?? el.getAttribute('aria-label') ?? 'שדה חובה';
		const v = el.validity;
		if (v.valueMissing) return `חסר: ${label}`;
		if (v.typeMismatch) return `${label}: הכתובת לא נראית תקינה, בדקו שהקלדתם אותה נכון`;
		if (v.tooShort && 'minLength' in el) return `${label}: לפחות ${el.minLength} תווים`;
		return `${label}: הערך לא תקין`;
	});
	return [...new Set(out)];
}

/** גולל אל תיבת המשוב שליד הכפתור (בטווח הראייה), ואם ניתן שדה — מתמקד בו */
export async function revealFeedback(id: string, focusEl?: HTMLElement | null): Promise<void> {
	await tick();
	document.getElementById(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	focusEl?.focus({ preventScroll: true });
}
