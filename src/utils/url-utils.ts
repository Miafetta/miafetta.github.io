import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

export function pathsEqual(path1: string, path2: string) {
	const normalizedPath1 = path1.replace(/^\/|\/$/g, "").toLowerCase();
	const normalizedPath2 = path2.replace(/^\/|\/$/g, "").toLowerCase();
	return normalizedPath1 === normalizedPath2;
}

function joinUrl(...parts: string[]): string {
	const joined = parts.join("/");
	return joined.replace(/\/+/g, "/");
}

export function getPostUrlBySlug(slug: string): string {
	return url(`/posts/${slug}/`);
}

export function getTagUrl(tag: string): string {
	if (!tag.trim()) return url("/archive/");
	return url(`/archive/#tag=${encodeURIComponent(tag.trim())}`);
}

export function getCategoryUrl(category: string | null): string {
	if (
		!category ||
		category.trim() === "" ||
		category.trim().toLowerCase() === i18n(I18nKey.uncategorized).toLowerCase()
	)
		return url("/archive/#uncategorized=true");
	return url(`/archive/#category=${encodeURIComponent(category.trim())}`);
}

export function getDir(path: string): string {
	const lastSlashIndex = path.lastIndexOf("/");
	if (lastSlashIndex < 0) {
		return "/";
	}
	return path.substring(0, lastSlashIndex + 1);
}

export function getPostContentBasePath(entry: {
	id: string;
	filePath?: string;
}): string {
	const filePath = entry.filePath?.replace(/\\/g, "/");
	if (filePath) {
		const srcContentIndex = filePath.lastIndexOf("src/content/posts/");
		if (srcContentIndex >= 0) {
			return getDir(filePath.slice(srcContentIndex + "src/".length));
		}

		const contentIndex = filePath.lastIndexOf("content/posts/");
		if (contentIndex >= 0) {
			return getDir(filePath.slice(contentIndex));
		}
	}

	return getDir(`content/posts/${entry.id}/index.md`);
}

export function url(path: string) {
	return joinUrl("", import.meta.env.BASE_URL, path);
}

export function buildCanonicalUrl(
	pathnameOrUrl: string | URL,
	site: URL,
): string {
	const resolved = new URL(pathnameOrUrl, site);
	let pathname = resolved.pathname
		.replace(/\/index\.html$/i, "/")
		.replace(/\/{2,}/g, "/");
	if (!pathname.endsWith("/")) {
		pathname = `${pathname}/`;
	}
	return new URL(pathname, site).href;
}
