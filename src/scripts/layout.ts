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
		visit.scroll.reset = false;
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
		visit.meta.heading = heading;
		visit.scroll.target = false;
		visit.scroll.reset = false;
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
		if (visit.meta.heading instanceof HTMLElement) {
			void scrollToIncomingHeading(visit.meta.heading);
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

async function scrollToIncomingHeading(heading: HTMLElement) {
	const pending = new AbortController();
	for (const event of ["pointerdown", "keydown", "wheel", "touchstart"]) {
		window.addEventListener(event, () => pending.abort(), {
			signal: pending.signal,
			passive: true,
		});
	}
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
	navbar.classList.remove("navbar-hidden");
	travel = 0;
	headingTarget = heading;
	trackHeadingScroll();
}

const revealCurrentHeading = () => revealHeadingNavbar(window.location.hash);
document.addEventListener("toc:navigate", revealCurrentHeading);
window.addEventListener("hashchange", revealCurrentHeading);
document.addEventListener("scrollend", () => {
	if (pageTopScroll && window.swup?.visit.done) {
		pageTopScroll = null;
		scheduleScroll();
	}
	// On reload some engines jump back to the fragment even after the reader
	// moved on. Keep the last settled position on that history entry only.
	if (
		location.hash &&
		findHeading(location.hash) &&
		!document.documentElement.classList.contains("is-changing")
	) {
		const reading = {
			hash: location.hash,
			width: window.innerWidth,
			top: window.scrollY,
		};
		history.replaceState({ ...history.state, reading }, "");
	}
	// An interrupted jump can send its scrollend after the next jump starts.
	if (!headingTarget) return;
	const margin = Number.parseFloat(
		getComputedStyle(headingTarget).scrollMarginTop,
	);
	if (Math.abs(headingTarget.getBoundingClientRect().top - margin) < 2) {
		finishHeadingScroll();
	}
});
window.addEventListener("touchmove", finishHeadingScroll, { passive: true });
window.addEventListener("wheel", finishHeadingScroll, { passive: true });
function initHeading() {
	const heading = findHeading(location.hash);
	if (!heading) return;
	const navigation = performance.getEntriesByType("navigation")[0] as
		| PerformanceNavigationTiming
		| undefined;
	if (navigation?.type === "navigate") {
		revealCurrentHeading();
		void scrollToIncomingHeading(heading);
		return;
	}
	const reading = history.state?.reading;
	window.addEventListener(
		"pageshow",
		() => {
			requestAnimationFrame(() => {
				if (!heading.isConnected) return;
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
initHeading();
document.addEventListener("astro:before-swap", () => {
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
		if (
			pageTopScroll &&
			window.swup?.visit.done &&
			(scrollTop <= 0 || scrollTop > lastScrollTop)
		)
			pageTopScroll = null;
		const hidden = pageTopScroll !== null || scrollTop <= threshold;
		if (backToTopBtn.inert !== hidden) backToTopBtn.inert = hidden;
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
			navbar.classList.remove("navbar-hidden");
			travel = 0;
		} else if (Math.abs(travel) >= 16) {
			navbar.classList.toggle("navbar-hidden", travel > 0);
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
			navbar.classList.add("navbar-hidden");
		} else {
			navbar.classList.remove("navbar-hidden", "toc-pinned");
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
	finishHeadingScroll();
	lastScrollTop = 0;
	travel = 0;
	navbar?.classList.remove("navbar-hidden", "toc-pinned");
	scheduleScroll();
});
window.addEventListener("scroll", scheduleScroll, { passive: true });
window.addEventListener("resize", updateBannerHeightExtend, { passive: true });
window.addEventListener("resize", scheduleScroll, { passive: true });
window.addEventListener("pageshow", scheduleScroll);
scheduleScroll();
