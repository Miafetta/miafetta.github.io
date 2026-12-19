let release: (() => void) | undefined;

export function restoreArticleSections() {
	release?.();
}

// A native modal makes the rest of the page inert. Keep the viewport live,
// but spare the engine a style pass over offscreen chapters on open/close.
export function suspendOffscreenSections() {
	restoreArticleSections();
	if (
		document.fonts.status !== "loaded" ||
		!CSS.supports("contain-intrinsic-block-size", "1px") ||
		!CSS.supports("content-visibility", "hidden")
	)
		return;
	const article = document.querySelector(".custom-md");
	if (!article) return;

	const sizes: {
		section: HTMLElement;
		height: string;
		margin: string;
		hadStyle: boolean;
	}[] = [];
	for (const section of article.querySelectorAll<HTMLElement>(
		":scope > section",
	)) {
		// A previous theme change can leave an empty inline style behind.
		const inline = section.getAttribute("style");
		if (inline) continue;
		const heading = section.firstElementChild;
		if (!heading?.matches("h2")) continue;
		const { top, bottom, height } = section.getBoundingClientRect();
		if (!height || (bottom >= 0 && top <= window.innerHeight)) continue;
		// Layout containment prevents the heading's margin from collapsing.
		const margin = getComputedStyle(heading).marginBlockStart;
		sizes.push({
			section,
			height: `${height}px`,
			margin,
			hadStyle: inline !== null,
		});
	}
	if (!sizes.length) return;

	for (const size of sizes) {
		const { style } = size.section;
		style.marginBlockStart = size.margin;
		style.containIntrinsicBlockSize = size.height;
		style.contentVisibility = "hidden";
		// Keep the serialized value so a later inline edit takes precedence.
		size.height = style.containIntrinsicBlockSize;
		size.margin = style.marginBlockStart;
	}

	// A geometry change invalidates the temporary sizes. Stop observing before
	// undoing our own styles, and leave any unrelated inline edits intact.
	const controller = new AbortController();
	const observer = new MutationObserver(restoreArticleSections);
	release = () => {
		release = undefined;
		observer.disconnect();
		controller.abort();
		for (const { section, margin, height, hadStyle } of sizes) {
			const { style } = section;
			if (style.contentVisibility === "hidden") style.contentVisibility = "";
			if (style.containIntrinsicBlockSize === height)
				style.containIntrinsicBlockSize = "";
			if (style.marginBlockStart === margin) style.marginBlockStart = "";
			if (!hadStyle && section.getAttribute("style") === "")
				section.removeAttribute("style");
		}
	};
	observer.observe(article, {
		attributes: true,
		childList: true,
		characterData: true,
		subtree: true,
	});
	const { signal } = controller;
	window.addEventListener("resize", restoreArticleSections, { signal });
	window.addEventListener("scroll", restoreArticleSections, { signal });
	window.addEventListener("popstate", restoreArticleSections, { signal });
	document.addEventListener("toc:navigate", restoreArticleSections, { signal });
	document.fonts.addEventListener("loading", restoreArticleSections, {
		signal,
	});
}
