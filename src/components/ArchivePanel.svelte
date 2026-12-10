<script lang="ts">
import { onMount } from "svelte";

interface Post {
	slug: string;
	data: {
		title: string;
		tags: string[];
		category?: string | null;
		published: Date | string;
	};
}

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

function toDate(date: Date | string) {
	return date instanceof Date ? date : new Date(date);
}

function formatDate(date: Date | string) {
	const normalizedDate = toDate(date);
	const month = (normalizedDate.getMonth() + 1).toString().padStart(2, "0");
	const day = normalizedDate.getDate().toString().padStart(2, "0");
	return `${month}-${day}`;
}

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
			const year = toDate(post.data.published).getFullYear();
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

onMount(() => {
	const params = new URLSearchParams(window.location.search);
	selectedTags = params.has("tag") ? params.getAll("tag") : [];
	selectedCategories = params.has("category") ? params.getAll("category") : [];
	uncategorized = params.get("uncategorized");
});
</script>

<div class="card-base px-8 py-6">
    {#each groups as group (group.year)}
        <div>
            <div class="flex flex-row w-full items-center h-[3.75rem]">
                <h2 class="w-[15%] md:w-[10%] transition text-2xl font-bold text-right text-75">
                    {group.year}
                </h2>
                <div class="w-[15%] md:w-[10%]">
                    <div
                            class="h-3 w-3 bg-none rounded-full outline outline-[var(--primary)] mx-auto
                  -outline-offset-[2px] z-50 outline-3"
                    ></div>
                </div>
                <div class="w-[70%] md:w-[80%] transition text-left text-50">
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
                        <div class="w-[15%] md:w-[10%] transition text-sm text-right text-50">
                            {formatDate(post.data.published)}
                        </div>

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
                                class="w-[70%] md:max-w-[65%] md:w-[65%] text-left font-bold
                     group-hover:translate-x-1 transition-all group-hover:text-[var(--primary)]
                     text-75 pr-8 whitespace-nowrap overflow-ellipsis overflow-hidden"
                        >
                            {post.data.title}
                        </div>

                        <!-- tag list -->
                        <div
                                class="hidden md:block md:w-[15%] text-left text-sm transition
                     whitespace-nowrap overflow-ellipsis overflow-hidden text-30"
                        >
                            {formatTag(post.data.tags)}
                        </div>
                    </div>
                </a>
            {/each}
        </div>
    {/each}
</div>
