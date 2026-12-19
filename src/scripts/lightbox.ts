import PhotoSwipeLightbox from "photoswipe/lightbox";
import photoswipeCssUrl from "photoswipe/style.css?url";

const GALLERY_CONTAINER = "#swup-container";
const GALLERY_ITEM_SELECTOR =
	"#post-cover img:not([data-no-zoom]), .custom-md img:not([data-no-zoom]):not(table img)";

let lightbox: PhotoSwipeLightbox | null = null;
let pswpPromise: Promise<typeof import("photoswipe")> | null = null;
let pendingCloseController: AbortController | null = null;
let requestActiveClose: ((instant?: boolean) => void) | null = null;

function ensurePhotoSwipeStyles(): Promise<void> {
	if (document.querySelector(`link[data-pswp-styles="true"]`)) {
		return Promise.resolve();
	}
	return new Promise((resolve) => {
		const link = document.createElement("link");
		link.rel = "stylesheet";
		link.href = photoswipeCssUrl;
		link.dataset.pswpStyles = "true";
		link.onload = () => resolve();
		link.onerror = () => resolve();
		document.head.appendChild(link);
	});
}

function loadPhotoSwipeModule() {
	if (!pswpPromise) {
		pswpPromise = Promise.all([
			ensurePhotoSwipeStyles(),
			import("photoswipe"),
		]).then(([, module]) => module);
	}
	return pswpPromise;
}

function destroyPhotoSwipe() {
	pendingCloseController?.abort();
	pendingCloseController = null;
	if (lightbox?.pswp && !lightbox.pswp.opener.isOpen && requestActiveClose) {
		requestActiveClose(true);
		if (lightbox.pswp.element) {
			lightbox.pswp.element.style.visibility = "hidden";
		}
	}
	lightbox?.destroy();
	lightbox = null;
	requestActiveClose = null;
}

function createPhotoSwipe() {
	destroyPhotoSwipe();
	const container = document.querySelector(GALLERY_CONTAINER);
	if (!container?.querySelector(GALLERY_ITEM_SELECTOR)) return;

	const padding = { top: 20, bottom: 20, left: 20, right: 20 };
	const currentLightbox = new PhotoSwipeLightbox({
		gallery: GALLERY_CONTAINER,
		children: GALLERY_ITEM_SELECTOR,
		pswpModule: loadPhotoSwipeModule,
		closeSVG:
			'<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M480-424 284-228q-11 11-28 11t-28-11q-11-11-11-28t11-28l196-196-196-196q-11-11-11-28t11-28q11-11 28-11t28 11l196 196 196-196q11-11 28-11t28 11q11 11 11 28t-11 28L536-480l196 196q11 11 11 28t-11 28q-11 11-28 11t-28-11L480-424Z"/></svg>',
		zoomSVG:
			'<svg xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="#ffffff"><path d="M340-540h-40q-17 0-28.5-11.5T260-580q0-17 11.5-28.5T300-620h40v-40q0-17 11.5-28.5T380-700q17 0 28.5 11.5T420-660v40h40q17 0 28.5 11.5T500-580q0 17-11.5 28.5T460-540h-40v40q0 17-11.5 28.5T380-460q-17 0-28.5-11.5T340-500v-40Zm40 220q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l224 224q11 11 11 28t-11 28q-11 11-28 11t-28-11L532-372q-30 24-69 38t-83 14Zm0-80q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>',
		padding,
		wheelToZoom: true,
		arrowPrev: true,
		arrowNext: true,
		imageClickAction: "close",
		tapAction: "close",
		doubleTapAction: "zoom",
	});
	lightbox = currentLightbox;

	// Let PhotoSwipe fit the original image between the actual arrow buttons.
	// Measure at layout time only, including after a breakpoint or zoom change.
	currentLightbox.on("viewportSize", () => {
		const pswp = currentLightbox.pswp;
		if (!pswp?.element) return;
		const mouse = pswp.hasMouse || matchMedia("(any-hover: hover)").matches;
		const bounds =
			mouse && pswp.getNumItems() > 1
				? pswp.element
						.querySelector(".pswp__button--arrow:enabled")
						?.getBoundingClientRect()
				: null;
		// Either arrow can be disabled at the ends of a non-looping gallery.
		const gutter = bounds
			? bounds.width +
				2 * Math.min(bounds.left, pswp.viewportSize.x - bounds.right)
			: 0;
		const fits = gutter > 0 && 2 * gutter < pswp.viewportSize.x;
		pswp.options.padding = fits
			? { ...padding, left: gutter, right: gutter }
			: padding;
		pswp.element.toggleAttribute("data-arrow-gutters", fits);
	});
	// A mouse can join a touch-only session without a viewport resize.
	currentLightbox.on("pointerDown", ({ originalEvent }) => {
		const pswp = currentLightbox.pswp;
		if (pswp && !pswp.hasMouse && originalEvent.pointerType === "mouse") {
			pswp.mouseDetected();
			pswp.updateSize(true);
		}
	});
	// PhotoSwipe updates its zoom class only after an animated zoom finishes.
	currentLightbox.on("beforeZoomTo", ({ transitionDuration }) => {
		if (transitionDuration)
			currentLightbox.pswp?.element?.removeAttribute("data-image-fits");
	});
	currentLightbox.on("zoomPanUpdate", ({ slide }) => {
		slide.pswp.element?.toggleAttribute(
			"data-image-fits",
			slide.currZoomLevel <= slide.zoomLevels.initial,
		);
	});

	currentLightbox.addFilter("domItemData", (itemData, element) => {
		if (element instanceof HTMLImageElement) {
			const src = element.currentSrc || element.src;
			const attrW = Number(element.getAttribute("width"));
			const attrH = Number(element.getAttribute("height"));
			itemData.src = src;
			itemData.w = element.naturalWidth || attrW || window.innerWidth;
			itemData.h = element.naturalHeight || attrH || window.innerHeight;
			itemData.msrc = src;
			itemData.alt = element.alt;
		}

		return itemData;
	});

	currentLightbox.addFilter("thumbBounds", (thumbBounds, itemData) => {
		if (!thumbBounds)
			return undefined as unknown as NonNullable<typeof thumbBounds>;
		const el = itemData.element;
		if (!(el instanceof Element)) return thumbBounds;
		const rect = el.getBoundingClientRect();
		if (
			rect.bottom <= 0 ||
			rect.top >= window.innerHeight ||
			rect.width <= 0 ||
			rect.height <= 0
		) {
			return undefined as unknown as NonNullable<typeof thumbBounds>;
		}
		return thumbBounds;
	});

	pendingCloseController = new AbortController();
	window.addEventListener(
		"keydown",
		(event) => {
			if (event.key !== "Escape") return;
			if (currentLightbox.shouldOpen && !currentLightbox.pswp) {
				currentLightbox.shouldOpen = false;
			} else if (
				currentLightbox.pswp &&
				!currentLightbox.pswp.opener.isOpen &&
				requestActiveClose
			) {
				event.preventDefault();
				requestActiveClose();
			}
		},
		{ capture: true, signal: pendingCloseController.signal },
	);

	currentLightbox.on("afterInit", () => {
		const pswp = currentLightbox.pswp;
		if (!pswp) return;
		let pendingClose = false;
		let closeInstantly = false;
		let earlyPointer: PointerEvent | null = null;
		const moved = (start: PointerEvent, event: PointerEvent) =>
			Math.hypot(
				event.clientX - start.clientX,
				event.clientY - start.clientY,
			) >= 10;

		const requestClose = (instant = false) => {
			if (pswp.isDestroying) return;
			if (pswp.opener.isOpen) {
				if (instant) pswp.options.showHideAnimationType = "none";
				pswp.close();
				return;
			}
			pendingClose = true;
			if (instant) closeInstantly = true;
		};
		requestActiveClose = requestClose;

		const el = pswp.element;
		if (el) {
			el.addEventListener(
				"click",
				(event) => {
					if (pswp.opener.isOpen) return;
					const target = event.target as Element | null;
					const nonCloseBtn = target?.closest(
						".pswp__button:not(.pswp__button--close)",
					);
					if (!nonCloseBtn) {
						event.preventDefault();
						event.stopPropagation();
						requestClose();
					}
				},
				{ capture: true },
			);
			el.addEventListener(
				"pointerdown",
				(event) => {
					if (!pswp.opener.isOpening) return;
					const target = event.target as Element | null;
					if (
						!event.isPrimary ||
						target?.closest(".pswp__button:not(.pswp__button--close)")
					) {
						earlyPointer = null;
						return;
					}
					earlyPointer = event;
				},
				{ capture: true },
			);
			el.addEventListener(
				"pointermove",
				(event) => {
					if (
						earlyPointer?.pointerId === event.pointerId &&
						moved(earlyPointer, event)
					) {
						earlyPointer = null;
					}
				},
				{ capture: true },
			);
			el.addEventListener(
				"pointerup",
				(event) => {
					if (earlyPointer?.pointerId !== event.pointerId) return;
					const start = earlyPointer;
					earlyPointer = null;
					if (!moved(start, event)) requestClose();
				},
				{ capture: true },
			);
			el.addEventListener(
				"pointercancel",
				(event) => {
					if (earlyPointer?.pointerId === event.pointerId) earlyPointer = null;
				},
				{ capture: true },
			);
		}

		pswp.on("openingAnimationEnd", () => {
			if (pendingClose) {
				if (closeInstantly) pswp.options.showHideAnimationType = "none";
				pswp.close();
			} else if (earlyPointer) {
				// PhotoSwipe just bound its gestures and missed the initial press.
				pswp.gestures.onPointerDown(earlyPointer);
			}
			earlyPointer = null;
		});

		pswp.on("destroy", () => {
			if (requestActiveClose === requestClose) requestActiveClose = null;
		});
	});

	currentLightbox.init();
}

createPhotoSwipe();

export function setupPhotoSwipe() {
	if (!window.swup?.hooks) return;

	window.swup.hooks.on("page:view", createPhotoSwipe);
	window.swup.hooks.on("content:replace", destroyPhotoSwipe, {
		before: true,
	});
}
