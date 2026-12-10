import { getImage } from "astro:assets";
import path from "node:path";
import type { ImageMetadata } from "astro";
import { url } from "./url-utils";

const localImages = import.meta.glob<ImageMetadata>(
	[
		"../assets/images/*.{avif,gif,jpeg,jpg,png,svg,webp}",
		"../content/posts/*/*.{avif,gif,jpeg,jpg,png,svg,webp}",
	],
	{ import: "default" },
);

export async function resolveImage(src: string, basePath = "/") {
	if (src.startsWith("/")) return url(src);
	if (src.startsWith("http") || src.startsWith("data:")) return src;

	const normalizedPath = path
		.normalize(path.join("../", basePath, src))
		.replace(/\\/g, "/");
	const file = localImages[normalizedPath];
	if (!file) {
		throw new Error(
			`Image file not found: ${normalizedPath.replace("../", "src/")}`,
		);
	}
	return file();
}

export async function getImageUrl(src: string, site: URL, basePath = "/") {
	const image = await resolveImage(src, basePath);
	const imageSrc =
		typeof image === "string" ? image : (await getImage({ src: image })).src;
	return new URL(imageSrc, site).href;
}
