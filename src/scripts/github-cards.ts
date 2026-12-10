interface GitHubRepoResponse {
	description?: string | null;
	language?: string | null;
	forks?: number;
	stargazers_count?: number;
	owner?: {
		avatar_url?: string;
	};
	license?: {
		spdx_id?: string | null;
	} | null;
}

const repoCache = new Map<string, Promise<GitHubRepoResponse>>();
const compactNumberFormatter = new Intl.NumberFormat("en-US", {
	notation: "compact",
	maximumFractionDigits: 1,
});

function formatCompactCount(value: number | undefined): string {
	if (typeof value !== "number" || !Number.isFinite(value)) return "-";
	return compactNumberFormatter.format(value).replaceAll("\u202f", "");
}

function fetchRepoData(repo: string): Promise<GitHubRepoResponse> {
	const cached = repoCache.get(repo);
	if (cached) return cached;

	const request = fetch(`https://api.github.com/repos/${repo}`, {
		referrerPolicy: "no-referrer",
		signal: AbortSignal.timeout(10_000),
	})
		.then(async (response) => {
			if (!response.ok) {
				throw new Error(`GitHub API HTTP ${response.status}`);
			}
			return (await response.json()) as GitHubRepoResponse;
		})
		.catch((error) => {
			repoCache.delete(repo);
			throw error;
		});

	repoCache.set(repo, request);
	return request;
}

function applyRepoData(card: HTMLAnchorElement, data: GitHubRepoResponse) {
	const descriptionEl = card.querySelector<HTMLElement>(".gc-description");
	const languageEl = card.querySelector<HTMLElement>(".gc-language");
	const forksEl = card.querySelector<HTMLElement>(".gc-forks");
	const starsEl = card.querySelector<HTMLElement>(".gc-stars");
	const avatarEl = card.querySelector<HTMLElement>(".gc-avatar");
	const licenseEl = card.querySelector<HTMLElement>(".gc-license");

	if (descriptionEl) {
		descriptionEl.textContent =
			data.description?.replace(/:[a-zA-Z0-9_]+:/g, "").trim() ||
			"Description not set";
	}
	if (languageEl) {
		languageEl.textContent = data.language || "";
	}
	if (forksEl) {
		forksEl.textContent = formatCompactCount(data.forks);
	}
	if (starsEl) {
		starsEl.textContent = formatCompactCount(data.stargazers_count);
	}
	if (avatarEl && data.owner?.avatar_url?.startsWith("https://")) {
		avatarEl.style.backgroundImage = `url("${encodeURI(data.owner.avatar_url)}")`;
		avatarEl.style.backgroundColor = "transparent";
	}
	if (licenseEl) {
		licenseEl.textContent = data.license?.spdx_id || "no-license";
	}

	card.classList.remove("fetch-waiting", "fetch-error");
	card.dataset.githubLoaded = "true";
}

function applyErrorFallback(card: HTMLAnchorElement) {
	// Keep the skeleton classes from `fetch-waiting` and re-enable clickability via `fetch-error`.
	card.classList.add("fetch-error");
}

export function loadGithubCards() {
	const cards = document.querySelectorAll<HTMLAnchorElement>(
		"a.card-github[data-repo]",
	);
	for (const card of cards) {
		if (card.dataset.githubLoaded === "true") continue;
		const repo = card.dataset.repo?.trim();
		if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) continue;

		fetchRepoData(repo)
			.then((data) => {
				if (card.isConnected) {
					applyRepoData(card, data);
				}
			})
			.catch(() => {
				if (card.isConnected) {
					applyErrorFallback(card);
				}
			});
	}
}

let initialized = false;

export function setupGithubCards() {
	if (initialized) return;
	initialized = true;
	loadGithubCards();
	document.addEventListener("astro:page-load", loadGithubCards);
}
