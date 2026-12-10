import { AUTO_MODE, DARK_MODE, DEFAULT_THEME } from "@constants/constants.ts";
import { expressiveCodeConfig } from "@/config";
import { deferOffscreenPostContent } from "@/scripts/theme-defer";
import type { LIGHT_DARK_MODE } from "@/types/config";

let themeTransitionOuterFrame = 0;
let themeTransitionInnerFrame = 0;

function disableThemeTransitions(): void {
	const root = document.documentElement;
	root.classList.add("theme-switching");
	cancelAnimationFrame(themeTransitionOuterFrame);
	cancelAnimationFrame(themeTransitionInnerFrame);
	themeTransitionOuterFrame = requestAnimationFrame(() => {
		themeTransitionInnerFrame = requestAnimationFrame(() => {
			root.classList.remove("theme-switching");
		});
	});
}

export function getDefaultHue(): number {
	const fallback = "250";
	const configCarrier = document.getElementById("config-carrier");
	return Number.parseInt(configCarrier?.dataset.hue || fallback, 10);
}

export function getHue(): number {
	const stored = localStorage.getItem("hue");
	return stored ? Number.parseInt(stored, 10) : getDefaultHue();
}

export function setHue(hue: number, persist = true): void {
	if (persist) {
		localStorage.setItem("hue", String(hue));
	}
	const r = document.querySelector(":root") as HTMLElement;
	if (!r) {
		return;
	}
	const value = String(hue);
	if (r.style.getPropertyValue("--hue") === value) {
		return;
	}
	deferOffscreenPostContent();
	disableThemeTransitions();
	r.style.setProperty("--hue", value);
}

export function applyThemeToDocument(theme: LIGHT_DARK_MODE) {
	const root = document.documentElement;
	const shouldBeDark =
		theme === DARK_MODE ||
		(theme === AUTO_MODE &&
			window.matchMedia("(prefers-color-scheme: dark)").matches);

	if (root.classList.contains("dark") !== shouldBeDark) {
		deferOffscreenPostContent();
		disableThemeTransitions();
		root.classList.toggle("dark", shouldBeDark);
	}

	// Set the theme for Expressive Code only when needed to avoid invalidating code token styles.
	if (root.getAttribute("data-theme") !== expressiveCodeConfig.theme) {
		root.setAttribute("data-theme", expressiveCodeConfig.theme);
	}
}

export function setTheme(theme: LIGHT_DARK_MODE): void {
	localStorage.setItem("theme", theme);
	applyThemeToDocument(theme);
}

export function getStoredTheme(): LIGHT_DARK_MODE {
	return (localStorage.getItem("theme") as LIGHT_DARK_MODE) || DEFAULT_THEME;
}
