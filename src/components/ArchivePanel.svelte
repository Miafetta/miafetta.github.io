<script lang="ts">
import type { PostForList as Post } from "@utils/content-utils";
import { flushSync, onMount } from "svelte";

interface Props {
	tags?: string[];
	categories?: string[];
	sortedPosts?: Post[];
	postUrlPrefix: string;
	labels: {
		postCount: string;
		postsCount: string;
	};
}

interface Group {
	year: number;
	posts: Post[];
}

let {
	tags = [],
	categories = [],
	sortedPosts = [],
	postUrlPrefix,
	labels,
}: Props = $props();

let selectedTags = $state<string[] | null>(null);
let selectedCategories = $state<string[] | null>(null);
let uncategorized = $state<string | null>(null);

function formatTag(tagList: string[]) {
	return tagList.map((t) => `#${t}`).join(" ");
}

function buildPostUrl(slug: string) {
	return `${postUrlPrefix}${slug}/`;
}

function buildGroups(
	posts: Post[],
	activeTags: string[],
	activeCategories: string[],
	showUncategorized: string | null,
): Group[] {
	let filteredPosts: Post[] = posts;

	if (activeTags.length > 0) {
		filteredPosts = filteredPosts.filter(
			(post) =>
				Array.isArray(post.data.tags) &&
				post.data.tags.some((tag) => activeTags.includes(tag)),
		);
	}

	if (activeCategories.length > 0) {
		filteredPosts = filteredPosts.filter(
			(post) =>
				post.data.category && activeCategories.includes(post.data.category),
		);
	}

	if (showUncategorized) {
		filteredPosts = filteredPosts.filter((post) => !post.data.category);
	}

	const grouped = filteredPosts.reduce(
		(acc, post) => {
			const year = post.data.published.slice(0, 4);
			if (!acc[year]) {
				acc[year] = [];
			}
			acc[year].push(post);
			return acc;
		},
		{} as Record<number, Post[]>,
	);

	return Object.keys(grouped).map((yearStr) => ({
		year: Number.parseInt(yearStr, 10),
		posts: grouped[Number.parseInt(yearStr, 10)],
	}));
}

const groups = $derived(
	buildGroups(
		sortedPosts,
		selectedTags ?? tags,
		selectedCategories ?? categories,
		uncategorized,
	).sort((a, b) => b.year - a.year),
);

function syncFilters() {
	// A regular fragment such as #swup-container must not clear a legacy filter.
	const filters = new URLSearchParams(location.hash.slice(1));
	const params = ["tag", "category", "uncategorized"].some((key) =>
		filters.has(key),
	)
		? filters
		: new URLSearchParams(location.search);
	selectedTags = params.getAll("tag");
	selectedCategories = params.getAll("category");
	uncategorized = params.get("uncategorized");
}

function restoreFilters() {
	// Commit the list and its scroll range before native history restoration.
	// Waiting for hashchange lets a shorter list clamp the previous offset.
	flushSync(syncFilters);
	void document.documentElement.scrollHeight;
}

onMount(() => {
	syncFilters();

	// Move keyboard focus without replacing a shareable filter with the skip anchor.
	const skip = document.querySelector('a[href="#swup-container"]');
	function skipToContent(event: Event) {
		const main = document.getElementById("swup-container");
		if (!main || !location.hash) return;
		event.preventDefault();
		main.focus({ preventScroll: true });
		main.scrollIntoView();
	}
	skip?.addEventListener("click", skipToContent);

	// Swup replaces the current history entry for same-page links without
	// firing hashchange. Give each filter its own entry, including "all posts".
	let unbind: (() => void) | undefined;
	function bindSwup() {
		unbind = window.swup.hooks.before("link:click", ({ from, to, scroll }) => {
			const hash = to.hash ?? "";
			if (to.url !== from.url || hash === location.hash) return;
			history.pushState(history.state, "", to.url + hash);
			syncFilters();
			// A shorter results list can cancel an in-flight scroll in WebKit.
			// Start after Svelte has updated the list and its scroll range.
			scroll.reset = false;
			requestAnimationFrame(() => {
				if (location.hash === hash)
					window.scrollTo({ top: 0, behavior: "auto" });
			});
		});
	}

	if (window.swup) bindSwup();
	else document.addEventListener("swup:enable", bindSwup, { once: true });
	return () => {
		skip?.removeEventListener("click", skipToContent);
		document.removeEventListener("swup:enable", bindSwup);
		unbind?.();
	};
});
</script>

<svelte:window onpopstate={restoreFilters} onhashchange={syncFilters} />

<div class="card-base px-8 py-6">
    {#each groups as group (group.year)}
        <div>
            <div class="flex flex-row w-full items-center h-[3.75rem]">
                <h2 class="w-[15%] min-w-16 md:w-[10%] transition text-2xl font-bold text-right text-75">
                    {group.year}
                </h2>
                <div class="w-[15%] md:w-[10%]">
                    <div
                            class="h-3 w-3 bg-none rounded-full outline outline-[var(--primary)] mx-auto
                  -outline-offset-[2px] z-50 outline-3"
                    ></div>
                </div>
                <div class="flex-1 transition text-left text-muted">
                    {group.posts.length} {group.posts.length === 1 ? labels.postCount : labels.postsCount}
                </div>
            </div>

            {#each group.posts as post (post.slug)}
                <a
                        href={buildPostUrl(post.slug)}
                        aria-label={post.data.title}
                        class="group btn-plain !block h-10 w-full rounded-lg hover:text-[initial]"
                >
                    <div class="flex flex-row justify-start items-center h-full">
                        <!-- date -->
                        <time datetime={post.data.published} class="w-[15%] min-w-16 md:w-[10%] transition text-sm text-right text-muted">
                            {post.data.published.slice(5)}
                        </time>

                        <!-- dot and line -->
                        <div class="w-[15%] md:w-[10%] relative dash-line h-full flex items-center">
                            <div
                                    class="transition-all mx-auto w-1 h-1 rounded group-hover:h-5
                       bg-[oklch(0.5_0.05_var(--hue))] group-hover:bg-[var(--primary)]
                       outline outline-4 z-50
                       outline-[var(--card-bg)]
                       group-hover:outline-[var(--btn-plain-bg-hover)]
                       group-active:outline-[var(--btn-plain-bg-active)]"
                            ></div>
                        </div>

                        <!-- post title -->
                        <div
                                class="min-w-0 flex-1 text-left font-bold
                     group-hover:translate-x-1 transition-all group-hover:text-[var(--primary)]
                     text-75 pr-2 md:pr-8 whitespace-nowrap overflow-ellipsis overflow-hidden"
                        >
                            {post.data.title}
                        </div>

                        <!-- tag list -->
                        <div
                                class="hidden md:block md:w-[15%] text-left text-sm transition
                     whitespace-nowrap overflow-ellipsis overflow-hidden text-muted"
                        >
                            {formatTag(post.data.tags)}
                        </div>
                    </div>
                </a>
            {/each}
        </div>
    {/each}
</div>
