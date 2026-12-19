// The layout module runs once. Delegation also covers articles inserted by Swup.
const touch = window.matchMedia("(hover: none)");
let active: HTMLElement | null = null;
let tapped: HTMLElement | null = null;
let expiry = 0;
let noticeTimer = 0;
let press: {
	block: HTMLElement;
	id: number;
	x: number;
	y: number;
	timer: number;
} | null = null;

function hideCopy() {
	window.clearTimeout(expiry);
	active?.removeAttribute("data-show-copy");
	active = null;
}

function endPress() {
	tapped = null;
	if (!press) return;
	window.clearTimeout(press.timer);
	press.block.removeAttribute("data-hold");
	press = null;
}

function reset() {
	endPress();
	hideCopy();
}

function codeBlock(target: EventTarget | null) {
	if (
		!(target instanceof Element) ||
		target.closest("button, a, summary, input")
	)
		return null;
	return (
		target.closest<HTMLElement>(".custom-md .expressive-code pre") ??
		target
			.closest<HTMLElement>(".custom-md .expressive-code .frame")
			?.querySelector<HTMLElement>("pre") ??
		null
	);
}

document.addEventListener("pointerdown", (event) => {
	if (!touch.matches) return;
	endPress();
	const block = codeBlock(event.target);
	if (!block || !event.isPrimary) {
		if (!(event.target instanceof Element && event.target.closest(".copy-btn")))
			hideCopy();
		return;
	}
	if (block !== active) hideCopy();
	const timer = window.setTimeout(() => {
		hideCopy();
		block.setAttribute("data-hold", "");
	}, 350);
	press = {
		block,
		timer,
		id: event.pointerId,
		x: event.clientX,
		y: event.clientY,
	};
});

document.addEventListener("pointermove", (event) => {
	if (
		press &&
		press.id === event.pointerId &&
		Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10
	)
		reset();
});

document.addEventListener("pointerup", (event) => {
	if (!press || press.id !== event.pointerId) return;
	const { block } = press;
	const held = block.hasAttribute("data-hold");
	endPress();
	if (held || block === active || !window.getSelection()?.isCollapsed) {
		hideCopy();
		return;
	}
	// Wait for the synthesized click. Revealing the button on pointerup can
	// redirect that same tap to the previously hidden copy button.
	tapped = block;
});

document.addEventListener("pointercancel", reset);
document.addEventListener("scroll", reset, { capture: true, passive: true });
document.addEventListener("astro:before-swap", reset);
window.addEventListener("blur", reset);

const successTimers = new WeakMap<HTMLButtonElement, number>();
document.addEventListener("click", async (event) => {
	if (!(event.target instanceof Element)) return;
	if (tapped) {
		const block = tapped;
		tapped = null;
		if (block === codeBlock(event.target)) {
			active = block;
			block.setAttribute("data-show-copy", "");
			expiry = window.setTimeout(hideCopy, 3000);
			return;
		}
	}
	const button = event.target.closest<HTMLButtonElement>(
		".custom-md .copy-btn",
	);
	const block = button?.closest("pre");
	if (!button || !block) return;

	const code = Array.from(
		block.querySelectorAll("code .code:not(summary *)"),
		(line) => (line.textContent === "\n" ? "" : line.textContent),
	).join("\n");

	window.clearTimeout(successTimers.get(button));
	button.classList.remove("success");
	try {
		await navigator.clipboard.writeText(code);
	} catch {
		const notice = document.getElementById("copy-notice");
		if (notice) {
			notice.textContent = notice.dataset.failure ?? "";
			window.clearTimeout(noticeTimer);
			noticeTimer = window.setTimeout(() => {
				notice.textContent = "";
			}, 3000);
		}
		if (active === block) hideCopy();
		return;
	}
	if (!button.isConnected) return;
	button.classList.add("success");
	successTimers.set(
		button,
		window.setTimeout(() => button.classList.remove("success"), 1000),
	);
	if (active === block) {
		window.clearTimeout(expiry);
		expiry = window.setTimeout(hideCopy, 1000);
	}
});
