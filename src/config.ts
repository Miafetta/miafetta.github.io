import type {
	ExpressiveCodeConfig,
	LicenseConfig,
	NavBarConfig,
	ProfileConfig,
	SiteConfig,
} from "./types/config";
import { LinkPreset } from "./types/config";

export const siteConfig: SiteConfig = {
	title: "Miafetta's Café",
	subtitle: "记录技术和一些有趣的东西",
	lang: "zh_CN", // Language code, e.g. 'en', 'zh_CN', 'ja', etc.
	themeColor: {
		hue: 250, // Default hue for the theme color, from 0 to 360. e.g. red: 0, teal: 200, cyan: 250, pink: 345
		fixed: false, // Hide the theme color picker for visitors
	},
	banner: {
		enable: true,
		src: "assets/images/banner.jpg", // Relative to the /src directory. Relative to the /public directory if it starts with '/'
		position: "center", // Equivalent to object-position, only supports 'top', 'center', 'bottom'. 'center' by default
		credit: {
			enable: true, // Display the credit text of the banner image
			text: "鬼针草 / 能天使", // Credit text to be displayed
			url: "https://www.pixiv.net/artworks/143016603", // (Optional) URL link to the original artwork or artist's page
		},
	},
	toc: {
		enable: true, // Display the table of contents on the right side of the post
		depth: 3, // Maximum heading depth to show in the table, from 1 to 3
	},
	phoneStatus: {
		enable: true, // Display the phone status in the top left corner
		apiUrl: "https://api.miafetta.cafe/hikari/status", // API endpoint to fetch the latest phone status.
		refreshInterval: 60_000, // Refresh interval for fetching phone status in milliseconds. Default is 60 seconds.
		fallbackTitle: "绝赞摸鱼中......", // Fallback title to display when the API request fails or returns an error
	},
	favicon: [
		{ src: "/favicon.ico", sizes: "16x16 32x32 48x48" },
		{ src: "/favicon/favicon.svg", sizes: "any" },
		{ src: "/favicon/favicon-32x32.png", sizes: "32x32" },
		{ src: "/favicon/favicon-16x16.png", sizes: "16x16" },
		{ src: "/favicon/favicon-192x192.png", sizes: "192x192" },
	],
};

export const navBarConfig: NavBarConfig = {
	links: [
		LinkPreset.Home,
		LinkPreset.Archive,
		LinkPreset.Resume,
		LinkPreset.About,
		{
			name: "GitHub",
			url: "https://github.com/Miafetta", // Internal links should not include the base path, as it is automatically added
			external: true, // Show an external link icon and will open in a new tab
		},
	],
};

export const profileConfig: ProfileConfig = {
	avatar: "assets/images/avatar.jpg", // Relative to the /src directory. Relative to the /public directory if it starts with '/'
	name: "Miafetta",
	bio: "Currently a CS Undergraduate at Xi'an Jiaotong University.",
	links: [
		{
			name: "Bilibili",
			icon: "fa6-brands:bilibili", // Visit https://icones.js.org/ for icon codes
			// You will need to install the corresponding icon set if it's not already included
			// `pnpm add @iconify-json/<icon-set-name>`
			url: "https://space.bilibili.com/141159531",
		},
		{
			name: "LinkedIn",
			icon: "fa6-brands:linkedin",
			url: "https://www.linkedin.com/in/Miafetta",
		},
		{
			name: "Mail",
			icon: "ic:baseline-mail",
			url: "mailto:2943812220@qq.com",
		},
	],
};

export const licenseConfig: LicenseConfig = {
	enable: true,
	name: "CC BY-NC-SA 4.0",
	url: "https://creativecommons.org/licenses/by-nc-sa/4.0/",
};

export const expressiveCodeConfig: ExpressiveCodeConfig = {
	// Note: Some styles (such as background color) are being overridden, see the astro.config.mjs file.
	// Please select a dark theme, as this blog theme currently only supports dark background color
	theme: "tokyo-night",
};
