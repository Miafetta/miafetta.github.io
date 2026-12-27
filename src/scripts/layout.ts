import "./navbar";
import "./mobile-toc";
import "./code-copy";
import fallbackFontsCssUrl from "../styles/fonts-fallback.css?url";
import { restoreArticleSections } from "./article-visibility";
import { setupGithubCards } from "./github-cards";
import { setupPhotoSwipe } from "./lightbox";
import { setupMarkdownImageLayout } from "./markdown-images";
import "overlayscrollbars/overlayscrollbars.css";
import { OverlayScrollbars } from "overlayscrollbars";
import {
	BANNER_HEIGHT_EXTEND,
	BANNER_HEIGHT_HOME,
	MAIN_PANEL_OVERLAPS_BANNER_HEIGHT,
} from "../constants/constants";
import {
	applyThemeToDocument,
	getHue,
	getStoredTheme,
	setHue,
} from "../utils/setting-utils";

const bannerEnabled = !!document.getElementById("banner-wrapper");
const articleHeading = ".custom-md :is(h1,h2,h3,h4,h5,h6)";

function loadTheme() {
	const theme = getStoredTheme();
	applyThemeToDocument(theme);
}

function loadHue() {
	setHue(getHue(), false);
}

let bodyScrollbarInitialized = false;
let katexObserver: IntersectionObserver | null = null;
let codeObserver: ResizeObserver | null = null;
let codeVisibilityRun = 0;
let codeFontsAbort: AbortController | null = null;
let codeMeasureFrame = 0;
let resolveCodeStyle: (() => void) | null = null;
let remeasureCodeBlocks: (() => void) | null = null;

function currentUrl() {
	return location.pathname + location.search;
}

let renderedUrl = currentUrl();
let activeVisit: unknown = null;

interface CodeHeightCacheEntry {
	articleWidth: number;
	viewportWidth: number;
	heights: number[];
	fonts: Promise<FontFaceSet>;
}

const MAX_CODE_HEIGHT_CACHE = 16;
const codeHeightCache = new Map<string, CodeHeightCacheEntry>();
const touch = window.matchMedia("(hover: none)");
const canSizeBlocks = CSS.supports("contain-intrinsic-block-size", "1px");

function rememberCodeHeights(url: string, entry: CodeHeightCacheEntry) {
	codeHeightCache.delete(url);
	codeHeightCache.set(url, entry);
	if (codeHeightCache.size > MAX_CODE_HEIGHT_CACHE) {
		const oldest = codeHeightCache.keys().next().value;
		if (oldest !== undefined) codeHeightCache.delete(oldest);
	}
}

function hasActiveCodeStyle(): boolean {
	for (const link of document.querySelectorAll<HTMLLinkElement>(
		'link[rel="stylesheet"]',
	)) {
		const href = link.getAttribute("href") ?? "";
		if (href.includes("ec.") && hasLoadedCodeStyle(link)) return true;
	}
	return false;
}

function applyCodeHeights(blocks: NodeListOf<HTMLElement>, heights: number[]) {
	blocks.forEach((block, i) => {
		const height = heights[i];
		if (!height || block.querySelector("details")) return;
		block.style.containIntrinsicBlockSize = `${height}px`;
		block.style.contentVisibility = "auto";
	});
}

function measureCodeHeights(blocks: NodeListOf<HTMLElement>) {
	restoreArticleSections();
	// A change in text width can rewrap every line, even offscreen.
	for (const block of blocks) block.style.contentVisibility = "";
	const heights = Array.from(blocks, (b) => b.getBoundingClientRect().height);
	applyCodeHeights(blocks, heights);
	return heights;
}

function preApplyCodeHeights(page: Document, url: string) {
	const cached = codeHeightCache.get(url);
	if (
		!cached ||
		!touch.matches ||
		!canSizeBlocks ||
		cached.viewportWidth !== window.innerWidth ||
		document.fonts.status !== "loaded" ||
		cached.fonts !== document.fonts.ready ||
		!hasActiveCodeStyle()
	)
		return;
	const blocks = page.querySelectorAll<HTMLElement>(
		".custom-md .expressive-code",
	);
	if (!blocks.length || blocks.length !== cached.heights.length) return;
	applyCodeHeights(blocks, cached.heights);
	return cached;
}

// Skip offscreen syntax as soon as Swup has installed the article and its CSS,
// before the entrance changes the root classes. Cache only after the visit ends.
function primeCodeVisibility(cached?: CodeHeightCacheEntry) {
	if (!touch.matches || !canSizeBlocks || !hasActiveCodeStyle()) return;
	const article = document.querySelector(".custom-md");
	const blocks = article?.querySelectorAll<HTMLElement>(".expressive-code");
	if (!article || !blocks?.length) return;
	const articleWidth = article.getBoundingClientRect().width;
	if (!articleWidth) return;
	if (
		cached &&
		cached.articleWidth === articleWidth &&
		cached.viewportWidth === window.innerWidth &&
		cached.fonts === document.fonts.ready &&
		cached.heights.length === blocks.length
	)
		return cached;
	const heights = measureCodeHeights(blocks);
	if (document.fonts.status !== "loaded") return;
	return {
		articleWidth,
		viewportWidth: window.innerWidth,
		heights,
		fonts: document.fonts.ready,
	};
}

function cleanupCodeVisibility() {
	codeVisibilityRun++;
	codeObserver?.disconnect();
	codeObserver = null;
	codeFontsAbort?.abort();
	codeFontsAbort = null;
	resolveCodeStyle?.();
	resolveCodeStyle = null;
	remeasureCodeBlocks = null;
	if (codeMeasureFrame) {
		cancelAnimationFrame(codeMeasureFrame);
		codeMeasureFrame = 0;
	}
}

// Keep offscreen syntax highlighting out of the paint work for touch controls.
// Measure before enabling skipping so anchors and scroll restoration still use
// the full article height, including wrapped lines.
async function initCodeVisibility(preApplied?: CodeHeightCacheEntry) {
	cleanupCodeVisibility();
	const pageUrl = renderedUrl;
	const run = codeVisibilityRun;
	if (!touch.matches || !canSizeBlocks) return;
	const article = document.querySelector(".custom-md");
	const blocks = article?.querySelectorAll<HTMLElement>(".expressive-code");
	if (!article || !blocks?.length) return;

	const inlineStyle = article.querySelector<HTMLLinkElement>(
		'.expressive-code > link[rel="stylesheet"]',
	);
	if (inlineStyle && !inlineStyle.sheet && document.readyState !== "complete") {
		await new Promise<void>((resolve) => {
			const done = () => {
				inlineStyle.removeEventListener("load", done);
				inlineStyle.removeEventListener("error", done);
				window.removeEventListener("load", done);
				if (resolveCodeStyle === done) resolveCodeStyle = null;
				resolve();
			};
			resolveCodeStyle = done;
			inlineStyle.addEventListener("load", done, { once: true });
			inlineStyle.addEventListener("error", done, { once: true });
			window.addEventListener("load", done, { once: true });
		});
		if (
			run !== codeVisibilityRun ||
			!article.isConnected ||
			pageUrl !== renderedUrl
		)
			return;
	}

	// Fallback fonts can change the number of lines in a wrapped code block.
	await document.fonts.ready;
	if (
		run !== codeVisibilityRun ||
		!article.isConnected ||
		pageUrl !== renderedUrl
	)
		return;

	const reusedPreApplied =
		preApplied !== undefined &&
		preApplied.fonts === document.fonts.ready &&
		preApplied.viewportWidth === window.innerWidth &&
		preApplied.heights.length === blocks.length &&
		hasActiveCodeStyle();
	let measured = reusedPreApplied;
	let width = reusedPreApplied ? preApplied.articleWidth : 0;
	const save = (heights: number[]) => {
		if (
			width > 0 &&
			pageUrl === renderedUrl &&
			renderedUrl === currentUrl() &&
			!activeVisit &&
			!document.documentElement.classList.contains("is-changing") &&
			document.fonts.status === "loaded" &&
			hasActiveCodeStyle()
		) {
			rememberCodeHeights(pageUrl, {
				articleWidth: width,
				viewportWidth: window.innerWidth,
				heights,
				fonts: document.fonts.ready,
			});
		}
	};
	if (reusedPreApplied) save(preApplied.heights);
	const measure = () => {
		codeMeasureFrame = 0;
		if (
			run !== codeVisibilityRun ||
			!article.isConnected ||
			pageUrl !== renderedUrl
		)
			return;
		const heights = measureCodeHeights(blocks);
		measured = true;
		save(heights);
	};
	const scheduleMeasure = () => {
		if (
			codeMeasureFrame ||
			run !== codeVisibilityRun ||
			!article.isConnected ||
			pageUrl !== renderedUrl
		)
			return;
		codeMeasureFrame = requestAnimationFrame(measure);
	};
	const codeTarget = blocks[0].querySelector("code") ?? blocks[0];
	const readCodeFontFamilies = () =>
		new Set(
			getComputedStyle(codeTarget)
				.fontFamily.split(",")
				.map((name) =>
					name
						.trim()
						.replace(/^["']|["']$/g, "")
						.toLowerCase(),
				)
				.filter(Boolean),
		);
	let codeFontFamilies = readCodeFontFamilies();
	codeFontsAbort = new AbortController();
	document.fonts.addEventListener(
		"loadingdone",
		(event) => {
			if (width <= 0 || !codeFontFamilies.size) return;
			const matched = (event as FontFaceSetLoadEvent).fontfaces.some(
				(face) =>
					face.status === "loaded" &&
					codeFontFamilies.has(
						face.family
							.trim()
							.replace(/^["']|["']$/g, "")
							.toLowerCase(),
					),
			);
			if (matched) scheduleMeasure();
		},
		{ signal: codeFontsAbort.signal },
	);
	remeasureCodeBlocks = () => {
		if (
			run !== codeVisibilityRun ||
			!article.isConnected ||
			pageUrl !== renderedUrl
		)
			return;
		codeFontFamilies = readCodeFontFamilies();
		if (!measured || width <= 0) return;
		void document.fonts.ready.then(() => {
			if (
				run !== codeVisibilityRun ||
				!article.isConnected ||
				pageUrl !== renderedUrl
			)
				return;
			scheduleMeasure();
		});
	};
	codeObserver = new ResizeObserver(() => {
		// Match the cache's coordinate space. ResizeObserver's contentRect
		// can round the same fractional width differently on mobile.
		const nextWidth = article.getBoundingClientRect().width;
		if (!nextWidth || nextWidth === width) return;
		width = nextWidth;
		scheduleMeasure();
	});
	codeObserver.observe(article);
}

function initBodyScrollbar() {
	if (bodyScrollbarInitialized) return;
	const bodyElement = document.querySelector("body");
	if (!bodyElement) return;
	bodyScrollbarInitialized = true;
	const initialTop = window.scrollY;
	// The focus probe can otherwise start an asynchronous scroll to the
	// body, overriding the browser's restored position after a reload.
	const root = document.documentElement;
	const behavior = root.style.scrollBehavior;
	root.style.scrollBehavior = "auto";
	OverlayScrollbars(
		{
			target: bodyElement,
			cancel: {
				nativeScrollbarsOverlaid: true, // don't initialize the overlay scrollbar if there is a native one
			},
		},
		{
			scrollbars: {
				theme: "scrollbar-base scrollbar-auto py-1",
				autoHide: "move",
				autoHideDelay: 500,
				autoHideSuspend: false,
			},
		},
	);
	root.style.scrollBehavior = behavior;
	if (initialTop > 0 && window.scrollY === 0) {
		window.scrollTo({ top: initialTop, behavior: "instant" });
	}
}

function initKatexScrollbars() {
	katexObserver?.disconnect();
	katexObserver = null;

	const katexElements =
		document.querySelectorAll<HTMLElement>(".katex-display");
	if (katexElements.length === 0) return;

	const processKatexElement = (element: HTMLElement) => {
		if (!element.parentNode) return;
		if (element.hasAttribute("data-scrollbar-initialized")) return;

		const container = document.createElement("div");
		container.className = "katex-display-container";
		container.setAttribute("aria-label", "scrollable container for formulas");

		element.parentNode.insertBefore(container, element);
		container.appendChild(element);

		OverlayScrollbars(container, {
			scrollbars: {
				theme: "scrollbar-base scrollbar-auto",
				autoHide: "leave",
				autoHideDelay: 500,
				autoHideSuspend: false,
			},
		});

		element.setAttribute("data-scrollbar-initialized", "true");
	};

	katexObserver = new IntersectionObserver(
		(entries, observer) => {
			entries.forEach((entry) => {
				if (entry.isIntersecting) {
					processKatexElement(entry.target as HTMLElement);
					observer.unobserve(entry.target);
				}
			});
		},
		{
			root: null,
			rootMargin: "100px",
			threshold: 0.1,
		},
	);

	katexElements.forEach((element) => {
		katexObserver?.observe(element);
	});
}

function scheduleFallbackFontsLoad() {
	const inject = () => {
		if (document.querySelector(`link[data-fallback-fonts="true"]`)) return;
		const link = document.createElement("link");
		link.rel = "stylesheet";
		link.href = fallbackFontsCssUrl;
		link.dataset.fallbackFonts = "true";
		document.head.appendChild(link);
	};
	if (typeof window.requestIdleCallback === "function") {
		window.requestIdleCallback(inject, { timeout: 2000 });
	} else {
		window.setTimeout(inject, 200);
	}
}

function init() {
	loadTheme();
	loadHue();
	initBodyScrollbar();
	void initCodeVisibility();
	initKatexScrollbars();
	setupGithubCards();
	scheduleFallbackFontsLoad();
}

/* Load settings when entering the site */
init();

function isHomePathname(pathname: string): boolean {
	const base = import.meta.env.BASE_URL.replace(/^\/|\/$/g, "").toLowerCase();
	const current = pathname.replace(/^\/|\/$/g, "").toLowerCase();
	return current === base;
}

function syncNavbarSiteTitleTag() {
	const current = document.getElementById("navbar-site-title");
	if (!current) return;
	const targetTag = isHomePathname(window.location.pathname) ? "h1" : "div";
	if (current.tagName.toLowerCase() === targetTag) return;
	const replacement = document.createElement(targetTag);
	for (const { name, value } of Array.from(current.attributes)) {
		replacement.setAttribute(name, value);
	}
	replacement.append(...Array.from(current.childNodes));
	current.replaceWith(replacement);
}

function syncPageSidebarState() {
	const meta = document.getElementById("sidebar-current-meta");
	if (!meta) return;

	const showPhoneStatus =
		meta.getAttribute("data-show-phone-status") !== "false";
	const card = document.querySelector<HTMLElement>("[data-phone-status-card]");
	if (card) {
		card.hidden = !showPhoneStatus;
		card.style.display = showPhoneStatus ? "" : "none";
		if (showPhoneStatus) {
			window.dispatchEvent(new Event("phone-status:sync"));
		}
	}
}

document.addEventListener("astro:after-swap", syncNavbarSiteTitleTag);
document.addEventListener("astro:after-swap", syncPageSidebarState);

interface ReadingPosition {
	hash: string;
	width: number;
	top: number;
}

interface PageTopScroll {
	entryKey: string | null;
	from: string;
	fromHash: string;
	top: number;
}

const MAX_ENTRY_SCROLL = 64;

let swupHooksRegistered = false;
let pageTopScroll: PageTopScroll | null = null;
let activeRestoreIntent: AbortController | null = null;
let anchorRefreshIntent: AbortController | null = null;
const entryScroll = new Map<string, ReadingPosition>();
const popstateReturns = new WeakMap<
	object,
	{ top?: number; cancelledTopScroll: boolean }
>();
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function historyEntryKey() {
	const state = history.state as { random?: unknown } | null;
	if (typeof state?.random !== "number") return null;
	return `${state.random}|${currentUrl()}${location.hash}`;
}

function rememberEntryScroll(key: string, reading: ReadingPosition) {
	entryScroll.delete(key);
	entryScroll.set(key, reading);
	if (entryScroll.size > MAX_ENTRY_SCROLL) {
		const oldest = entryScroll.keys().next().value;
		if (oldest !== undefined) entryScroll.delete(oldest);
	}
}

function canRecordScroll() {
	return (
		!resizing?.pending &&
		!pageTopScroll &&
		!activeVisit &&
		!activeRestoreIntent &&
		!document.documentElement.classList.contains("is-changing") &&
		!document.documentElement.hasAttribute("data-restoring") &&
		renderedUrl === currentUrl()
	);
}

function snapshotReading(persistState = false) {
	const reading: ReadingPosition = {
		hash: location.hash,
		width: window.innerWidth,
		top: window.scrollY,
	};
	const key = historyEntryKey();
	if (key) rememberEntryScroll(key, reading);
	if (persistState) {
		history.replaceState({ ...history.state, reading }, "");
	}
}

function savedEntryScroll(): number | undefined {
	const key = historyEntryKey();
	const cached = key ? entryScroll.get(key) : undefined;
	if (key && cached) rememberEntryScroll(key, cached);
	const saved =
		cached ?? (history.state?.reading as ReadingPosition | undefined);
	if (
		saved &&
		saved.hash === location.hash &&
		saved.width === window.innerWidth
	) {
		return saved.top;
	}
}

function matchesPageTopScroll(visitUrl: string) {
	if (!pageTopScroll) return false;
	if (pageTopScroll.entryKey !== null) {
		return (
			pageTopScroll.entryKey !== "" &&
			historyEntryKey() === pageTopScroll.entryKey
		);
	}
	return (
		pageTopScroll.from === visitUrl && pageTopScroll.fromHash === location.hash
	);
}

function cancelPageTopScroll() {
	if (!pageTopScroll) return false;
	pageTopScroll = null;
	// A zero-delta instant scrollTo(scrollY) can short-circuit without
	// aborting an in-flight compositor smooth scroll. Apply a 1px non-zero
	// instant step so the main thread commits a real scroll cancellation.
	const y = window.scrollY;
	if (y > 0) {
		window.scrollTo({ top: Math.max(0, y - 1), behavior: "instant" });
	}
	return true;
}

function hasLoadedCodeStyle(link: HTMLLinkElement): boolean {
	const sheet = link.sheet;
	if (!sheet) return false;
	try {
		return sheet.cssRules.length > 0;
	} catch {
		return false;
	}
}

function retainCodeStyle(page: Document) {
	const style = page.querySelector<HTMLLinkElement>(
		'.expressive-code > link[rel="stylesheet"]',
	);
	if (!style) return;
	if (page !== document) {
		page.head.append(style);
		return;
	}
	const href = style.getAttribute("href");
	const hasInHead =
		!!href &&
		Array.from(
			document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'),
		).some((link) => link.getAttribute("href") === href);
	if (hasInHead) {
		style.remove();
		return;
	}
	// Keep the in-body stylesheet active until the <head> clone finishes loading
	// so Expressive Code rules never unload mid-render on first load.
	let styleLoaded = hasLoadedCodeStyle(style);
	if (!styleLoaded) {
		style.addEventListener(
			"load",
			() => {
				styleLoaded = true;
			},
			{ once: true },
		);
	}
	const clone = style.cloneNode(true) as HTMLLinkElement;
	clone.addEventListener(
		"load",
		() => {
			const hadActiveStyle =
				style.isConnected && (styleLoaded || hasLoadedCodeStyle(style));
			style.remove();
			resolveCodeStyle?.();
			if (!hadActiveStyle) remeasureCodeBlocks?.();
		},
		{ once: true },
	);
	clone.addEventListener("error", () => clone.remove(), { once: true });
	document.head.append(clone);
}

function setupSwup() {
	if (swupHooksRegistered || !window.swup?.hooks) return;
	swupHooksRegistered = true;
	setupPhotoSwipe();
	setupMarkdownImageLayout(window.swup);

	window.swup.hooks.on("link:click", scrollFunction);

	// Swup normally focuses the body at the end of every page swap.
	window.swup.hooks.before("content:focus", (visit) => {
		if (visit.history.popstate && location.hash === "#swup-container")
			visit.a11y.focus = "#swup-container";
	});

	// Keep the current entry when a sidebar link is used before ArchivePanel mounts.
	window.swup.hooks.before("link:click", ({ from, to, scroll }) => {
		const hash = to.hash ?? "";
		if (to.url !== from.url || hash === location.hash) return;
		if (!document.querySelector("main[data-archive]")) return;
		if (hash && !/^#(tag|category|uncategorized)=/.test(hash)) return;
		history.pushState(history.state, "", to.url + hash);
		// Let the list update before scrolling to its new top in WebKit.
		scroll.reset = false;
		requestAnimationFrame(() => {
			if (location.hash === hash && currentUrl() === to.url)
				window.scrollTo({ top: 0, behavior: "auto" });
		});
	});

	// Start after Swup saves the outgoing position. Archive filters use the
	// fragment for state, but ordinary fragments have their own destination.
	window.swup.hooks.on("animation:out:start", (visit) => {
		const target = visit.scroll.target ?? visit.to.hash;
		if (
			!visit.scroll.reset ||
			(target && !/^#(?:tag|category|uncategorized)=/.test(target)) ||
			reduceMotion.matches ||
			window.scrollY <= 0
		)
			return;
		const fromEntryKey = visit.meta.fromEntryKey;
		pageTopScroll = {
			entryKey: typeof fromEntryKey === "string" ? fromEntryKey : null,
			from: visit.from.url,
			fromHash:
				typeof visit.meta.fromHash === "string"
					? visit.meta.fromHash
					: (visit.from.hash ?? ""),
			top: window.scrollY,
		};
		// This only animates the outgoing page. Its scroll range can shrink
		// mid-flight, so let Swup reset the new page before it fades in.
		window.scrollTo({ top: 0, behavior: "smooth" });
	});

	// Keep the stylesheet from the first page too. Otherwise the first Back
	// can restore the scroll offset while WebKit is still loading the article.
	retainCodeStyle(document);
	const visitHeights = new WeakMap<object, CodeHeightCacheEntry | undefined>();
	window.swup.hooks.before(
		"content:replace",
		(visit) => {
			const { to } = visit;
			if (to.document) {
				// Only direct loads use the initial delay. Set it on the detached
				// wrapper so a link click never restyles the outgoing document.
				to.document
					.getElementById("content-wrapper")
					?.style.setProperty("--content-delay", "0ms");
				retainCodeStyle(to.document);
				visitHeights.set(visit, preApplyCodeHeights(to.document, to.url));
			}
		},
		{ priority: -1 },
	);

	// An incoming heading is still moving during the page entrance. Leave
	// same-page links and history restoration to their normal handlers.
	window.swup.hooks.before("content:scroll", (visit) => {
		const hash = visit.scroll.target ?? visit.to.hash;
		if (!visit.scroll.reset || !hash) return;
		const heading = findHeading(hash);
		if (!heading) return;
		const pending = watchScrollIntent();
		visit.meta.scrollToHeading = () =>
			scrollToIncomingHeading(heading, pending);
		visit.scroll.target = false;
		visit.scroll.reset = false;
	});

	// Swup replaces same-page fragments. Give heading links the same Back
	// behavior as the TOC, without adding entries for repeated clicks.
	window.swup.hooks.before("link:anchor", (_, { hash }) => {
		if (hash !== location.hash && findHeading(hash)) {
			if (canRecordScroll()) snapshotReading(true);
			const state = history.state as Record<string, unknown> | null;
			history.pushState(
				state ? { ...state, reading: undefined } : state,
				"",
				hash,
			);
		}
	});

	// In-article links and the permalink beside each heading use Swup, which
	// updates history without firing hashchange.
	window.swup.hooks.before("scroll:anchor", (_, { hash }) => {
		revealHeadingNavbar(hash);
	});

	window.swup.hooks.on("history:popstate", (visit) => {
		// Stop the outgoing smooth scroll before Swup aborts or clears classes,
		// commit scroll-behavior: auto before native restoration reads it, and
		// preserve the original offset even if this popstate is queued.
		document.documentElement.setAttribute("data-restoring", "");
		void getComputedStyle(document.documentElement).scrollBehavior;
		const top = matchesPageTopScroll(visit.to.url)
			? pageTopScroll?.top
			: undefined;
		const cancelledTopScroll = cancelPageTopScroll();
		popstateReturns.set(visit, { top, cancelledTopScroll });
	});

	window.swup.hooks.on("visit:abort", (visit) => {
		anchorRefreshIntent?.abort();
		if (activeVisit === visit) {
			activeVisit = null;
			document.documentElement.removeAttribute("data-restoring");
		}
		cancelPageTopScroll();
		const intent = visit.meta.restoreIntent as AbortController | undefined;
		intent?.abort();
	});

	window.swup.hooks.on("visit:fail", (visit) => {
		anchorRefreshIntent?.abort();
		if (activeVisit === visit) {
			activeVisit = null;
			document.documentElement.removeAttribute("data-restoring");
		}
		const intent = visit.meta.restoreIntent as AbortController | undefined;
		intent?.abort();
	});

	window.swup.hooks.on("content:replace", (visit) => {
		renderedUrl = visit.to.url;
		visitHeights.set(visit, primeCodeVisibility(visitHeights.get(visit)));
		initKatexScrollbars();
	});
	window.swup.hooks.on("visit:start", (visit) => {
		activeVisit = visit;
		if (visit.history.popstate) {
			document.documentElement.setAttribute("data-restoring", "");
			const pending = popstateReturns.get(visit);
			popstateReturns.delete(visit);
			const cancelledFromVisit = cancelPageTopScroll();
			const returnTop = pending?.top ?? savedEntryScroll();
			if (typeof returnTop === "number") visit.meta.returnTop = returnTop;
			if (pending?.cancelledTopScroll || cancelledFromVisit) {
				visit.meta.cancelledTopScroll = true;
			}
			activeRestoreIntent?.abort();
			const intent = watchScrollIntent(visit);
			activeRestoreIntent = intent;
			intent.signal.addEventListener("abort", () => {
				if (activeRestoreIntent === intent) activeRestoreIntent = null;
			});
			visit.meta.restoreIntent = intent;
		} else {
			document.documentElement.removeAttribute("data-restoring");
			// Capture outgoing entry identity and offset before Swup pushes the
			// next history record, even when scrollend has not fired yet.
			if (renderedUrl === currentUrl()) {
				visit.meta.fromEntryKey = historyEntryKey();
				visit.meta.fromHash = location.hash;
				if (!resizing?.pending && !pageTopScroll) {
					snapshotReading(true);
				}
			} else {
				visit.meta.fromEntryKey = "";
			}
			cancelPageTopScroll();
			activeRestoreIntent?.abort();
		}
		// Keep enough document height for Swup's scroll restoration.
		document.getElementById("page-height-extend")?.classList.remove("hidden");
		document.getElementById("toc-wrapper")?.classList.add("toc-not-ready");
	});

	window.swup.hooks.on("visit:end", (visit) => {
		if (activeVisit === visit) activeVisit = null;
		if (visit.to.url === renderedUrl)
			void initCodeVisibility(visitHeights.get(visit));
		document.getElementById("page-height-extend")?.classList.add("hidden");
		document.getElementById("toc-wrapper")?.classList.remove("toc-not-ready");
		scrollFunction();
		// WebKit may finish scrolling before Swup processes a queued Back.
		if (pageTopScroll) scheduleScroll();
		const top = visit.meta.returnTop;
		const cancelledTopScroll = visit.meta.cancelledTopScroll === true;
		const intent = visit.meta.restoreIntent as AbortController | undefined;
		if (visit.history.popstate) {
			requestAnimationFrame(() => {
				if (window.swup?.visit !== visit) {
					intent?.abort();
					return;
				}
				const aborted = intent?.signal.aborted === true;
				intent?.abort();
				if (!aborted && typeof top === "number") {
					if (
						cancelledTopScroll &&
						Math.abs(window.scrollY - top) < 1 &&
						top > 0
					) {
						window.scrollTo({
							top: Math.max(0, top - 1),
							behavior: "instant",
						});
					}
					window.scrollTo({ top, behavior: "instant" });
					lastScrollTop = window.scrollY;
					travel = 0;
				}
				scrollFunction();
				if (!aborted) revealRestoredHeading();
				// Sample while data-restoring still suppresses smooth scroll rules so
				// elementFromPoint does not trigger an extra full-document restyle.
				const sampled =
					!resizing &&
					!pageTopScroll &&
					!activeVisit &&
					!activeRestoreIntent &&
					renderedUrl === currentUrl();
				if (sampled) sampleReadingAnchor();
				document.documentElement.removeAttribute("data-restoring");
				void refreshReadingAnchor(visit, sampled);
			});
		}
		if (typeof visit.meta.scrollToHeading === "function") {
			void visit.meta.scrollToHeading();
		}
	});
}

if (window.swup?.hooks) {
	setupSwup();
} else {
	document.addEventListener("swup:enable", setupSwup, { once: true });
}

const backToTopBtn = document.getElementById("back-to-top-btn");
backToTopBtn?.addEventListener("click", () => {
	window.scrollTo({ top: 0, behavior: "auto" });
});
const navbar = document.getElementById("navbar-wrapper");
const animatingOverlays = new Set<HTMLElement>();
let activeTouchId: number | null = null;
let pausedOverlayAnimations: Animation[] = [];
let deferredScrollSync = false;
let releaseOverlayFrame = 0;

for (const overlay of [navbar, backToTopBtn]) {
	if (!overlay) continue;
	overlay.addEventListener("transitionrun", (event) => {
		if (event.target === overlay) animatingOverlays.add(overlay);
	});
	const settleOverlay = (event: TransitionEvent) => {
		if (event.target !== overlay || activeTouchId !== null) return;
		if (
			typeof overlay.getAnimations !== "function" ||
			!overlay
				.getAnimations()
				.some((a) => a.playState === "running" || a.playState === "paused")
		) {
			animatingOverlays.delete(overlay);
		}
	};
	overlay.addEventListener("transitionend", settleOverlay);
	overlay.addEventListener("transitioncancel", settleOverlay);
}

function setNavbarHidden(hidden: boolean) {
	if (!navbar || navbar.classList.contains("navbar-hidden") === hidden) return;
	navbar.classList.toggle("navbar-hidden", hidden);
	animatingOverlays.add(navbar);
}

function cancelOverlayReleaseFrame() {
	if (!releaseOverlayFrame) return;
	cancelAnimationFrame(releaseOverlayFrame);
	releaseOverlayFrame = 0;
}

function freezeScrollOverlays() {
	for (const overlay of Array.from(animatingOverlays)) {
		if (typeof overlay.getAnimations !== "function") continue;
		let active = false;
		for (const animation of overlay.getAnimations()) {
			if (animation.playState === "running") {
				// Pin currentTime synchronously so compositor-driven transitions
				// cannot advance across the touch point while pausing.
				const time = animation.currentTime;
				animation.pause();
				if (time !== null) animation.currentTime = time;
				if (!pausedOverlayAnimations.includes(animation)) {
					pausedOverlayAnimations.push(animation);
				}
				active = true;
			} else if (animation.playState === "paused") {
				active = true;
			}
		}
		if (!active) animatingOverlays.delete(overlay);
	}
}

function releaseOverlayHold() {
	cancelOverlayReleaseFrame();
	const hadHold =
		activeTouchId !== null ||
		pausedOverlayAnimations.length > 0 ||
		deferredScrollSync;
	activeTouchId = null;
	if (!hadHold) return;
	const animations = pausedOverlayAnimations;
	pausedOverlayAnimations = [];
	for (const animation of animations) {
		if (animation.playState === "paused") animation.play();
	}
	if (deferredScrollSync) {
		deferredScrollSync = false;
		scrollFunction();
	}
}

function scheduleOverlayRelease() {
	cancelOverlayReleaseFrame();
	// Wait two frames after lift before releasing a tap that produces no click
	// (e.g. fling cancellation), since throttled engines can tick one frame
	// between touchend and the synthesized mouse/click sequence.
	releaseOverlayFrame = requestAnimationFrame(() => {
		releaseOverlayFrame = requestAnimationFrame(() => {
			releaseOverlayFrame = 0;
			releaseOverlayHold();
		});
	});
}

window.addEventListener(
	"pointerdown",
	(event) => {
		if (event.pointerType !== "touch") return;
		if (!event.isPrimary) {
			releaseOverlayHold();
			return;
		}
		cancelOverlayReleaseFrame();
		activeTouchId = event.pointerId;
		freezeScrollOverlays();
	},
	{ capture: true, passive: true },
);
window.addEventListener(
	"pointerup",
	(event) => {
		if (event.pointerId !== activeTouchId) return;
		scheduleOverlayRelease();
	},
	{ capture: true, passive: true },
);
window.addEventListener(
	"pointercancel",
	(event) => {
		if (event.pointerId === activeTouchId) releaseOverlayHold();
	},
	{ capture: true, passive: true },
);
window.addEventListener(
	"click",
	() => {
		if (activeTouchId === null) return;
		cancelOverlayReleaseFrame();
		queueMicrotask(releaseOverlayHold);
	},
	{ capture: true, passive: true },
);
window.addEventListener("touchcancel", releaseOverlayHold, {
	capture: true,
	passive: true,
});
window.addEventListener("contextmenu", releaseOverlayHold, {
	capture: true,
	passive: true,
});
window.addEventListener("blur", releaseOverlayHold);
document.addEventListener("visibilitychange", () => {
	if (document.hidden) releaseOverlayHold();
});

let scrollFrame = 0;
const mobile = window.matchMedia("(max-width: 767px)");
let lastScrollTop = 0;
let travel = 0;
let headingTarget: HTMLElement | null = null;
let headingScrollTimer = 0;

function finishHeadingScroll() {
	if (!headingTarget) return;
	window.clearTimeout(headingScrollTimer);
	headingTarget = null;
	lastScrollTop = window.scrollY;
	travel = 0;
}

function trackHeadingScroll() {
	// Re-selecting a heading, reaching the page end or using an older browser
	// can leave us without a matching scrollend.
	window.clearTimeout(headingScrollTimer);
	headingScrollTimer = window.setTimeout(finishHeadingScroll, 300);
}

function findHeading(hash: string) {
	let id: string;
	try {
		id = decodeURIComponent(hash.slice(1));
	} catch {
		return;
	}
	const heading = document.getElementById(id);
	return heading?.matches(articleHeading) ? heading : null;
}

// Start listening as soon as the destination is known. Input during the
// entrance is just as important as input while waiting for fonts.
function watchScrollIntent(visit?: unknown) {
	const pending = new AbortController();
	const abort = (event: Event) => {
		if (
			visit &&
			event.type === "swup:visit:start" &&
			(event as CustomEvent<{ visit?: unknown }>).detail?.visit === visit
		)
			return;
		pending.abort();
	};
	for (const event of [
		"pointerdown",
		"keydown",
		"wheel",
		"touchstart",
		"touchmove",
		"popstate",
		"swup:visit:start",
	]) {
		window.addEventListener(event, abort, {
			signal: pending.signal,
			passive: true,
		});
	}
	return pending;
}

async function scrollToIncomingHeading(
	heading: HTMLElement,
	pending = watchScrollIntent(),
) {
	if (pending.signal.aborted) return;
	const entrances = Array.from(
		document.querySelectorAll("main, #content-wrapper, .custom-md"),
	).flatMap((element) => element.getAnimations());
	await Promise.allSettled([
		document.fonts.ready,
		...entrances.map((animation) => animation.finished),
	]);
	if (pending.signal.aborted) return;
	pending.abort();
	if (!heading.isConnected || findHeading(location.hash) !== heading) return;
	revealHeadingNavbar(location.hash);
	heading.scrollIntoView({ behavior: "auto" });
}

function revealRestoredHeading() {
	const heading = findHeading(location.hash);
	if (!heading) return;
	// A reader may have moved away from the URL's chapter before leaving.
	const top = heading.getBoundingClientRect().top;
	if (top >= 0 && top < window.innerHeight) revealHeadingNavbar(location.hash);
}

function revealHeadingNavbar(hash: string) {
	const heading = findHeading(hash);
	if (!navbar || !heading) return;
	navbar.classList.add("toc-pinned");
	setNavbarHidden(false);
	travel = 0;
	headingTarget = heading;
	trackHeadingScroll();
}

const revealCurrentHeading = () => revealHeadingNavbar(window.location.hash);
document.addEventListener("toc:navigate", revealCurrentHeading);
window.addEventListener("hashchange", revealCurrentHeading);

function headingOffset(heading: HTMLElement) {
	const margin = Number.parseFloat(getComputedStyle(heading).scrollMarginTop);
	return heading.getBoundingClientRect().top - margin;
}

// Keep a reference to the block being read, not a pixel offset that becomes
// obsolete when the article rewraps. Sample once at rest, never during scroll.
function readingBlock() {
	// Sample just below the navbar, at a similar height in both orientations.
	const bar = navbar?.offsetHeight ?? 0;
	// A point in a paragraph or heading margin can hit the surrounding section.
	for (const y of [bar * 1.5, bar * 2, bar * 2.5, bar * 3]) {
		const element = document
			.elementFromPoint(window.innerWidth / 2, y)
			?.closest(
				".ec-line, .expressive-code, tr, li, p, img, h1, h2, h3, h4, h5, h6",
			);
		if (element?.closest(".custom-md"))
			return { element, top: element.getBoundingClientRect().top };
	}
}

let anchor: { element: Element; top?: number; restoredY?: number } | undefined;

function entranceAnimations() {
	return Array.from(
		document.querySelectorAll("main, #content-wrapper, .custom-md"),
	).flatMap((element) =>
		element
			.getAnimations()
			.filter((animation) => animation.playState === "running"),
	);
}

function sampleReadingAnchor() {
	const article = document.getElementById("post-container");
	const heading = findHeading(location.hash);
	if (heading && Math.abs(headingOffset(heading)) < 2) {
		anchor = { element: heading };
		return;
	}
	anchor = article && window.scrollY > 0 ? readingBlock() : undefined;
}

async function refreshReadingAnchor(visit?: unknown, sampled = false) {
	anchorRefreshIntent?.abort();
	if (resizing || !canRecordScroll()) return;
	// Immediate fallback if rotation happens before entrance animations end.
	if (!sampled) sampleReadingAnchor();
	const entrances = entranceAnimations();
	if (!entrances.length && document.fonts.status === "loaded") return;
	const pending = watchScrollIntent(visit);
	anchorRefreshIntent = pending;
	window.addEventListener("resize", () => pending.abort(), {
		signal: pending.signal,
		passive: true,
	});
	pending.signal.addEventListener("abort", () => {
		if (anchorRefreshIntent === pending) anchorRefreshIntent = null;
	});
	await Promise.allSettled([
		document.fonts.ready,
		...entrances.map((animation) => animation.finished),
	]);
	if (pending.signal.aborted) return;
	await new Promise(requestAnimationFrame);
	if (pending.signal.aborted) return;
	pending.abort();
	if (visit && window.swup?.visit !== visit) return;
	if (resizing || !canRecordScroll()) return;
	sampleReadingAnchor();
}
// A jump into skipped code may expose only the placeholder at scrollend.
// Once that block renders, remember the visible line for the next rotation.
document.addEventListener(
	"contentvisibilityautostatechange",
	(event) => {
		if (
			event.target === anchor?.element &&
			!(event as ContentVisibilityAutoStateChangeEvent).skipped
		)
			anchor = readingBlock();
	},
	true,
);

let viewport = { width: window.innerWidth, height: window.innerHeight };
interface ResizeState {
	from: typeof viewport;
	mark: NonNullable<typeof anchor>;
	intent: AbortController;
	pending: boolean;
}
let resizing: ResizeState | undefined;

async function restoreAfterResize() {
	const { innerWidth: width, innerHeight: height } = window;
	const prior = resizing;
	// The two axes can settle separately and browser chrome can change the
	// final size. Only follow height once the width is nearer the old height.
	const nearRotatedWidth = (from: typeof viewport) =>
		Math.abs(width - from.height) < Math.abs(width - from.width);
	const continuing =
		prior &&
		(prior.pending ||
			Math.abs(width - prior.from.height) <
				Math.abs(viewport.width - prior.from.height) ||
			(nearRotatedWidth(prior.from) &&
				Math.abs(height - prior.from.width) <
					Math.abs(viewport.height - prior.from.width)));
	if (width === viewport.width && !continuing) return;
	const from = continuing ? prior.from : viewport;
	const mark = continuing ? prior.mark : anchor;
	viewport = { width, height };
	prior?.intent.abort();
	if (!mark?.element.isConnected) return;
	const { element, top } = mark;
	const wasLandscape = from.width > from.height;
	const isLandscape = width > height;
	// A turn grows the short side and shrinks the long side. The width
	// can move first, so keep the mark but wait for both axes to change.
	const towardSwap = wasLandscape
		? width < from.width && height >= from.height
		: width > from.width && height <= from.height;
	const pending =
		!!prior?.pending ||
		top === undefined ||
		(towardSwap && height !== from.height && isLandscape !== wasLandscape);
	if (!pending && !towardSwap && !nearRotatedWidth(from)) return;
	const intent = watchScrollIntent();
	resizing = { from, mark, intent, pending };
	intent.signal.addEventListener("abort", () => {
		resizing = undefined;
	});
	if (!pending) return;
	// Images resize first, then initCodeVisibility measures the rewrapped
	// blocks in the frame following ResizeObserver delivery.
	await new Promise<void>((resolve) => {
		const layout = new ResizeObserver(() => {
			layout.disconnect();
			requestAnimationFrame(() => resolve());
		});
		layout.observe(document.documentElement);
	});
	await document.fonts.ready;
	await new Promise(requestAnimationFrame);
	if (intent.signal.aborted) return;
	resizing.pending = false;
	if (width === from.width || (width === from.height && height === from.width))
		intent.abort();
	if (!element.isConnected) return;
	let delta: number;
	if (top === undefined) {
		const heading = findHeading(location.hash);
		if (element !== heading) return;
		delta = headingOffset(heading);
		revealCurrentHeading();
	} else {
		delta = element.getBoundingClientRect().top - top;
	}
	if (Math.abs(delta) >= 1)
		window.scrollTo({ top: window.scrollY + delta, behavior: "instant" });
	// A quick turn back should use the same line, even if reflow put a
	// different line under the sampling point at our own scrollend.
	if (top !== undefined) anchor = { element, top, restoredY: window.scrollY };
}
window.addEventListener("resize", restoreAfterResize);

document.addEventListener("scrollend", () => {
	if (!canRecordScroll()) return;
	// Some engines reload at the top or at the fragment after the reader
	// moved on. Keep the settled position on that history entry only.
	const article = document.getElementById("post-container");
	snapshotReading(true);
	// Only follow a fragment still aligned at the end of the scroll.
	const heading = findHeading(location.hash);
	if (heading && Math.abs(headingOffset(heading)) < 2) {
		anchor = { element: heading };
		if (heading === headingTarget) {
			finishHeadingScroll();
		} else if (navbar?.classList.contains("toc-pinned")) {
			// A long frame can fire the fallback before the last scroll event.
			// Don't count the remaining chapter jump as a downward swipe.
			lastScrollTop = window.scrollY;
		}
	} else if (
		anchor?.restoredY !== window.scrollY ||
		!anchor.element.isConnected
	) {
		anchor = article && window.scrollY > 0 ? readingBlock() : undefined;
		if (anchor && entranceAnimations().length) {
			void refreshReadingAnchor();
		}
	}
});
function interruptReadingScroll() {
	// Input can arrive after the viewport changes but before resize fires.
	// The next scrollend will sample the reader's new position.
	anchor = undefined;
	anchorRefreshIntent?.abort();
	resizing?.intent.abort();
	finishHeadingScroll();
}
window.addEventListener("touchmove", interruptReadingScroll, { passive: true });
window.addEventListener("wheel", interruptReadingScroll, { passive: true });
window.addEventListener("keydown", ({ key }) => {
	if (/^(PageDown|PageUp|ArrowUp|ArrowDown|Home|End| )$/.test(key))
		interruptReadingScroll();
});

function initScrollPosition() {
	const heading = findHeading(location.hash);
	const navigation = performance.getEntriesByType("navigation")[0] as
		| PerformanceNavigationTiming
		| undefined;
	if (navigation?.type === "navigate") {
		if (!heading) return;
		revealCurrentHeading();
		void scrollToIncomingHeading(heading);
		return;
	}
	const reading = history.state?.reading;
	if (!reading && !heading) return;
	const pending = watchScrollIntent();
	window.addEventListener(
		"pageshow",
		() => {
			requestAnimationFrame(async () => {
				await document.fonts.ready;
				// Let the first code-height measurement finish before restoring.
				if (navigation?.type === "reload" && reading)
					await new Promise(requestAnimationFrame);
				if (pending.signal.aborted) return;
				pending.abort();
				// The scrollbar focus probe can still have a pending scroll
				// even when the browser already reports the saved offset.
				if (
					navigation?.type === "reload" &&
					reading?.hash === location.hash &&
					reading.width === window.innerWidth
				) {
					window.scrollTo({ top: reading.top, behavior: "instant" });
				}
				revealRestoredHeading();
				void refreshReadingAnchor();
			});
		},
		{ once: true },
	);
}
initScrollPosition();
document.addEventListener("astro:before-swap", () => {
	cleanupCodeVisibility();
	anchor = undefined;
	anchorRefreshIntent?.abort();
	releaseOverlayHold();
	finishHeadingScroll();
	navbar?.classList.remove("toc-pinned");
	// History visits skip Swup's transition classes. Let the browser restore
	// the destination before revealing its controls in the next frame.
	const root = document.documentElement;
	if (root.classList.contains("is-changing") || activeVisit) return;
	root.setAttribute("data-restoring", "");
	requestAnimationFrame(() => {
		scrollFunction();
		root.removeAttribute("data-restoring");
	});
});

function scrollFunction() {
	scrollFrame = 0;
	if (activeTouchId !== null) {
		deferredScrollSync = true;
		return;
	}
	const scrollTop = Math.max(
		window.scrollY,
		document.body.scrollTop,
		document.documentElement.scrollTop,
	);
	if (canRecordScroll()) snapshotReading(false);
	const bannerHeight = window.innerHeight * (BANNER_HEIGHT_HOME / 100);
	const backToTopThreshold = mobile.matches
		? window.innerWidth * 0.75
		: bannerHeight;
	const toc = document.getElementById("toc-wrapper");

	if (backToTopBtn) {
		// Separate thresholds prevent flicker on small scroll reversals near the banner.
		const threshold = backToTopBtn.inert
			? backToTopThreshold
			: backToTopThreshold * 0.75;
		// Don't show the outgoing page's arrow above the incoming article's TOC.
		if (pageTopScroll && window.swup?.visit.done) pageTopScroll = null;
		const hidden = pageTopScroll !== null || scrollTop <= threshold;
		if (backToTopBtn.inert !== hidden) {
			backToTopBtn.inert = hidden;
			animatingOverlays.add(backToTopBtn);
		}
	}

	if (bannerEnabled && toc && !toc.hasAttribute("data-sidebar-toc")) {
		if (scrollTop > bannerHeight) {
			toc.classList.remove("toc-hide");
		} else {
			toc.classList.add("toc-hide");
		}
	}

	if (!navbar) return;
	// A chapter jump should not count as a downward swipe. Keep updating the
	// back-to-top button above, then resume normal hiding on the next scroll.
	const delta = scrollTop - lastScrollTop;
	lastScrollTop = scrollTop;
	if (headingTarget) {
		trackHeadingScroll();
		return;
	}
	if (!delta && navbar.classList.contains("toc-pinned")) return;
	if (mobile.matches) {
		// Accumulate movement in a single direction to ignore small finger jitters.
		if (delta * travel < 0) travel = 0;
		travel += delta;
		if (
			scrollTop <= navbar.offsetHeight ||
			navbar.querySelector(
				'input:focus, :focus-visible, [aria-expanded="true"]',
			)
		) {
			setNavbarHidden(false);
			travel = 0;
		} else if (Math.abs(travel) >= 16) {
			setNavbarHidden(travel > 0);
			navbar.classList.toggle("toc-pinned", false);
			travel = 0;
		}
		return;
	}
	if (bannerEnabled) {
		const NAVBAR_HEIGHT = 72;
		const MAIN_PANEL_EXCESS_HEIGHT = MAIN_PANEL_OVERLAPS_BANNER_HEIGHT * 16; // The height the main panel overlaps the banner
		const threshold =
			bannerHeight - NAVBAR_HEIGHT - MAIN_PANEL_EXCESS_HEIGHT - 16;
		if (scrollTop >= threshold) {
			setNavbarHidden(true);
		} else {
			setNavbarHidden(false);
			navbar.classList.remove("toc-pinned");
		}
	}
}

function scheduleScroll() {
	if (scrollFrame) return;
	scrollFrame = requestAnimationFrame(scrollFunction);
}

function updateBannerHeightExtend() {
	// calculate the --banner-height-extend, which needs to be a multiple of 4 to avoid blurry text
	let offset = Math.floor(window.innerHeight * (BANNER_HEIGHT_EXTEND / 100));
	offset = offset - (offset % 4);
	document.documentElement.style.setProperty(
		"--banner-height-extend",
		`${offset}px`,
	);
}

mobile.addEventListener("change", () => {
	releaseOverlayHold();
	finishHeadingScroll();
	lastScrollTop = 0;
	travel = 0;
	setNavbarHidden(false);
	navbar?.classList.remove("toc-pinned");
	scheduleScroll();
});
window.addEventListener("scroll", scheduleScroll, { passive: true });
window.addEventListener("resize", updateBannerHeightExtend, { passive: true });
window.addEventListener("resize", scheduleScroll, { passive: true });
window.addEventListener("pageshow", scheduleScroll);
scheduleScroll();
