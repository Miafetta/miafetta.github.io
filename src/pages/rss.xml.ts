import { getImage } from "astro:assets";
import { render } from "astro:content";
import path from "node:path";
import rss from "@astrojs/rss";
import { getSortedPosts } from "@utils/content-utils";
import { getPostContentBasePath, url } from "@utils/url-utils";
import type { APIContext, ImageMetadata } from "astro";
import MarkdownIt from "markdown-it";
import sanitizeHtml from "sanitize-html";
import { siteConfig } from "@/config";
import I18nKey from "@/i18n/i18nKey";
import { i18n } from "@/i18n/translation";

// Author HTML (download links and captions) goes through the same final
// sanitizeHtml allowlist as Markdown. Never transform literal code tokens.
const parser = new MarkdownIt({ html: true });
parser.renderer.rules.text = (tokens, index) =>
	parser.utils.escapeHtml(tokens[index].content.replace(/\$\\to\$/g, "→"));

const postImages = import.meta.glob<ImageMetadata>(
	"../content/posts/**/*.{avif,gif,jpeg,jpg,png,svg,webp}",
	{ import: "default" },
);

function stripInvalidXmlChars(str: string): string {
	return str.replace(
		// biome-ignore lint/suspicious/noControlCharactersInRegex: https://www.w3.org/TR/xml/#charsets
		/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\uFDD0-\uFDEF\uFFFE\uFFFF]/g,
		"",
	);
}

function normalizeMarkdownForRss(markdown: string): string {
	return (
		markdown
			// Convert ::github{repo="owner/repo"} leaf directives to standard Markdown links
			.replace(
				/::github\{repo=["']?([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)["']?\}/g,
				"[GitHub: $1](https://github.com/$1)",
			)
			// Convert GitHub-style admonition markers inside blockquotes
			.replace(
				/^(>\s*)\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/gim,
				(_, prefix: string, kind: string) =>
					`${prefix}**${kind.toUpperCase()}**`,
			)
			// Convert container directives :::note[Optional title] ... ::: into blockquotes
			.replace(
				/^:::(note|tip|important|warning|caution)(?:\[([^\]]*)\])?\r?\n([\s\S]*?)^:::\s*$/gim,
				(_, kind: string, label: string | undefined, body: string) => {
					const heading = label?.trim() || kind.toUpperCase();
					const quotedLines = body
						.trimEnd()
						.split(/\r?\n/)
						.map((line) => (line ? `> ${line}` : ">"));
					return `> **${heading}**\n>\n${quotedLines.join("\n")}`;
				},
			)
	);
}

async function resolveRelativeAssetUrl(
	rawSrc: string,
	basePath: string,
	postUrl: URL,
): Promise<string> {
	const src = rawSrc.trim();
	if (
		!src ||
		src.startsWith("http://") ||
		src.startsWith("https://") ||
		src.startsWith("data:") ||
		src.startsWith("mailto:")
	) {
		return src;
	}
	if (src.startsWith("/") || src.startsWith("#")) {
		return new URL(src, postUrl).href;
	}

	let decoded = src;
	try {
		decoded = decodeURIComponent(src);
	} catch {
		// Keep original path if percent-encoding is malformed
	}

	const normalizedKey = path
		.normalize(path.join("../", basePath, decoded))
		.replace(/\\/g, "/");
	const loader = postImages[normalizedKey];
	if (loader) {
		const image = await loader();
		const optimized = await getImage({ src: image });
		return new URL(optimized.src, postUrl).href;
	}

	return new URL(src, postUrl).href;
}

async function rewriteHtmlUrls(
	html: string,
	basePath: string,
	postUrl: URL,
): Promise<string> {
	const matches = Array.from(
		html.matchAll(/(<(?:img|a)\b[^>]*?\b(?:src|href)=["'])([^"']+)(["'])/gi),
	);
	if (matches.length === 0) return html;

	let result = "";
	let lastIndex = 0;

	for (const match of matches) {
		const index = match.index ?? 0;
		const [fullMatch, prefix, rawValue, suffix] = match;
		result += html.slice(lastIndex, index);
		const resolved = await resolveRelativeAssetUrl(rawValue, basePath, postUrl);
		result += `${prefix}${resolved}${suffix}`;
		lastIndex = index + fullMatch.length;
	}

	result += html.slice(lastIndex);
	return result;
}

function buildExcerptFallback(rawExcerpt: unknown): string {
	if (typeof rawExcerpt !== "string") return "";
	const normalized = rawExcerpt.replace(/\s+/g, " ").trim();
	const chars = Array.from(normalized);
	return chars.length > 155
		? `${chars.slice(0, 155).join("").trimEnd()}…`
		: normalized;
}

export async function GET(context: APIContext) {
	const blog = await getSortedPosts();
	const site = context.site ?? new URL("https://blog.miafetta.cafe");

	const items = await Promise.all(
		blog.map(async (post) => {
			const content =
				typeof post.body === "string" ? post.body : String(post.body || "");
			const cleanedContent = normalizeMarkdownForRss(
				stripInvalidXmlChars(content),
			);
			const renderedHtml = parser.render(cleanedContent);
			const link = url(`/posts/${post.id}/`);
			const rewrittenHtml = await rewriteHtmlUrls(
				renderedHtml,
				getPostContentBasePath(post),
				new URL(link, site),
			);
			const { remarkPluginFrontmatter } = await render(post);
			const description =
				post.data.description?.trim() ||
				buildExcerptFallback(remarkPluginFrontmatter.excerpt) ||
				post.data.title;
			const categories = [
				...(post.data.category?.trim() ? [post.data.category.trim()] : []),
				...post.data.tags.map((tag) => tag.trim()).filter(Boolean),
			];

			return {
				title: post.data.title,
				pubDate: post.data.published,
				description,
				link,
				...(categories.length > 0 ? { categories } : {}),
				content: sanitizeHtml(rewrittenHtml, {
					allowedTags: sanitizeHtml.defaults.allowedTags.concat(["img"]),
					allowedAttributes: {
						...sanitizeHtml.defaults.allowedAttributes,
						a: ["href", "title", "download"],
						img: ["src", "alt", "title", "width", "height"],
					},
				}),
			};
		}),
	);

	return rss({
		title: siteConfig.title,
		description: siteConfig.subtitle || i18n(I18nKey.noDescription),
		site,
		items,
		customData: `<language>${siteConfig.lang.replace("_", "-")}</language>`,
	});
}
