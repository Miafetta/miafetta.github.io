<script lang="ts">
import InlineIcon from "@components/misc/InlineIcon.svelte";
import { AUTO_MODE, DARK_MODE, LIGHT_MODE } from "@constants/constants.ts";
import {
	applyThemeToDocument,
	getStoredTheme,
	setTheme,
} from "@utils/setting-utils.ts";
import { onMount } from "svelte";
import type { LIGHT_DARK_MODE } from "@/types/config.ts";

interface Props {
	labels: {
		lightDarkMode: string;
		lightMode: string;
		darkMode: string;
		systemMode: string;
	};
}

const seq: LIGHT_DARK_MODE[] = [LIGHT_MODE, DARK_MODE, AUTO_MODE];
let { labels }: Props = $props();
let mode: LIGHT_DARK_MODE = $state(AUTO_MODE);
let panelOpen = $state(false);

onMount(() => {
	mode = getStoredTheme();
	const darkModePreference = window.matchMedia("(prefers-color-scheme: dark)");
	const changeThemeWhenSchemeChanged: Parameters<
		typeof darkModePreference.addEventListener<"change">
	>[1] = (_e) => {
		applyThemeToDocument(mode);
	};
	darkModePreference.addEventListener("change", changeThemeWhenSchemeChanged);
	return () => {
		darkModePreference.removeEventListener(
			"change",
			changeThemeWhenSchemeChanged,
		);
	};
});

function switchScheme(newMode: LIGHT_DARK_MODE) {
	mode = newMode;
	setTheme(newMode);
}

function toggleScheme() {
	let i = 0;
	for (; i < seq.length; i++) {
		if (seq[i] === mode) {
			break;
		}
	}
	switchScheme(seq[(i + 1) % seq.length]);
	showModes(true);
}

function showModes(explicit = false) {
	panelOpen =
		window.matchMedia("(min-width: 64rem)").matches &&
		(explicit ||
			!document.querySelector(
				":is(#search-panel, #display-setting):not([inert])",
			));
}

function dismissOutside(event: Event) {
	if (
		panelOpen &&
		event.target instanceof Element &&
		!event.target.closest("#scheme-switch, #light-dark-panel")
	) {
		panelOpen = false;
	}
}

function handleKeydown(event: KeyboardEvent) {
	if (event.key === "Escape" && panelOpen) {
		panelOpen = false;
		document.getElementById("scheme-switch")?.focus();
	}
}
</script>

<svelte:document onkeydown={handleKeydown} onfocusin={dismissOutside} oninput={dismissOutside} onclick={dismissOutside} />

<!-- z-50 make the panel higher than other float panels -->
<div class="relative z-50" role="group" onmouseleave={() => (panelOpen = false)}>
    <button aria-label={labels.lightDarkMode} aria-controls="light-dark-panel" aria-expanded={panelOpen} class="relative btn-plain scale-animation rounded-lg h-11 w-11 press-scale-90" id="scheme-switch" onclick={toggleScheme} onmouseenter={() => showModes()}>
        <div class="absolute" class:opacity-0={mode !== LIGHT_MODE}>
            <InlineIcon icon="material-symbols:wb-sunny-outline-rounded" class="text-[1.25rem]" />
        </div>
        <div class="absolute" class:opacity-0={mode !== DARK_MODE}>
            <InlineIcon icon="material-symbols:dark-mode-outline-rounded" class="text-[1.25rem]" />
        </div>
        <div class="absolute" class:opacity-0={mode !== AUTO_MODE}>
            <InlineIcon icon="material-symbols:radio-button-partial-outline" class="text-[1.25rem]" />
        </div>
    </button>

    <div id="light-dark-panel" inert={!panelOpen} class:float-panel-closed={!panelOpen} class="hidden lg:block absolute transition top-11 -right-2 pt-5">
        <div class="card-base float-panel p-2">
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium press-scale-95 mb-0.5"
                    class:current-theme-btn={mode === LIGHT_MODE}
                    onclick={() => switchScheme(LIGHT_MODE)}
            >
                <span class="flex items-center">
                    <InlineIcon icon="material-symbols:wb-sunny-outline-rounded" class="text-[1.25rem] mr-3" />
                    {labels.lightMode}
                </span>
            </button>
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium press-scale-95 mb-0.5"
                    class:current-theme-btn={mode === DARK_MODE}
                    onclick={() => switchScheme(DARK_MODE)}
            >
                <span class="flex items-center">
                    <InlineIcon icon="material-symbols:dark-mode-outline-rounded" class="text-[1.25rem] mr-3" />
                    {labels.darkMode}
                </span>
            </button>
            <button class="flex transition whitespace-nowrap items-center !justify-start w-full btn-plain scale-animation rounded-lg h-9 px-3 font-medium press-scale-95"
                    class:current-theme-btn={mode === AUTO_MODE}
                    onclick={() => switchScheme(AUTO_MODE)}
            >
                <span class="flex items-center">
                    <InlineIcon icon="material-symbols:radio-button-partial-outline" class="text-[1.25rem] mr-3" />
                    {labels.systemMode}
                </span>
            </button>
        </div>
    </div>
</div>
