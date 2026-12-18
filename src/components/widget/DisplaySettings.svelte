<script lang="ts">
import InlineIcon from "@components/misc/InlineIcon.svelte";
import { getDefaultHue, getHue, setHue } from "@utils/setting-utils";
import { onMount } from "svelte";

interface Props {
	initialHue: number;
	labels: {
		themeColor: string;
		resetToDefault: string;
	};
}

let { initialHue, labels }: Props = $props();
let defaultHue = $state(250);
let hue = $state(250);
let mounted = $state(false);
let hueFrame = 0;

onMount(() => {
	defaultHue = getDefaultHue();
	hue = getHue();
	mounted = true;
	return () => {
		cancelAnimationFrame(hueFrame);
	};
});

function scheduleHuePreview(nextHue: number) {
	hue = nextHue;
	cancelAnimationFrame(hueFrame);
	hueFrame = requestAnimationFrame(() => {
		setHue(hue, false);
	});
}

function commitHue(nextHue: number) {
	hue = nextHue;
	cancelAnimationFrame(hueFrame);
	setHue(hue, true);
}

function resetHue() {
	commitHue(defaultHue);
}

const displayHue = $derived(mounted ? hue : initialHue);
const isDefaultHue = $derived(mounted ? hue === defaultHue : true);
</script>

<div id="display-setting" inert class="float-panel float-panel-closed absolute transition-all w-80 max-w-[calc(100vw-2rem)] right-4 px-4 py-4">
    <div class="flex flex-row gap-2 mb-3 items-center justify-between">
        <div class="flex gap-2 font-bold text-lg text-neutral-900 dark:text-neutral-100 transition relative ml-3
            before:w-1 before:h-4 before:rounded-md before:bg-[var(--primary)]
            before:absolute before:-left-3 before:top-[0.33rem]"
        >
            {labels.themeColor}
            <button aria-label={labels.resetToDefault} class="group inline-flex w-7 h-7 rounded-md"
                    disabled={isDefaultHue} class:opacity-0={isDefaultHue} class:pointer-events-none={isDefaultHue} onclick={resetHue}>
                <span class="btn-regular w-full h-full rounded-md group-hover:bg-[var(--btn-regular-bg-hover)] group-active:bg-[var(--btn-regular-bg-active)] group-active:scale-90 will-change-transform text-[var(--btn-content)]">
                    <InlineIcon icon="fa6-solid:arrow-rotate-left" class="text-[0.875rem]" />
                </span>
            </button>
        </div>
        <div class="flex gap-1">
            <div id="hueValue" class="transition bg-[var(--btn-regular-bg)] w-10 h-7 rounded-md flex justify-center
            font-bold text-sm items-center text-[var(--btn-content)]">
                {displayHue}
            </div>
        </div>
    </div>
    <div class="w-full h-6 px-1 bg-[oklch(0.80_0.10_0)] dark:bg-[oklch(0.70_0.10_0)] rounded select-none">
        <input aria-label={labels.themeColor} type="range" min="0" max="360" value={displayHue}
               oninput={(event) => scheduleHuePreview(Number(event.currentTarget.value))}
               onchange={(event) => commitHue(Number(event.currentTarget.value))}
               class="slider" id="colorSlider" step="5" style="width: 100%">
    </div>
</div>


<style>
	#display-setting input[type="range"] {
		-webkit-appearance: none;
		appearance: none;
		height: 1.5rem;
		background-image: var(--color-selection-bar);
		transition: background-image 0.15s ease-in-out;
	}

	#display-setting input[type="range"]::-webkit-slider-thumb {
		-webkit-appearance: none;
		height: 1rem;
		width: 0.5rem;
		border-radius: 0.125rem;
		background: rgba(255, 255, 255, 0.7);
		box-shadow: none;
	}

	#display-setting input[type="range"]::-webkit-slider-thumb:hover {
		background: rgba(255, 255, 255, 0.8);
	}

	#display-setting input[type="range"]::-webkit-slider-thumb:active {
		background: rgba(255, 255, 255, 0.6);
	}

	#display-setting input[type="range"]::-moz-range-thumb {
		height: 1rem;
		width: 0.5rem;
		border-radius: 0.125rem;
		border-width: 0;
		background: rgba(255, 255, 255, 0.7);
		box-shadow: none;
	}

	#display-setting input[type="range"]::-moz-range-thumb:hover {
		background: rgba(255, 255, 255, 0.8);
	}

	#display-setting input[type="range"]::-moz-range-thumb:active {
		background: rgba(255, 255, 255, 0.6);
	}
</style>
