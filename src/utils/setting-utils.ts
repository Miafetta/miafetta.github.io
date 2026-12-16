import {
	AUTO_MODE,
	DARK_MODE,
	DEFAULT_THEME,
	LIGHT_MODE,
} from "@constants/constants.ts";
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

function readSetting(key: string) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function saveSetting(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
	} catch {
		// Changes still apply to the current document without persistence.
	}
}

export function getDefaultHue(): number {
	const fallback = "250";
	const configCarrier = document.getElementById("config-carrier");
	return Number.parseInt(configCarrier?.dataset.hue || fallback, 10);
}

export function getHue(): number {
	const stored = readSetting("hue");
	const hue = Number(stored);
	return stored && hue >= 0 && hue <= 360 ? hue : getDefaultHue();
}

export function setHue(hue: number, persist = true): void {
	if (persist) {
		saveSetting("hue", String(hue));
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
	saveSetting("theme", theme);
	applyThemeToDocument(theme);
}

export function getStoredTheme(): LIGHT_DARK_MODE {
	const theme = readSetting("theme");
	return theme === LIGHT_MODE || theme === DARK_MODE || theme === AUTO_MODE
		? theme
		: DEFAULT_THEME;
}
