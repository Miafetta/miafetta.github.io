<script lang="ts">
import InlineIcon from "@components/misc/InlineIcon.svelte";
import { onDestroy, tick } from "svelte";
import type { SearchResult } from "@/global";

interface Props {
	searchLabel: string;
	searchingLabel: string;
	noResultsLabel: string;
	searchErrorLabel: string;
	pagefindScriptUrl: string;
	homeUrl: string;
}

const MAX_RESULTS = 10;
const DEBOUNCE_MS = 150;

let {
	searchLabel,
	searchingLabel,
	noResultsLabel,
	searchErrorLabel,
	pagefindScriptUrl,
	homeUrl,
}: Props = $props();

let keyword = $state("");
let panelOpen = $state(false);
let message = $state("");
let result = $state<SearchResult[]>([]);
let latestSearch = 0;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let pagefindPromise: Promise<typeof window.pagefind | null> | null = null;

const getFakeResults = (): SearchResult[] => [
	{
		url: homeUrl,
		meta: {
			title: "This Is a Fake Search Result",
		},
		excerpt:
			"Because the search cannot work in the <mark>dev</mark> environment.",
	},
	{
		url: homeUrl,
		meta: {
			title: "If You Want to Test the Search",
		},
		excerpt: "Try running <mark>pnpm build && pnpm preview</mark> instead.",
	},
];

const ensurePagefind = (): Promise<typeof window.pagefind | null> => {
	if (import.meta.env.DEV) {
		return Promise.resolve(null);
	}
	if (window.pagefind && typeof window.pagefind.search === "function") {
		return Promise.resolve(window.pagefind);
	}
	if (!pagefindPromise) {
		pagefindPromise = import(/* @vite-ignore */ pagefindScriptUrl)
			.then(async (pagefind) => {
				await pagefind.options({ excerptLength: 20 });
				window.pagefind = pagefind;
				return pagefind;
			})
			.catch((error) => {
				console.error("Failed to load Pagefind:", error);
				pagefindPromise = null;
				return null;
			});
	}
	return pagefindPromise;
};

const cancelSearch = () => {
	clearTimeout(debounceTimer);
	latestSearch++;
};

const closePanel = () => {
	panelOpen = false;
	cancelSearch();
};

const dismissOutside = (event: Event) => {
	// WebKit may focus the body between pressing and releasing a result link.
	if (event.type === "focusin" && event.target === document.body) return;
	if (
		panelOpen &&
		event.target instanceof Element &&
		!event.target.closest("#search-panel, #search-bar, #search-switch")
	) {
		closePanel();
	}
};

const handleKeydown = (event: KeyboardEvent) => {
	if (!panelOpen || event.isComposing || event.keyCode === 229) return;
	const target = event.target;
	if (
		!(target instanceof HTMLElement) ||
		!target.closest("#search-bar, #search-panel")
	)
		return;
	if (event.key === "Escape") {
		if (
			document.getElementById("search-panel")?.contains(document.activeElement)
		) {
			const trigger = document.querySelector<HTMLElement>("#search-switch");
			if (trigger?.offsetWidth) trigger.focus();
			else
				document.querySelector<HTMLInputElement>("#search-bar input")?.focus();
		}
		closePanel();
		return;
	}
	if (event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
	if (!["ArrowUp", "ArrowDown", "Enter"].includes(event.key)) return;
	const links = Array.from(
		document.querySelectorAll<HTMLAnchorElement>("#search-panel a[href]"),
	);
	if (!links.length) return;
	const index =
		target instanceof HTMLAnchorElement ? links.indexOf(target) : -1;
	if (event.key === "Enter") {
		// A focused link already handles Enter natively.
		if (target instanceof HTMLInputElement) {
			event.preventDefault();
			links[0].click();
		}
		return;
	}
	event.preventDefault();
	if (event.key === "ArrowDown") {
		links[Math.min(index + 1, links.length - 1)].focus();
	} else if (index === 0) {
		const input = Array.from(
			document.querySelectorAll<HTMLInputElement>(
				"#search-bar input, #search-bar-inside input",
			),
		).find((element) => element.offsetWidth > 0);
		input?.focus();
	} else {
		links[index < 0 ? links.length - 1 : index - 1].focus();
	}
};

const executeSearch = async (query: string, searchId: number) => {
	try {
		if (import.meta.env.DEV) {
			result = getFakeResults();
			message = "";
			return;
		}

		const pagefind = await ensurePagefind();
		if (searchId !== latestSearch) return;
		if (!pagefind) {
			message = searchErrorLabel;
			return;
		}
		const response = await pagefind.search(query);
		if (searchId !== latestSearch) return;
		const matches = await Promise.all(
			response.results.slice(0, MAX_RESULTS).map((item) => item.data()),
		);
		if (searchId !== latestSearch) return;
		result = matches;
		message = matches.length ? "" : noResultsLabel;
	} catch (error) {
		if (searchId !== latestSearch) return;
		message = searchErrorLabel;
		console.error("Search error:", error);
	}
};

const scheduleSearch = (
	value: string,
	isDesktop: boolean,
	immediate = false,
): void => {
	cancelSearch();
	const query = value.trim();
	result = [];
	message = query ? searchingLabel : "";
	panelOpen = !isDesktop || Boolean(query);
	if (!query) return;

	const searchId = latestSearch;
	if (immediate) {
		void executeSearch(query, searchId);
	} else {
		debounceTimer = setTimeout(
			() => executeSearch(query, searchId),
			DEBOUNCE_MS,
		);
	}
};

const togglePanel = async () => {
	if (panelOpen) return closePanel();
	scheduleSearch(keyword, false, true);
	await tick();
	document
		.querySelector<HTMLInputElement>("#search-bar-inside input")
		?.focus({ preventScroll: true });
};

onDestroy(cancelSearch);
</script>

<svelte:document onclick={dismissOutside} onfocusin={dismissOutside} onkeydown={handleKeydown} />
<svelte:window onpopstate={closePanel} />

<!-- search bar for desktop view -->
<div id="search-bar" class="hidden lg:flex transition-all items-center h-11 mr-2 rounded-lg
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
">
    <InlineIcon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30" />
    <input aria-label={searchLabel} aria-controls="search-panel" placeholder={searchLabel} bind:value={keyword}
           onfocus={() => { void ensurePagefind(); if (!panelOpen) scheduleSearch(keyword, true, true); }}
           oninput={(event) => scheduleSearch(event.currentTarget.value, true)}
           class="transition-all pl-10 pr-3 text-sm bg-transparent outline-0
         h-full w-36 active:w-48 focus:w-48 xl:w-40 xl:active:w-60 xl:focus:w-60 text-black/50 dark:text-white/50"
    >
</div>

<!-- toggle btn for phone/tablet view -->
<button onclick={togglePanel} aria-label={searchLabel} aria-controls="search-panel" aria-expanded={panelOpen} id="search-switch"
        class="btn-plain scale-animation lg:!hidden rounded-lg w-11 h-11 active:scale-90">
    <InlineIcon icon="material-symbols:search" class="text-[1.25rem]" />
</button>

<!-- search panel -->
<div id="search-panel" inert={!panelOpen} class:float-panel-closed={!panelOpen} class="float-panel search-panel absolute md:w-[30rem]
top-20 left-4 md:left-[unset] right-4 shadow-2xl rounded-2xl p-2">

    <!-- search bar inside panel for phone/tablet -->
    <div id="search-bar-inside" class="flex relative lg:hidden transition-all items-center h-11 rounded-xl
      bg-black/[0.04] hover:bg-black/[0.06] focus-within:bg-black/[0.06]
      dark:bg-white/5 dark:hover:bg-white/10 dark:focus-within:bg-white/10
  ">
        <InlineIcon icon="material-symbols:search" class="absolute text-[1.25rem] pointer-events-none ml-3 transition my-auto text-black/30 dark:text-white/30" />
        <input aria-label={searchLabel} placeholder={searchLabel} bind:value={keyword}
               onfocus={() => { void ensurePagefind(); }}
               oninput={(event) => scheduleSearch(event.currentTarget.value, false)}
               class="pl-10 pr-3 absolute inset-0 w-full text-sm bg-transparent outline-0
               text-black/50 dark:text-white/50"
        >
    </div>

    <!-- search results -->
    <div role="status" class="text-sm text-muted empty:hidden px-3 py-3">{message}</div>
    {#each result as item (item.url)}
        <a href={item.url} onclick={closePanel}
           class="transition first-of-type:mt-2 lg:first-of-type:mt-0 group block
       rounded-xl text-lg px-3 py-2 hover:bg-[var(--btn-plain-bg-hover)] focus-visible:bg-[var(--btn-plain-bg-hover)] active:bg-[var(--btn-plain-bg-active)]">
            <div class="transition text-90 inline-flex font-bold group-hover:text-[var(--primary)]">
                {item.meta.title}<InlineIcon icon="fa6-solid:chevron-right" class="transition text-[0.75rem] translate-x-1 my-auto text-[var(--primary)]" />
            </div>
            <div class="transition text-sm text-50">
                {@html item.excerpt}
            </div>
        </a>
    {/each}
</div>

<style>
  input:focus {
    outline: 0;
  }
  .search-panel {
    max-height: calc(100vh - 100px);
    overflow-y: auto;
  }
</style>
