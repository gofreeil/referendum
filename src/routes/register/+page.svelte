<script lang="ts">
	import PasswordInput from '$lib/components/PasswordInput.svelte';
	import { signIn } from '@auth/sveltekit/client';
	import { enhance } from '$app/forms';
	import { invalidFields, describeInvalid, revealFeedback } from '$lib/formFeedback';

	let { data, form } = $props();

	let name = $state('');
	let email = $state('');
	let password = $state('');
	let loading = $state(false);
	let oauthLoading = $state<'google' | 'facebook' | null>(null);
	let formEl = $state<HTMLFormElement | null>(null);
	/** מה חסר/לא תקין לפי בדיקת הדפדפן שלנו (בלי בועת הדפדפן, שלא מוצגת בוואטסאפ/טלגרם) */
	let problems = $state<string[]>([]);
	/** תקלת רשת, או: החשבון נוצר אבל הכניסה האוטומטית נכשלה */
	let notice = $state('');
	let created = $state(false);

	const LABELS: Record<string, string> = { email: 'אימייל', password: 'סיסמה' };

	// אחרי כשל בשרת השרת מחזיר מה שהוקלד — כך שגם בלי JavaScript הטופס לא מתרוקן
	// svelte-ignore state_referenced_locally
	if (form?.email) email = form.email;
	// svelte-ignore state_referenced_locally
	if (form?.name) name = form.name;

	const loginHref = $derived(
		`/login?redirect=${encodeURIComponent(data.redirectTo || '/')}${email.trim() ? `&email=${encodeURIComponent(email.trim())}` : ''}`
	);
	const forgotHref = $derived(
		email.includes('@') ? `/forgot-password?email=${encodeURIComponent(email.trim())}` : '/forgot-password'
	);

	/** נכנסים אוטומטית אחרי הרשמה. מחזיר false אם לא הצלחנו (הטופס נשאר, והמשתמש מקבל הסבר) */
	async function autoLogin(): Promise<boolean> {
		// welcome=new מפעיל את מסך "ברוכים המצטרפים" עם רשת האתרים.
		const cbUrl = new URL(data.redirectTo || '/', window.location.origin);
		cbUrl.searchParams.set('welcome', 'new');
		const dest = `${cbUrl.pathname}${cbUrl.search}${cbUrl.hash}`;
		try {
			const res = await signIn('credentials', {
				email: email.trim().toLowerCase(),
				password,
				redirect: false,
				callbackUrl: dest
			});
			if (!res?.error) {
				window.location.href = dest;
				return true;
			}
		} catch {
			/* תקלת רשת - נופלים להודעה למטה */
		}
		return false;
	}

	// ב-Auth.js signIn('google') הוא גם הרשמה וגם התחברות — אין צורך בנתיב שרת נפרד.
	// welcome=new מפעיל את מסך "ברוכים המצטרפים", בדיוק כמו בהרשמה עם אימייל.
	function oauth(provider: 'google' | 'facebook') {
		oauthLoading = provider;
		const cbUrl = new URL(data.redirectTo || '/', window.location.origin);
		cbUrl.searchParams.set('welcome', 'new');
		signIn(provider, { callbackUrl: `${cbUrl.pathname}${cbUrl.search}${cbUrl.hash}` });
	}
</script>

<svelte:head><title>הרשמה | משאלי העם | יוצאים לחירות</title></svelte:head>

<div class="min-h-[80vh] flex items-center justify-center px-4 py-12" dir="rtl">
	<div class="w-full max-w-md rounded-3xl border border-white/10 bg-[#0f172a] p-8 shadow-2xl">
		<div class="mb-6 text-center">
			<div class="mb-3 text-4xl">🕊️</div>
			<h1 class="text-2xl font-black text-white">הרשמה</h1>
			<p class="mt-1 text-sm text-gray-400">הצטרפו למערכת המאוחדת של יוצאים לחירות</p>
		</div>

		<!-- novalidate + בדיקה שלנו: בדפדפני-פנים של וואטסאפ/טלגרם בועת ה-required לא מוצגת,
		     והלחיצה נראית כאילו לא עשתה כלום. ההודעה יושבת ליד הכפתור (register-feedback). -->
		<form
			method="POST"
			novalidate
			bind:this={formEl}
			use:enhance={({ cancel }) => {
				const bad = invalidFields(formEl);
				if (bad.length) {
					problems = describeInvalid(bad, LABELS);
					notice = '';
					revealFeedback('register-feedback', bad[0]);
					return cancel();
				}
				problems = [];
				notice = '';
				created = false;
				loading = true;
				return async ({ result, update }) => {
					let navigating = false;
					try {
						if (result.type === 'success') {
							// נרשם ב-Strapi המשותף — מתחברים אוטומטית.
							navigating = await autoLogin();
							if (!navigating) {
								created = true;
								notice = 'החשבון נוצר! אבל הכניסה האוטומטית לא הצליחה. היכנסו עם האימייל והסיסמה שבחרתם עכשיו.';
								await revealFeedback('register-feedback');
							}
							return;
						}
						// תקלת רשת / שרת שלא ענה: update() היה מרנדר דף שגיאה ומוחק את הטופס
						if (result.type === 'error') {
							notice = 'ההרשמה לא הגיעה לשרת (תקלת רשת). מה שהקלדתם נשאר בטופס — בדקו את החיבור ונסו שוב.';
							await revealFeedback('register-feedback');
							return;
						}
						// כשל: משאירים את מה שהוקלד (reset ברירת-המחדל היה מרוקן את התיבות) ומראים למה
						await update({ reset: false });
						await revealFeedback('register-feedback');
					} finally {
						// בכניסה מוצלחת הדף עובר הלאה — הכפתור נשאר נעול עד אז
						if (!navigating) loading = false;
					}
				};
			}}
			class="space-y-4"
		>
			<input name="name" bind:value={name} placeholder="שם מלא" autocomplete="name" maxlength="100"
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none" />
			<input name="email" type="email" required bind:value={email} placeholder="אימייל" autocomplete="email" inputmode="email" maxlength="254" autocapitalize="none" spellcheck="false"
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none" />
			<PasswordInput name="password" required minlength={6} maxlength={72} bind:value={password} placeholder="סיסמה (לפחות 6 תווים)" autocomplete="new-password"
				class="w-full rounded-xl border border-white/10 bg-[#1e293b] px-4 py-3 text-white placeholder-gray-500 focus:border-purple-500 focus:outline-none" />

			<!-- המשוב ליד הכפתור ובטווח הראייה (גוללים אליו) — לא בראש הכרטיס -->
			{#if problems.length || notice || form?.error}
				<div id="register-feedback" role="alert" class="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
					{#if problems.length}
						<p class="font-bold">צריך להשלים לפני ההרשמה:</p>
						<ul class="mt-1 list-inside list-disc">
							{#each problems as p (p)}<li>{p}</li>{/each}
						</ul>
					{:else if notice}
						<p>{notice}</p>
					{:else if form?.error}
						<p>{form.error}</p>
					{/if}
					{#if created || (!problems.length && !notice && form?.taken)}
						<div class="mt-3 flex flex-wrap gap-2">
							<a href={loginHref} class="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-purple-500">התחברות</a>
							{#if form?.taken}
								<a href={forgotHref} class="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold text-gray-200 hover:bg-white/10">שכחתי סיסמה</a>
							{/if}
						</div>
					{/if}
				</div>
			{/if}

			<button type="submit" disabled={loading}
				class="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-purple-600 px-4 py-3.5 font-bold text-white transition hover:from-blue-500 hover:to-purple-500 disabled:opacity-60">
				{loading ? 'נרשם...' : 'הרשמה'}
			</button>
		</form>

		<div class="my-5 flex items-center gap-3">
			<div class="h-px flex-1 bg-white/10"></div>
			<span class="text-xs text-gray-500">או</span>
			<div class="h-px flex-1 bg-white/10"></div>
		</div>

		{#if data.oauth?.google}
		<button
			type="button"
			onclick={() => oauth('google')}
			disabled={loading || oauthLoading !== null}
			class="mb-3 flex w-full items-center justify-center gap-3 rounded-2xl bg-white px-4 py-3 font-bold text-gray-900 transition hover:bg-gray-50 disabled:opacity-60"
		>
			<svg class="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
				<path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
				<path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
				<path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
				<path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
			</svg>
			המשך עם Google
		</button>
		{/if}
		{#if data.oauth?.facebook}
		<button
			type="button"
			onclick={() => oauth('facebook')}
			disabled={loading || oauthLoading !== null}
			class="flex w-full items-center justify-center gap-3 rounded-2xl bg-[#1877F2] px-4 py-3 font-bold text-white transition hover:bg-[#166FE5] disabled:opacity-60"
		>
			<svg class="h-5 w-5" fill="white" viewBox="0 0 24 24" aria-hidden="true">
				<path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
			</svg>
			המשך עם Facebook
		</button>
		{/if}

		<p class="mt-6 text-center text-sm text-gray-400">
			כבר יש לכם חשבון?
			<a href="/login?redirect={encodeURIComponent(data.redirectTo || '/')}" class="font-bold text-purple-400 hover:text-purple-300">התחברות</a>
		</p>
	</div>
</div>
