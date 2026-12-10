const VIEWPORT_MARGIN = 150;
const HUGE_CODE_LINE_THRESHOLD = 40;
const RESTORE_DELAY_MS = 160;
const RESTORE_WEIGHT_BUDGET = 30;

const deferredQueue: HTMLElement[] = [];
let deferring = false;
let deferScrollY = 0;
let restoreDelayTimer: ReturnType<typeof setTimeout> | undefined;
let restoreIdleId = 0;
let restoreFrameId = 0;
let listenersAttached = false;

function restoreElement(el: HTMLElement) {
	el.classList.remove("cv-defer");
	el.style.removeProperty("--cv-defer-height");
}

function cancelScheduledRestore() {
	if (restoreDelayTimer !== undefined) {
		clearTimeout(restoreDelayTimer);
		restoreDelayTimer = undefined;
	}
	if (restoreIdleId && typeof window.cancelIdleCallback === "function") {
		window.cancelIdleCallback(restoreIdleId);
		restoreIdleId = 0;
	}
	if (restoreFrameId) {
		cancelAnimationFrame(restoreFrameId);
		restoreFrameId = 0;
	}
}

function detachInterruptListeners() {
	if (!listenersAttached) return;
	listenersAttached = false;
	window.removeEventListener("scroll", handleInterruptScroll);
	window.removeEventListener("wheel", flushDeferredPostContent);
	window.removeEventListener("touchstart", flushDeferredPostContent);
	document.removeEventListener("click", handleTocClick, true);
	document.removeEventListener("astro:before-swap", flushDeferredPostContent);
}

function handleInterruptScroll() {
	if (Math.abs(window.scrollY - deferScrollY) > 2) {
		flushDeferredPostContent();
	}
}

function handleTocClick(event: Event) {
	const target = event.target;
	if (target instanceof Element && target.closest("#toc")) {
		flushDeferredPostContent();
	}
}

function attachInterruptListeners() {
	if (listenersAttached) return;
	listenersAttached = true;
	deferScrollY = window.scrollY;
	window.addEventListener("scroll", handleInterruptScroll, { passive: true });
	window.addEventListener("wheel", flushDeferredPostContent, { passive: true });
	window.addEventListener("touchstart", flushDeferredPostContent, {
		passive: true,
	});
	document.addEventListener("click", handleTocClick, true);
	document.addEventListener("astro:before-swap", flushDeferredPostContent);
}

export function flushDeferredPostContent() {
	cancelScheduledRestore();
	while (deferredQueue.length > 0) {
		const el = deferredQueue.pop();
		if (el) restoreElement(el);
	}
	deferring = false;
	detachInterruptListeners();
}

function scheduleNextRestoreChunk() {
	if (deferredQueue.length === 0) {
		deferring = false;
		detachInterruptListeners();
		return;
	}

	const runChunk = () => {
		restoreIdleId = 0;
		restoreFrameId = 0;
		let usedWeight = 0;

		// Spread style/paint restoration across frames by element weight
		// (removing a class is fast in JS, while browser render work happens at frame commit).
		while (deferredQueue.length > 0 && usedWeight < RESTORE_WEIGHT_BUDGET) {
			const el = deferredQueue.shift();
			if (el?.isConnected) {
				restoreElement(el);
				usedWeight += el.classList.contains("ec-line") ? 1 : 15;
			}
		}

		scheduleNextRestoreChunk();
	};

	if (typeof window.requestIdleCallback === "function") {
		restoreIdleId = window.requestIdleCallback(runChunk, { timeout: 250 });
	} else {
		restoreFrameId = requestAnimationFrame(runChunk);
	}
}

function scheduleRestore() {
	cancelScheduledRestore();
	restoreDelayTimer = setTimeout(() => {
		restoreDelayTimer = undefined;
		scheduleNextRestoreChunk();
	}, RESTORE_DELAY_MS);
}

export function deferOffscreenPostContent() {
	const md = document.querySelector<HTMLElement>("#post-container .custom-md");
	if (!md) return;

	// If already deferring (e.g. continuous hue slider drag), just extend the restore timer.
	if (deferring) {
		scheduleRestore();
		return;
	}

	const vh = window.innerHeight || 900;
	const topCutoff = -VIEWPORT_MARGIN;
	const bottomCutoff = vh + VIEWPORT_MARGIN;

	const sections = Array.from(md.children).filter(
		(child): child is HTMLElement => child.tagName === "SECTION",
	);
	const codeBlocks = Array.from(
		md.querySelectorAll<HTMLElement>(".expressive-code"),
	);

	// Phase 1: Batched DOM reads (before any writes, so zero layout thrashing)
	const deferredSectionsBelow = new Set<HTMLElement>();
	const toDefer: Array<{ el: HTMLElement; height: number }> = [];

	for (const section of sections) {
		const rect = section.getBoundingClientRect();
		// Defer entire sections strictly below the viewport (never affects current scrollY).
		if (rect.top > bottomCutoff && rect.height > 0) {
			deferredSectionsBelow.add(section);
			toDefer.push({ el: section, height: rect.height });
		}
	}

	const hugeVisibleCodeBlocks: HTMLElement[] = [];
	for (const block of codeBlocks) {
		const parentSection = block.closest<HTMLElement>(".custom-md > section");
		if (parentSection && deferredSectionsBelow.has(parentSection)) continue;

		const rect = block.getBoundingClientRect();
		if (rect.height <= 0) continue;

		if (rect.bottom < topCutoff || rect.top > bottomCutoff) {
			// Off-screen code blocks above/below viewport have no cross-boundary margin collapse.
			toDefer.push({ el: block, height: rect.height });
		} else {
			hugeVisibleCodeBlocks.push(block);
		}
	}

	// For any huge code block currently intersecting the viewport (e.g. 300+ lines),
	// defer its off-screen lines so only visible lines repaint immediately.
	for (const block of hugeVisibleCodeBlocks) {
		const lines = block.querySelectorAll<HTMLElement>("pre.wrap .ec-line");
		if (lines.length <= HUGE_CODE_LINE_THRESHOLD) continue;
		for (const line of lines) {
			const rect = line.getBoundingClientRect();
			if (rect.height <= 0) continue;
			if (rect.bottom < topCutoff || rect.top > bottomCutoff) {
				toDefer.push({ el: line, height: rect.height });
			}
		}
	}

	if (toDefer.length === 0) return;

	// Phase 2: Batched DOM writes
	deferring = true;
	for (const { el, height } of toDefer) {
		el.style.setProperty("--cv-defer-height", `${height}px`);
		el.classList.add("cv-defer");
		deferredQueue.push(el);
	}

	attachInterruptListeners();
	scheduleRestore();
}
