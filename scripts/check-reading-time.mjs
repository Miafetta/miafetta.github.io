import assert from "node:assert/strict";
import { createMarkdownProcessor } from "@astrojs/markdown-remark";
import remarkDirective from "remark-directive";
import remarkGithubAdmonitionsToDirectives from "remark-github-admonitions-to-directives";
import remarkMath from "remark-math";
import {
	readingTimeConfig,
	remarkReadingTime,
} from "../src/plugins/remark-reading-time.mjs";

const processor = await createMarkdownProcessor({
	syntaxHighlight: false,
	remarkPlugins: [
		remarkMath,
		remarkGithubAdmonitionsToDirectives,
		remarkDirective,
		[remarkReadingTime, readingTimeConfig],
	],
});

async function check(label, markdown, words, minutes = 1, hasMath = false) {
	const { metadata } = await processor.render(markdown);
	assert.deepEqual(metadata.frontmatter, { words, minutes, hasMath }, label);
}

await check("Empty article", "", 0);
await check(
	"Mixed scripts and punctuation",
	"使用 Docker 部署应用，あア한𠮷！🚀",
	11,
);
await check(
	"Technical terms and inline code",
	"USB-C Node.js API_KEY v1.2.3 YOLO11 192.168.1.1 `docker compose`",
	8,
);
await check(
	"Block boundaries, formatting, link text and table cells",
	"# Title\n\nco**op**erate\n\n- [link](https://example.com)\n- item\n\n| A | B |\n|---|---|\n| C | D |",
	8,
);
await check(
	"Alert body, custom heading and skipped card",
	'> [!NOTE]\n> one\n\n:::tip[Two]\nthree\n:::\n\n::github[ignored]{repo="org/repo"}',
	3,
);
await check(
	"HTML text, entities, tag boundaries and download attributes",
	'<p><em>没错，这就是一个 Bucket。</em><br>foo&nbsp;bar</p>\n\n<a href="/downloads/foo.zip" download>下载</a>',
	12,
);
await check(
	"Hidden HTML across Markdown nodes, scripts, styles and comments",
	"one <span hidden>skip **this**</span> two\n\n<!-- ignore -->\n\n<script>ignored()</script>\n\n<style>body{}</style>",
	2,
);

await check("Below half minute", "中".repeat(524), 524);
await check("Round half up", "中".repeat(525), 525, 2);
await check("English words", "word ".repeat(500), 500, 3);
await check(
	"Combine times before rounding",
	"中".repeat(210) + "word ".repeat(120),
	330,
);

const block = (n) => `~~~sh\n${"# comment\n   \n".repeat(n)}~~~`;
await check(
	"Code only, capped independently",
	`${block(500)}\n\n${block(20)}`,
	0,
	2,
);
await check("Blank lines excluded", `${block(40)}\n\n${block(19)}`, 0);
await check(
	"Indented and HTML code",
	"    command\n".repeat(40) +
		"\n<pre><code>" +
		"x\n".repeat(20) +
		"</code></pre>",
	0,
	2,
);

const images = (n) => "![ignored alt](img.png)\n\n".repeat(n);
await check("Image decay before floor", images(9) + "word ".repeat(50), 50);
await check("Image decay at floor", images(10) + "word ".repeat(50), 50, 2);
await check("Long screenshot series", images(60), 0, 4);
await check(
	"Referenced and HTML images, no alt or URL words",
	'![ignored][ref]\n\n<img src="x.png" alt="ignored">\n\n[ref]: image.png\n\n' +
		"word ".repeat(224),
	224,
	2,
);

await check("Inline math", `A$\\to$B ${"word ".repeat(248)}`, 250, 1, true);
await check(
	"Display math",
	`$$\nx^2\n$$\n\n${"word ".repeat(250)}`,
	250,
	2,
	true,
);
await check("No state leaks between articles", "plain", 1);

console.log(
	"Reading time, word counts, Markdown, HTML and math checks passed.",
);
