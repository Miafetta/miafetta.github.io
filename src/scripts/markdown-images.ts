const REF_WIDTH = 1920;
const REF_HEIGHT = 1080;
const REF_AREA = REF_WIDTH * REF_HEIGHT;
const MAX_UPSCALE = 1.25;
const DESKTOP_MIN_WIDTH_RATIO = 0.36;
const DESKTOP_MIN_NATURAL_WIDTH_RATIO = 0.75;
const DESKTOP_MAX_HEIGHT_RATIO = 0.72;
const MOBILE_MAX_HEIGHT_RATIO = 0.78;
const MOBILE_QUERY = "(max-width: 768px)";
const MIN_IMAGE_RADIUS = 4;
const MAX_IMAGE_RADIUS = 12;
const IMAGE_RADIUS_SHORT_SIDE_RATIO = 0.015;

interface LayoutMetrics {
	viewportHeight: number;
	isMobile: boolean;
	containerWidths: Map<HTMLElement, number>;
}

const pendingLoadListeners = new WeakSet<HTMLImageElement>();

function clamp(value: number, min: number, max: number) {
	return Math.min(Math.max(value, min), max);
}

function getMarkdownContentWidth(
	img: HTMLImageElement,
	containerWidths: Map<HTMLElement, number>,
) {
	const container = img.closest<HTMLElement>(".custom-md");
	if (container) {
		const cached = containerWidths.get(container);
		if (cached !== undefined) return cached;
		const measured = container.clientWidth;
		if (measured > 0) {
			containerWidths.set(container, measured);
			return measured;
		}
	}
	return img.parentElement?.clientWidth || window.innerWidth;
}

function computeImageStyle(img: HTMLImageElement, metrics: LayoutMetrics) {
	// Astro supplies intrinsic dimensions even for lazy images. Reserve the
	// final display size before a deep link scrolls past unloaded screenshots.
	// Prefer that same pair after load: SVGs with a viewBox can report a
	// different browser-assigned natural size depending on the engine.
	const width = Number(img.getAttribute("width"));
	const height = Number(img.getAttribute("height"));
	const sized = width > 0 && height > 0;
	const naturalWidth = sized ? width : img.naturalWidth;
	const naturalHeight = sized ? height : img.naturalHeight;
	if (!naturalWidth || !naturalHeight) return null;
	const aspect = naturalWidth / naturalHeight;
	const containerWidth = getMarkdownContentWidth(img, metrics.containerWidths);
	const maxUpscaledWidth = naturalWidth * MAX_UPSCALE;

	let targetWidth: number;
	let maxHeight: number;

	if (metrics.isMobile) {
		targetWidth = Math.min(containerWidth, maxUpscaledWidth);
		maxHeight = metrics.viewportHeight * MOBILE_MAX_HEIGHT_RATIO;
	} else {
		const areaScale = Math.sqrt((naturalWidth * naturalHeight) / REF_AREA);
		const widthScale = naturalWidth / REF_WIDTH;
		const contentScale = clamp(Math.max(areaScale, widthScale * 0.85), 0, 1);
		const readableMinWidth = Math.min(
			containerWidth * DESKTOP_MIN_WIDTH_RATIO,
			naturalWidth * DESKTOP_MIN_NATURAL_WIDTH_RATIO,
		);

		targetWidth = containerWidth * contentScale;
		targetWidth = Math.min(targetWidth, maxUpscaledWidth, containerWidth);
		targetWidth = Math.max(targetWidth, readableMinWidth);
		maxHeight = metrics.viewportHeight * DESKTOP_MAX_HEIGHT_RATIO;
	}

	let finalWidth = targetWidth;
	let finalHeight = finalWidth / aspect;

	if (finalHeight > maxHeight) {
		finalHeight = maxHeight;
		finalWidth = finalHeight * aspect;
	}

	const roundedWidth = Math.round(finalWidth);
	const roundedHeight = Math.round(finalHeight);
	const radius = Math.round(
		clamp(
			Math.min(finalWidth, finalHeight) * IMAGE_RADIUS_SHORT_SIDE_RATIO,
			MIN_IMAGE_RADIUS,
			MAX_IMAGE_RADIUS,
		),
	);

	return {
		width: `${roundedWidth}px`,
		height: `${roundedHeight}px`,
		radius: `${radius}px`,
	};
}

function applyImageStyle(
	img: HTMLImageElement,
	style: NonNullable<ReturnType<typeof computeImageStyle>>,
) {
	img.style.width = style.width;
	img.style.height = style.height;
	img.style.setProperty("--markdown-image-radius", style.radius);
}

function createMetrics(): LayoutMetrics {
	const containerWidths = new Map<HTMLElement, number>();
	document.querySelectorAll<HTMLElement>(".custom-md").forEach((container) => {
		if (container.clientWidth > 0) {
			containerWidths.set(container, container.clientWidth);
		}
	});
	return {
		viewportHeight: window.innerHeight || REF_HEIGHT,
		isMobile: window.matchMedia(MOBILE_QUERY).matches,
		containerWidths,
	};
}

function resizeSingleImage(img: HTMLImageElement) {
	if (
		!img.isConnected ||
		img.closest("table") ||
		img.hasAttribute("data-no-zoom")
	)
		return;
	const style = computeImageStyle(img, createMetrics());
	if (style) applyImageStyle(img, style);
}

function layoutMarkdownImages() {
	const images = document.querySelectorAll<HTMLImageElement>(".custom-md img");
	if (images.length === 0) return;

	// Read layout measurements once before applying styles to avoid layout thrashing.
	const metrics = createMetrics();
	const updates: Array<{
		img: HTMLImageElement;
		style: NonNullable<ReturnType<typeof computeImageStyle>>;
	}> = [];

	images.forEach((img) => {
		if (img.closest("table") || img.hasAttribute("data-no-zoom")) return;
		const style = computeImageStyle(img, metrics);
		if (style) {
			updates.push({ img, style });
		} else if (!img.complete && !pendingLoadListeners.has(img)) {
			pendingLoadListeners.add(img);
			img.addEventListener(
				"load",
				() => {
					pendingLoadListeners.delete(img);
					resizeSingleImage(img);
				},
				{ once: true },
			);
		}
	});

	for (const { img, style } of updates) {
		applyImageStyle(img, style);
	}
}

let resizeFrame = 0;
function scheduleMarkdownImageLayout() {
	cancelAnimationFrame(resizeFrame);
	resizeFrame = requestAnimationFrame(layoutMarkdownImages);
}

export function setupMarkdownImageLayout(swup: NonNullable<Window["swup"]>) {
	swup.hooks.on("page:view", layoutMarkdownImages);
}

if (document.readyState === "loading") {
	document.addEventListener("DOMContentLoaded", layoutMarkdownImages, {
		once: true,
	});
} else {
	layoutMarkdownImages();
}
window.addEventListener("resize", scheduleMarkdownImageLayout, {
	passive: true,
});
