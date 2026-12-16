import { Parser } from "htmlparser2";
import { SKIP, visit } from "unist-util-visit";

export const readingTimeConfig = {
	cjkPerMinute: 350,
	wordsPerMinute: 200,
	codeLinesPerMinute: 40,
	maxLinesPerBlock: 40,
	firstImageSeconds: 12,
	imageDecaySeconds: 1,
	minImageSeconds: 3,
	blockMathSeconds: 15,
	minMinutes: 1,
};

const CJK =
	/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
// Keep technical terms like USB-C, Node.js, API_KEY and v1.2.3 together.
const WORD = /[\p{L}\p{Nd}]+(?:[_.’'-][\p{L}\p{Nd}]+)*/gu;

function countWords(text) {
	const normalized = text.normalize("NFC");
	return {
		cjk: normalized.match(CJK)?.length ?? 0,
		words: normalized.replace(CJK, " ").match(WORD)?.length ?? 0,
	};
}

function effectiveLines(code, limit) {
	const lines = code.split(/\r\n?|\n/).filter((line) => line.trim());
	return Math.min(lines.length, limit);
}

const hiddenTags = new Set([
	"head",
	"script",
	"style",
	"template",
	"noscript",
	"svg",
]);
const blockTag =
	/^(?:article|aside|blockquote|br|div|figcaption|figure|h[1-6]|hr|li|ol|p|section|table|td|th|tr|ul)$/;

function collectReadingStats(tree, { maxLinesPerBlock }) {
	const text = [];
	let codeLines = 0;
	let images = 0;
	let blockMath = 0;
	let hasMath = false;

	// An inline HTML element can span several Markdown nodes, including links
	// and formatting. Keep one parser per document to track its open tags.
	let hiddenDepth = 0;
	let pre = null;
	function append(value) {
		if (hiddenDepth) return;
		if (pre !== null) pre += value;
		else text.push(value);
	}
	function addImage() {
		images++;
		append(" ");
	}
	const html = new Parser({
		ontext: append,
		onopentag(tag, attrs) {
			if (hiddenDepth || hiddenTags.has(tag) || "hidden" in attrs) {
				hiddenDepth++;
			} else if (tag === "pre") {
				pre = "";
			} else if (tag === "img") {
				addImage();
			} else if (blockTag.test(tag)) {
				append("\n");
			}
		},
		onclosetag(tag) {
			if (hiddenDepth) {
				hiddenDepth--;
			} else if (tag === "pre" && pre !== null) {
				codeLines += effectiveLines(pre, maxLinesPerBlock);
				pre = null;
				append("\n");
			} else if (blockTag.test(tag)) {
				append("\n");
			}
		},
	});

	visit(tree, (node) => {
		if (node.type === "html") {
			html.write(node.value);
			return;
		}
		if (node.type === "math" || node.type === "inlineMath") hasMath = true;
		if (hiddenDepth) return;

		switch (node.type) {
			case "text":
			case "inlineCode":
				append(node.value);
				break;
			case "paragraph":
			case "heading":
			case "tableCell":
			case "break":
				append("\n");
				break;
			case "image":
			case "imageReference":
				addImage();
				break;
			case "code":
				codeLines += effectiveLines(node.value, maxLinesPerBlock);
				append("\n");
				break;
			case "math":
				blockMath++;
				append("\n");
				break;
			case "inlineMath":
				append(" ");
				break;
			case "leafDirective":
				return SKIP;
		}
	});
	html.end();

	return {
		...countWords(text.join("")),
		codeLines,
		images,
		blockMath,
		hasMath,
	};
}

function estimateReadingTime(
	{ cjk, words, codeLines, images, blockMath },
	config,
) {
	let seconds = blockMath * config.blockMathSeconds;
	for (let i = 0; i < images; i++) {
		seconds += Math.max(
			config.minImageSeconds,
			config.firstImageSeconds - i * config.imageDecaySeconds,
		);
	}
	const minutes =
		cjk / config.cjkPerMinute +
		words / config.wordsPerMinute +
		codeLines / config.codeLinesPerMinute +
		seconds / 60;
	return Math.max(config.minMinutes, Math.round(minutes));
}

export function remarkReadingTime(options) {
	const config = { ...readingTimeConfig, ...options };
	return (tree, { data }) => {
		const stats = collectReadingStats(tree, config);
		data.astro.frontmatter.words = stats.cjk + stats.words;
		data.astro.frontmatter.minutes = estimateReadingTime(stats, config);
		data.astro.frontmatter.hasMath = stats.hasMath;
	};
}
