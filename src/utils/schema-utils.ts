import { navBarConfig, profileConfig, siteConfig } from "@/config";
import { buildCanonicalUrl, url } from "./url-utils";

export const AUTHOR_REAL_NAME = "Kerui Shen";
export const AUTHOR_ZH_NAME = "沈可瑞";

export function getSiteUrl(site: URL): string {
	return buildCanonicalUrl("/", site);
}

export function getWebsiteSchemaId(site: URL): string {
	return `${getSiteUrl(site)}#website`;
}

export function getMeUrl(site: URL): string {
	return buildCanonicalUrl(url("/me/"), site);
}

export function getAuthorSchemaId(site: URL): string {
	return `${getMeUrl(site)}#person`;
}

export function getAuthorSameAs(): string[] {
	const urls = new Set<string>();
	for (const link of navBarConfig.links) {
		if (
			typeof link !== "number" &&
			link.external &&
			link.name.toLowerCase() === "github" &&
			/^https?:\/\//i.test(link.url)
		) {
			urls.add(link.url);
		}
	}
	for (const link of profileConfig.links) {
		if (/^https?:\/\//i.test(link.url)) {
			urls.add(link.url);
		}
	}
	return [...urls];
}

export function buildAuthorSchema(site: URL) {
	const sameAs = getAuthorSameAs();
	return {
		"@type": "Person",
		"@id": getAuthorSchemaId(site),
		name: profileConfig.name,
		alternateName: [AUTHOR_REAL_NAME, AUTHOR_ZH_NAME],
		url: getMeUrl(site),
		...(sameAs.length > 0 ? { sameAs } : {}),
	};
}

export function buildWebsiteReference(site: URL) {
	return {
		"@type": "WebSite",
		"@id": getWebsiteSchemaId(site),
		name: siteConfig.title,
		url: getSiteUrl(site),
	};
}

export function buildWebsiteSchema(site: URL, description: string) {
	return {
		"@context": "https://schema.org",
		...buildWebsiteReference(site),
		description,
		inLanguage: siteConfig.lang.replace("_", "-"),
		author: buildAuthorSchema(site),
	};
}

export function buildProfilePageSchema(
	site: URL,
	options: {
		description: string;
		image?: string;
	},
) {
	const meUrl = getMeUrl(site);
	const sameAs = getAuthorSameAs();
	return {
		"@context": "https://schema.org",
		"@type": "ProfilePage",
		"@id": meUrl,
		url: meUrl,
		name: `${AUTHOR_REAL_NAME} (${AUTHOR_ZH_NAME})`,
		description: options.description,
		inLanguage: "en",
		isPartOf: buildWebsiteReference(site),
		mainEntity: {
			"@type": "Person",
			"@id": getAuthorSchemaId(site),
			name: AUTHOR_REAL_NAME,
			alternateName: [AUTHOR_ZH_NAME, profileConfig.name],
			url: meUrl,
			description: options.description,
			...(options.image ? { image: options.image } : {}),
			affiliation: {
				"@type": "CollegeOrUniversity",
				name: "Xi'an Jiaotong University",
			},
			knowsAbout: [
				"Computer Networks",
				"AI Infrastructure",
				"LLM Inference",
				"Linux",
				"Docker",
				"Edge Computing",
			],
			...(sameAs.length > 0 ? { sameAs } : {}),
		},
	};
}

export function serializeJsonLd(data: unknown): string {
	return JSON.stringify(data).replace(/</g, "\\u003c");
}
