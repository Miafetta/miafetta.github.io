import {
	restoreArticleSections,
	suspendOffscreenSections,
} from "./article-visibility";

// One persistent dialog. Copy only the rendered links so numbering and nesting
// stay in sync with the desktop TOC without a second scroll observer.
const trigger = document.querySelector<HTMLButtonElement>(
	"#mobile-toc-trigger",
);
const sheet = document.querySelector<HTMLDialogElement>("#mobile-toc");
if (trigger && sheet) setupContents(trigger, sheet);

function setupContents(button: HTMLButtonElement, dialog: HTMLDialogElement) {
	const list = dialog.querySelector("nav");
	const handle = dialog.querySelector<HTMLElement>(".toc-handle");
	if (!list || !handle) return;
	const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
	let drag: {
		id: number;
		y: number;
		time: number;
		height: number;
		offset: number;
	} | null = null;
	let session = 0;
	let reopenPointer: number | null = null;
	let ignoreReopenClick = false;

	const isOverButton = (x: number, y: number) => {
		if (button.hidden) return false;
		const rect = button.getBoundingClientRect();
		return (
			x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
		);
	};

	const resetDrag = () => {
		drag = null;
		dialog.removeAttribute("data-dragging");
		dialog.style.removeProperty("--drag-y");
	};

	// A :has() scroll lock on html can restyle the whole article when
	// unrelated buttons change aria-expanded. Batch the lock with the dialog.
	const setExpanded = (open: boolean) => {
		document.documentElement.toggleAttribute("data-mobile-toc-open", open);
		button.setAttribute("aria-expanded", String(open));
	};

	const closeNow = () => {
		session++;
		ignoreReopenClick = false;
		resetDrag();
		dialog.removeAttribute("data-shown");
		setExpanded(false);
		try {
			// Some engines retain the modal top layer after external removal
			// of [open]. Native close() needs the attribute to release it.
			if (!dialog.open && dialog.matches(":modal")) dialog.open = true;
			dialog.close();
		} finally {
			restoreArticleSections();
			list.replaceChildren();
		}
	};

	// Native close() and direct changes to open can bypass our dismiss handler.
	// Read the current state so a queued notification cannot undo a reopen.
	const syncOpen = () => {
		const expanded = button.getAttribute("aria-expanded") === "true";
		if (dialog.open === expanded) return;
		if (dialog.open) setExpanded(true);
		else closeNow();
	};
	new MutationObserver(syncOpen).observe(dialog, { attributeFilter: ["open"] });

	const dismiss = async (target?: HTMLAnchorElement, immediate = false) => {
		if (!dialog.hasAttribute("data-shown")) return;
		if (immediate || reducedMotion.matches) {
			closeNow();
			if (target?.isConnected) target.click();
			return;
		}
		const current = session;
		dialog.removeAttribute("data-shown");
		resetDrag();
		// Keep the focus trap and page scroll lock through the exit transition.
		// A page swap or a wider viewport may cancel it and discard the target.
		const animations = dialog.getAnimations();
		await Promise.allSettled(animations.map((animation) => animation.finished));
		if (session !== current) return;
		closeNow();
		if (target?.isConnected) target.click();
	};

	const openSheet = () => {
		if (dialog.open || button.hidden) return;
		const entries = document.querySelectorAll<HTMLAnchorElement>("#toc a");
		if (!entries.length) return;
		const position = window.scrollY;
		session++;
		const opened = session;
		let current = 0;
		const threshold = window.innerHeight * 0.25;
		for (const [index, source] of entries.entries()) {
			const heading = document.getElementById(
				decodeURIComponent(source.hash.slice(1)),
			);
			if (!heading) continue;
			if (heading.getBoundingClientRect().top > threshold) break;
			current = index;
		}
		const links = Array.from(entries, (source) => {
			const link = source.cloneNode(true) as HTMLAnchorElement;
			// Use the article's own numbering in the badge, once per row.
			const number = link.dataset.number;
			const badge = link.firstElementChild;
			const title = link.lastElementChild;
			if (number && badge && title?.textContent.startsWith(number)) {
				badge.textContent = number.replace(/\.$/, "");
				title.textContent = title.textContent.slice(number.length).trimStart();
			}
			link.addEventListener("click", (event) => {
				if (
					event.button ||
					event.metaKey ||
					event.ctrlKey ||
					event.shiftKey ||
					event.altKey
				)
					return;
				event.preventDefault();
				// Reuse the desktop link's history and scroll behavior after unlocking.
				void dismiss(source);
			});
			return link;
		});
		links[current].setAttribute("aria-current", "location");
		suspendOffscreenSections();
		list.replaceChildren(...links);
		setExpanded(true);
		try {
			dialog.showModal();
		} finally {
			// Opening can throw or be canceled by beforetoggle.
			syncOpen();
		}
		if (!dialog.open) return;
		// Measuring the list commits the initial off-screen position before entry.
		const active = links[current];
		list.scrollTop =
			active.offsetTop -
			list.offsetTop -
			(list.clientHeight - active.offsetHeight) / 2;
		dialog.setAttribute("data-shown", "");
		// A smooth scroll to the top can still have a frame queued after showModal.
		// Hold the position used for the highlight, unless we already navigated.
		requestAnimationFrame(() => {
			if (session === opened && Math.abs(window.scrollY - position) >= 1) {
				window.scrollTo({ top: position, behavior: "instant" });
			}
		});
	};

	const reopen = () => {
		if (button.hidden) return false;
		if (dialog.open) {
			if (dialog.hasAttribute("data-shown")) return false;
			// Reverse the exit transition in place so we avoid a close + showModal restyle.
			session++;
			resetDrag();
			setExpanded(true);
			dialog.setAttribute("data-shown", "");
			return true;
		}
		openSheet();
		return dialog.open;
	};

	const desktop = window.matchMedia("(min-width: 1024px)");
	const sync = () => {
		button.hidden = desktop.matches || !document.querySelector("#toc a");
		if (button.hidden) {
			reopenPointer = null;
			if (dialog.open) closeNow();
		}
	};
	sync();
	desktop.addEventListener("change", sync);
	document.addEventListener("astro:after-swap", sync);
	document.addEventListener("astro:before-swap", () => {
		reopenPointer = null;
		closeNow();
	});
	// Back and Forward between chapters do not replace the page. Dismiss the
	// old highlight and release the scroll lock for the restored location.
	window.addEventListener("popstate", () => {
		if (dialog.open) void dismiss();
	});

	button.addEventListener("click", () => {
		if (button.hidden) return;
		if (dialog.open) {
			if (!dialog.hasAttribute("data-shown")) reopen();
			return;
		}
		openSheet();
	});

	window.addEventListener(
		"pointerdown",
		(event) => {
			if (!event.isPrimary) return;
			ignoreReopenClick = false;
			reopenPointer = null;
		},
		{ capture: true },
	);
	window.addEventListener(
		"keydown",
		() => {
			ignoreReopenClick = false;
		},
		{ capture: true },
	);
	dialog.addEventListener(
		"pointerdown",
		(event) => {
			if (
				!dialog.hasAttribute("data-shown") &&
				event.isPrimary &&
				event.button === 0 &&
				isOverButton(event.clientX, event.clientY)
			) {
				reopenPointer = event.pointerId;
			}
		},
		{ capture: true },
	);
	window.addEventListener(
		"pointerup",
		(event) => {
			if (reopenPointer === null || event.pointerId !== reopenPointer) return;
			reopenPointer = null;
			if (isOverButton(event.clientX, event.clientY) && reopen()) {
				ignoreReopenClick = true;
			}
		},
		{ capture: true },
	);
	window.addEventListener(
		"pointercancel",
		(event) => {
			if (event.pointerId === reopenPointer) reopenPointer = null;
		},
		{ capture: true },
	);
	window.addEventListener(
		"click",
		(event) => {
			if (!ignoreReopenClick) return;
			ignoreReopenClick = false;
			if (event.detail > 0 || isOverButton(event.clientX, event.clientY)) {
				event.preventDefault();
				event.stopPropagation();
			}
		},
		{ capture: true },
	);

	dialog.addEventListener(
		"click",
		(event) => {
			if (!dialog.hasAttribute("data-shown")) {
				event.preventDefault();
				event.stopPropagation();
				if (isOverButton(event.clientX, event.clientY)) reopen();
			}
		},
		{ capture: true },
	);
	dialog.addEventListener("cancel", (event) => {
		event.preventDefault();
		void dismiss();
	});
	dialog.addEventListener("click", (event) => {
		if (event.target === dialog) void dismiss();
	});
	handle
		.querySelector("button")
		?.addEventListener("click", () => void dismiss());

	// Track only gestures that start on the handle. The list scrolls natively.
	handle.addEventListener("pointerdown", (event) => {
		if (
			!event.isPrimary ||
			event.button !== 0 ||
			!dialog.hasAttribute("data-shown") ||
			(event.target as Element).closest("button")
		)
			return;
		const bounds = dialog.getBoundingClientRect();
		drag = {
			id: event.pointerId,
			y: event.clientY,
			time: event.timeStamp,
			height: bounds.height,
			offset: Math.max(0, bounds.bottom - window.innerHeight),
		};
		try {
			handle.setPointerCapture(event.pointerId);
		} catch {
			// Synthetic or detached pointers may reject capture without breaking drag.
		}
	});
	handle.addEventListener("pointermove", (event) => {
		if (!drag || event.pointerId !== drag.id) return;
		const distance = event.clientY - drag.y;
		if (distance <= 0 && !dialog.hasAttribute("data-dragging")) return;
		const y = Math.max(0, Math.min(drag.height, distance + drag.offset));
		dialog.setAttribute("data-dragging", "");
		dialog.style.setProperty("--drag-y", `${y}px`);
	});
	handle.addEventListener("pointerup", (event) => {
		if (!drag || event.pointerId !== drag.id) return;
		const distance = event.clientY - drag.y;
		const velocity = distance / Math.max(1, event.timeStamp - drag.time);
		const y = Math.max(0, Math.min(drag.height, distance + drag.offset));
		if (
			distance >= Math.min(100, drag.height * 0.25) ||
			(distance > 24 && velocity > 0.6)
		) {
			void dismiss(undefined, y >= drag.height - 2);
		} else {
			resetDrag();
		}
	});
	handle.addEventListener("pointercancel", resetDrag);
	handle.addEventListener("lostpointercapture", resetDrag);
}
