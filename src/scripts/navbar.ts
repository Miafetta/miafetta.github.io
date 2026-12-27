// The navbar survives Swup navigation. Bind once in the shared layout module.
function setupPanel(buttonId: string) {
	const button = document.getElementById(buttonId);
	const panel = document.getElementById(
		button?.getAttribute("aria-controls") ?? "",
	);
	if (!button || !panel) return;

	const setOpen = (open: boolean) => {
		panel.inert = !open;
		panel.classList.toggle("float-panel-closed", !open);
		button.setAttribute("aria-expanded", String(open));
	};

	button.addEventListener("click", () => setOpen(panel.inert));
	if (buttonId === "display-settings-switch") {
		document.getElementById("search-bar")?.addEventListener("focusin", () => {
			if (!panel.inert) setOpen(false);
		});
	}
	document.addEventListener("click", (event) => {
		const target = event.target;
		if (panel.inert || !(target instanceof Element) || button.contains(target))
			return;
		if (!panel.contains(target) || target.closest("a[href]")) setOpen(false);
	});
	document.addEventListener("keydown", (event) => {
		if (event.key !== "Escape" || panel.inert) return;
		setOpen(false);
		button.focus();
	});
	document.addEventListener("astro:before-swap", () => setOpen(false));
	window.addEventListener("popstate", () => setOpen(false));
}

setupPanel("display-settings-switch");
setupPanel("nav-menu-switch");
