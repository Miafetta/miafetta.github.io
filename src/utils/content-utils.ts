import { type CollectionEntry, getCollection } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { getCategoryUrl } from "@utils/url-utils.ts";
import { formatDateToYYYYMMDD } from "./date-utils";

// Retrieve posts and sort them by publication date (with deterministic tie-breaking)
async function getRawSortedPosts() {
	const allBlogPosts = await getCollection("posts", ({ data }) => {
		return import.meta.env.PROD ? data.draft !== true : true;
	});

	return [...allBlogPosts].sort((a, b) => {
		const diff =
			new Date(b.data.published).getTime() -
			new Date(a.data.published).getTime();
		if (diff !== 0) return diff;
		return a.id.localeCompare(b.id);
	});
}

export async function getSortedPosts(): Promise<CollectionEntry<"posts">[]> {
	const sorted = await getRawSortedPosts();

	return sorted.map((entry, index) => ({
		...entry,
		data: {
			...entry.data,
			nextSlug: index > 0 ? sorted[index - 1].id : "",
			nextTitle: index > 0 ? sorted[index - 1].data.title : "",
			prevSlug: index < sorted.length - 1 ? sorted[index + 1].id : "",
			prevTitle: index < sorted.length - 1 ? sorted[index + 1].data.title : "",
		},
	}));
}

export type PostForList = {
	slug: string;
	data: {
		title: string;
		tags: string[];
		category: string | null;
		published: string;
	};
};

export async function getSortedPostsList(): Promise<PostForList[]> {
	const sortedFullPosts = await getRawSortedPosts();

	return sortedFullPosts.map((post) => ({
		slug: post.id,
		data: {
			title: post.data.title,
			tags: post.data.tags,
			category: post.data.category,
			published: formatDateToYYYYMMDD(post.data.published),
		},
	}));
}

export type Tag = {
	name: string;
	count: number;
};

export async function getTagList(): Promise<Tag[]> {
	const allBlogPosts = await getCollection<"posts">("posts", ({ data }) => {
		return import.meta.env.PROD ? data.draft !== true : true;
	});

	const countMap: { [key: string]: number } = {};
	allBlogPosts.forEach((post: { data: { tags: string[] } }) => {
		post.data.tags.forEach((tag: string) => {
			if (!countMap[tag]) countMap[tag] = 0;
			countMap[tag]++;
		});
	});

	// sort tags
	const keys: string[] = Object.keys(countMap).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase());
	});

	return keys.map((key) => ({ name: key, count: countMap[key] }));
}

export type Category = {
	name: string;
	count: number;
	url: string;
};

export async function getCategoryList(): Promise<Category[]> {
	const allBlogPosts = await getCollection<"posts">("posts", ({ data }) => {
		return import.meta.env.PROD ? data.draft !== true : true;
	});
	const count: { [key: string]: number } = {};
	allBlogPosts.forEach((post: { data: { category: string | null } }) => {
		if (!post.data.category) {
			const ucKey = i18n(I18nKey.uncategorized);
			count[ucKey] = count[ucKey] ? count[ucKey] + 1 : 1;
			return;
		}

		const categoryName =
			typeof post.data.category === "string"
				? post.data.category.trim()
				: String(post.data.category).trim();

		count[categoryName] = count[categoryName] ? count[categoryName] + 1 : 1;
	});

	const lst = Object.keys(count).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase(), "zh-CN");
	});

	const ret: Category[] = [];
	for (const c of lst) {
		ret.push({
			name: c,
			count: count[c],
			url: getCategoryUrl(c),
		});
	}
	return ret;
}
