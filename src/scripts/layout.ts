import "./navbar";
import "./mobile-toc";
import "./code-copy";
import fallbackFontsCssUrl from "../styles/fonts-fallback.css?url";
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

// Keep offscreen syntax highlighting out of the paint work for touch controls.
// Measure before enabling skipping so anchors and scroll restoration still use
// the full article height, including wrapped lines.
async function initCodeVisibility() {
	codeObserver?.disconnect();
	codeObserver = null;
	if (
		!window.matchMedia("(hover: none)").matches ||
		!CSS.supports("contain-intrinsic-block-size", "1px")
	)
		return;
	const article = document.querySelector(".custom-md");
	const blocks = article?.querySelectorAll<HTMLElement>(".expressive-code");
	if (!article || !blocks?.length) return;

	// Fallback fonts can change the number of lines in a wrapped code block.
	await document.fonts.ready;
	if (!article.isConnected) return;

	const measure = () => {
		if (!article.isConnected) return;
		// A change in text width can rewrap every line, even offscreen.
		for (const block of blocks) block.style.contentVisibility = "";
		const heights = Array.from(blocks, (b) => b.getBoundingClientRect().height);
		blocks.forEach((block, i) => {
			if (!heights[i] || block.querySelector("details")) return;
			block.style.containIntrinsicBlockSize = `${heights[i]}px`;
			block.style.contentVisibility = "auto";
		});
	};
	let width = 0;
	codeObserver = new ResizeObserver(([{ contentRect }]) => {
		if (!contentRect.width || contentRect.width === width) return;
		width = contentRect.width;
		requestAnimationFrame(measure);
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

let swupHooksRegistered = false;
let pageTopScroll: { from: string; top: number } | null = null;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function retainCodeStyle(page: Document) {
	const style = page.querySelector('.expressive-code > link[rel="stylesheet"]');
	if (style) page.head.append(style);
}

function setupSwup() {
	if (swupHooksRegistered || !window.swup?.hooks) return;
	swupHooksRegistered = true;
	setupPhotoSwipe();
	setupMarkdownImageLayout(window.swup);

	window.swup.hooks.on("link:click", () => {
		// Remove the delay for the first time page load.
		document.documentElement.style.setProperty("--content-delay", "0ms");
		scrollFunction();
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
		pageTopScroll = { from: visit.from.url, top: window.scrollY };
		// This only animates the outgoing page. Its scroll range can shrink
		// mid-flight, so let Swup reset the new page before it fades in.
		window.scrollTo({ top: 0, behavior: "smooth" });
	});

	// Keep the stylesheet from the first page too. Otherwise the first Back
	// can restore the scroll offset while WebKit is still loading the article.
	retainCodeStyle(document);
	window.swup.hooks.before(
		"content:replace",
		({ to }) => {
			if (to.document) retainCodeStyle(to.document);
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
			history.pushState(history.state, "", hash);
		}
	});

	// In-article links and the permalink beside each heading use Swup, which
	// updates history without firing hashchange.
	window.swup.hooks.before("scroll:anchor", (_, { hash }) => {
		revealHeadingNavbar(hash);
	});

	window.swup.hooks.on("content:replace", () => {
		initKatexScrollbars();
		syncPageSidebarState();
	});
	window.swup.hooks.on("visit:start", (visit) => {
		// Back can arrive while the old native scroll is still running. Stop
		// it before the browser restores history, then use the original offset.
		if (visit.history.popstate && pageTopScroll?.from === visit.to.url) {
			visit.meta.returnTop = pageTopScroll.top;
			window.scrollTo({ top: window.scrollY, behavior: "instant" });
		}
		pageTopScroll = null;
		// Keep enough document height for Swup's scroll restoration.
		document.getElementById("page-height-extend")?.classList.remove("hidden");
		document.getElementById("toc-wrapper")?.classList.add("toc-not-ready");
	});

	window.swup.hooks.on("visit:end", (visit) => {
		void initCodeVisibility();
		document.getElementById("page-height-extend")?.classList.add("hidden");
		document.getElementById("toc-wrapper")?.classList.remove("toc-not-ready");
		scrollFunction();
		// WebKit may finish scrolling before Swup processes a queued Back.
		if (pageTopScroll) scheduleScroll();
		const top = visit.meta.returnTop;
		if (visit.history.popstate) {
			requestAnimationFrame(() => {
				if (window.swup?.visit !== visit) return;
				if (typeof top === "number")
					window.scrollTo({ top, behavior: "instant" });
				revealRestoredHeading();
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
	let swupWaitAttempts = 0;
	const swupWait = window.setInterval(() => {
		if (window.swup?.hooks) {
			window.clearInterval(swupWait);
			setupSwup();
		} else if (++swupWaitAttempts >= 200) {
			window.clearInterval(swupWait);
		}
	}, 50);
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
function watchScrollIntent() {
	const pending = new AbortController();
	for (const event of [
		"pointerdown",
		"keydown",
		"wheel",
		"touchstart",
		"popstate",
		"swup:visit:start",
	]) {
		window.addEventListener(event, () => pending.abort(), {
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
	// A point in a paragraph margin can hit the surrounding section.
	for (const y of [bar * 1.5, bar * 2]) {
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
	if (resizing?.pending) return;
	if (document.documentElement.classList.contains("is-changing")) return;
	// Some engines reload at the top or at the fragment after the reader
	// moved on. Keep the settled position on that history entry only.
	const article = document.getElementById("post-container");
	if (article) {
		const reading = {
			hash: location.hash,
			width: window.innerWidth,
			top: window.scrollY,
		};
		history.replaceState({ ...history.state, reading }, "");
	}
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
	}
});
function interruptReadingScroll() {
	// Input can arrive after the viewport changes but before resize fires.
	// The next scrollend will sample the reader's new position.
	anchor = undefined;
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
			});
		},
		{ once: true },
	);
}
initScrollPosition();
document.addEventListener("astro:before-swap", () => {
	anchor = undefined;
	releaseOverlayHold();
	finishHeadingScroll();
	navbar?.classList.remove("toc-pinned");
	// History visits skip Swup's transition classes. Let the browser restore
	// the destination before revealing its controls in the next frame.
	const root = document.documentElement;
	if (root.classList.contains("is-changing")) return;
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
