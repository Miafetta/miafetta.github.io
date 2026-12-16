import assert from "node:assert/strict";
import { access, readFile, readdir } from "node:fs/promises";
import { Parser } from "htmlparser2";
import sharp from "sharp";

const dist = new URL("../dist/", import.meta.url);
const home = await readFile(new URL("index.html", dist), "utf8");
const homeOgUrl = getMetaContent(home, "property", "og:url");
assert.ok(homeOgUrl, "Homepage missing og:url");
const site = new URL("/", homeOgUrl);
const websiteId = new URL("#website", site).href;
const meUrl = new URL("me/", site).href;
const authorId = `${meUrl}#person`;

const robots = await readFile(new URL("robots.txt", dist), "utf8");
assert.ok(!/^Disallow:\s*\/(?:_astro\/)?\s*$/m.test(robots), "Images must be crawlable");
assert.ok(
    robots.includes(`Sitemap: ${new URL("sitemap-index.xml", site).href}`),
    "robots.txt must reference sitemap-index.xml",
);

const banner = home.match(/<div[^>]*id="banner"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"/);
const homeImage = getMetaContent(home, "property", "og:image");
await checkImage(home, banner?.[1] ?? homeImage);
for (const path of ["/favicon.ico", "/favicon/favicon-16x16.png", "/favicon/favicon-32x32.png", "/favicon/favicon-192x192.png"]) {
    assert.ok(home.includes(`href="${path}"`));
}

const titles = new Map();
const descriptions = new Map();
const canonicalUrls = new Set();
const targets = new Map();
const articleDownloads = new Map();
const stylesheets = new Set();
const warnings = [];

const pages = await collectPages(dist);
const postPages = pages.filter(page => page.segments[0] === "posts" && page.segments.length >= 2);
assert.ok(postPages.length > 0, "No articles checked");

for (const page of pages) {
    const html = await readFile(page.fileUrl, "utf8");
    const encodedPath = page.segments.length
        ? `/${page.segments.map(encodeURIComponent).join("/")}/`
        : "/";
    const expectedCanonical = new URL(encodedPath, site).href;
    checkPageMetadata(html, page.label, expectedCanonical);
    for (const [tag] of html.matchAll(/<a\b[^>]*\/archive[^>]*>/gi)) {
        const href = getAttr(tag, "href");
        if (!href) continue;
        const link = new URL(decodeHtmlEntities(href), expectedCanonical);
        if (link.origin !== site.origin || !/^\/archive\/?$/.test(link.pathname)) continue;
        for (const key of ["tag", "category", "uncategorized"]) {
            assert.ok(!link.searchParams.has(key), `Archive filters must use fragments on ${page.label}: ${href}`);
        }
    }
    for (const href of getLinkHrefs(html, "stylesheet")) {
        const asset = new URL(href, expectedCanonical);
        if (asset.origin === site.origin) stylesheets.add(asset.pathname);
    }
    targets.set(expectedCanonical, new Set(
        [...html.matchAll(/\sid="([^"]+)"/g)].map(match => decodeHtmlEntities(match[1])),
    ));
    const tocCount = (html.match(/\sid="toc"/g) ?? []).length;
    assert.equal(tocCount, html.includes("<table-of-contents") ? 1 : 0, `Unexpected TOC container on ${page.label}`);

    if (page.segments.length === 0) {
        const blocks = getJsonLdBlocks(html, page.label);
        assert.equal(blocks.length, 1, `Expected single JSON-LD block on ${page.label}`);
        const website = blocks[0];
        assert.equal(website["@type"], "WebSite", page.label);
        assert.equal(website["@id"], websiteId, `WebSite @id mismatch: ${page.label}`);
        assert.equal(website.url, expectedCanonical, `WebSite url mismatch: ${page.label}`);
        assert.ok(typeof website.name === "string" && website.name.trim().length > 0, page.label);
        assert.ok(typeof website.description === "string" && website.description.trim().length > 0, page.label);
        assert.ok(typeof website.inLanguage === "string" && !website.inLanguage.includes("_"), `Invalid WebSite inLanguage: ${page.label}`);
        checkPersonSchema(website.author, page.label);
    }

    if (page.segments.length === 1 && page.segments[0] === "me") {
        const blocks = getJsonLdBlocks(html, page.label);
        assert.equal(blocks.length, 1, `Expected single JSON-LD block on ${page.label}`);
        const profilePage = blocks[0];
        assert.equal(profilePage["@type"], "ProfilePage", page.label);
        assert.equal(profilePage["@id"], expectedCanonical, `ProfilePage @id mismatch: ${page.label}`);
        assert.equal(profilePage.url, expectedCanonical, `ProfilePage url mismatch: ${page.label}`);
        assert.equal(profilePage.isPartOf?.["@id"], websiteId, `ProfilePage isPartOf mismatch: ${page.label}`);
        assert.ok(typeof profilePage.inLanguage === "string" && !profilePage.inLanguage.includes("_"), `Invalid ProfilePage inLanguage: ${page.label}`);
        checkPersonSchema(profilePage.mainEntity, page.label);
        if (profilePage.mainEntity?.image) {
            const avatar = new URL(profilePage.mainEntity.image, site);
            if (avatar.origin === site.origin) {
                const asset = await readFile(new URL(`.${avatar.pathname}`, dist));
                assert.ok(asset.length > 0, `Missing profile image: ${avatar.pathname}`);
            }
        }
    }

    if (page.segments[0] === "posts") {
        articleDownloads.set(expectedCanonical, inspectContent(html, expectedCanonical).downloads);
        const cover = html.match(/<div[^>]*id="post-cover"[^>]*>[\s\S]*?<img[^>]*src="([^"]+)"/);
        const blocks = getJsonLdBlocks(html, page.label);
        assert.equal(blocks.length, 1, `Expected single JSON-LD block: ${page.label}`);
        const article = blocks[0];
        assert.equal(article["@type"], "BlogPosting", page.label);
        assert.ok(typeof article.headline === "string" && article.headline.trim().length > 0, page.label);
        assert.ok(typeof article.description === "string" && article.description.trim().length > 0, page.label);
        assert.equal(article.image, cover ? new URL(cover[1], site).href : undefined, page.label);
        assert.equal(article.url, expectedCanonical, `JSON-LD url mismatch: ${page.label}`);
        assert.equal(article.mainEntityOfPage?.["@id"], expectedCanonical, `JSON-LD mainEntityOfPage mismatch: ${page.label}`);
        assert.equal(article.isPartOf?.["@id"], websiteId, `JSON-LD isPartOf mismatch: ${page.label}`);
        assert.ok(typeof article.wordCount === "number" && article.wordCount > 0, `Invalid wordCount: ${page.label}`);
        if (article.articleSection !== undefined) {
            assert.ok(typeof article.articleSection === "string" && article.articleSection.trim().length > 0, `Invalid articleSection: ${page.label}`);
        }
        checkPersonSchema(article.author, page.label);
        assert.match(String(article.datePublished), /^\d{4}-\d{2}-\d{2}$/, `Invalid datePublished: ${page.label}`);
        if (article.dateModified !== undefined) {
            assert.match(String(article.dateModified), /^\d{4}-\d{2}-\d{2}$/, `Invalid dateModified: ${page.label}`);
        }
        assert.ok(typeof article.inLanguage === "string" && !article.inLanguage.includes("_"), `Invalid inLanguage: ${page.label}`);
        await checkImage(html, cover?.[1]);
    }
}

// A cached article can point to a previous Expressive Code stylesheet hash.
for (const path of stylesheets) {
    await access(new URL(`.${path}`, dist));
}
await checkNotFoundPage();
await checkSitemaps();
await checkRss();
await checkFavicons();
for (const warning of warnings) {
    console.warn(`SEO warning: ${warning}`);
}
console.log(
    `SEO checks passed: ${pages.length - postPages.length} pages, ${postPages.length} articles, canonicals, H1s, metadata, sitemap, RSS, crawlable images, and favicon assets.`,
);

async function collectPages(dirUrl, segments = []) {
    const entries = await readdir(dirUrl, { withFileTypes: true });
    const found = [];
    for (const entry of entries) {
        if (entry.isDirectory()) {
            if (segments.length === 0 && ["_astro", "pagefind", "downloads", "favicon"].includes(entry.name)) {
                continue;
            }
            const nextUrl = new URL(`${encodeURIComponent(entry.name)}/`, dirUrl);
            found.push(...(await collectPages(nextUrl, [...segments, entry.name])));
        } else if (entry.name === "index.html") {
            found.push({
                fileUrl: new URL("index.html", dirUrl),
                segments,
                label: segments.length ? `${segments.join("/")}/index.html` : "index.html",
            });
        }
    }
    return found;
}

function checkPageMetadata(html, label, expectedCanonical) {
    const htmlLang = html.match(/<html\b[^>]*\blang="([^"]+)"/i)?.[1];
    assert.ok(htmlLang && !htmlLang.includes("_"), `Invalid html lang on ${label}: "${htmlLang}"`);

    const robotsMeta = getMetaContent(html, "name", "robots") ?? "";
    assert.ok(!/\bnoindex\b/i.test(robotsMeta), `Unexpected noindex on ${label}`);

    const canonicals = getLinkHrefs(html, "canonical");
    assert.deepEqual(canonicals, [expectedCanonical], `Expected single canonical on ${label}`);
    canonicalUrls.add(expectedCanonical);

    assert.equal(getMetaContent(html, "property", "og:url"), expectedCanonical, `og:url mismatch on ${label}`);
    assert.equal(getMetaContent(html, "name", "twitter:url"), expectedCanonical, `twitter:url mismatch on ${label}`);

    const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)]
        .map(match => decodeHtmlEntities(match[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());
    assert.equal(h1s.length, 1, `Expected exactly one H1 on ${label}, found ${h1s.length}`);
    assert.ok(h1s[0].length > 0, `Empty H1 on ${label}`);

    const rawTitle = html.match(/<title>([\s\S]*?)<\/title>/i)?.[1]?.trim();
    const title = rawTitle ? decodeHtmlEntities(rawTitle) : "";
    assert.ok(title.length > 0, `Missing title on ${label}`);
    assert.ok(!titles.has(title), `Duplicate title "${title}" on ${label} and ${titles.get(title)}`);
    titles.set(title, label);

    const rawDescription = getMetaContent(html, "name", "description")?.trim();
    const description = rawDescription ? decodeHtmlEntities(rawDescription) : "";
    assert.ok(description.length > 0, `Missing description on ${label}`);
    assert.notEqual(description, title, `Description must not duplicate full title on ${label}`);
    assert.ok(!descriptions.has(description), `Duplicate description on ${label} and ${descriptions.get(description)}`);
    if (description.length < 25) {
        warnings.push(`Short meta description on ${label} (${description.length} chars): "${description}"`);
    }
    descriptions.set(description, label);

    assert.equal(getMetaContent(html, "property", "og:description")?.trim(), rawDescription, `og:description mismatch on ${label}`);
    assert.equal(getMetaContent(html, "name", "twitter:description")?.trim(), rawDescription, `twitter:description mismatch on ${label}`);
}

async function checkNotFoundPage() {
    const html = await readFile(new URL("404.html", dist), "utf8");
    const robotsMeta = getMetaContent(html, "name", "robots") ?? "";
    assert.ok(/\bnoindex\b/i.test(robotsMeta), "404.html must include noindex");
    assert.deepEqual(getLinkHrefs(html, "canonical"), [], "404.html must not emit a canonical link");
    assert.equal(getMetaContent(html, "property", "og:url"), undefined, "404.html must not emit og:url");
    assert.equal(getMetaContent(html, "name", "twitter:url"), undefined, "404.html must not emit twitter:url");
    const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)]
        .map(match => decodeHtmlEntities(match[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim());
    assert.equal(h1s.length, 1, `Expected single H1 on 404.html, found ${h1s.length}`);
    assert.ok(h1s[0].length > 0, "Empty H1 on 404.html");
}

function getJsonLdBlocks(html, label) {
    return [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
        .map((match, index) => {
            try {
                return JSON.parse(match[1]);
            } catch (error) {
                assert.fail(`Invalid JSON-LD block #${index + 1} on ${label}: ${error}`);
            }
        });
}

function checkPersonSchema(person, label) {
    assert.ok(person && typeof person === "object", `Missing Person schema on ${label}`);
    assert.equal(person["@type"], "Person", `Invalid Person @type on ${label}`);
    assert.equal(person["@id"], authorId, `Person @id mismatch on ${label}`);
    assert.equal(person.url, meUrl, `Person url mismatch on ${label}`);
    assert.ok(typeof person.name === "string" && person.name.trim().length > 0, `Missing Person name on ${label}`);
    assert.ok(Array.isArray(person.sameAs) && person.sameAs.length > 0, `Missing Person sameAs on ${label}`);
    for (const url of person.sameAs) {
        assert.match(String(url), /^https:\/\//, `Invalid Person sameAs URL on ${label}: ${url}`);
    }
}

async function checkSitemaps() {
    const sitemapIndex = await readFile(new URL("sitemap-index.xml", dist), "utf8");
    const sitemapLocs = [...sitemapIndex.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
    assert.ok(sitemapLocs.length > 0, "sitemap-index.xml must list at least one sitemap");
    const sitemapUrls = new Set();
    for (const loc of sitemapLocs) {
        const sitemapUrl = new URL(loc);
        assert.equal(sitemapUrl.origin, site.origin, `Unexpected sitemap origin: ${loc}`);
        const xml = await readFile(new URL(`.${sitemapUrl.pathname}`, dist), "utf8");
        for (const match of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
            sitemapUrls.add(match[1]);
        }
    }
    assert.deepEqual([...sitemapUrls].sort(), [...canonicalUrls].sort(), "Sitemap URLs must match page canonicals");
}

// Compare destinations with multiplicity. Ignore markup intentionally shown in examples.
function inspectContent(html, base) {
    const downloads = [];
    const prose = [];
    const excluded = new Set(["pre", "code", "script", "style"]);
    let depth = 0;
    const parser = new Parser({
        onopentag(tag, attrs) {
            if (excluded.has(tag)) depth++;
            if (depth || tag !== "a" || !attrs.href) return;
            const target = new URL(attrs.href, base);
            if (target.origin === site.origin && target.pathname.startsWith("/downloads/")) {
                downloads.push(attrs.href);
            }
        },
        onclosetag(tag) {
            if (excluded.has(tag)) depth--;
        },
        ontext(value) {
            if (!depth) prose.push(value);
        },
    });
    parser.end(html);
    return { downloads: downloads.sort(), text: prose.join("") };
}

async function checkRss() {
    const rss = await readFile(new URL("rss.xml", dist), "utf8");
    const lang = rss.match(/<language>([^<]+)<\/language>/)?.[1];
    assert.ok(lang && !lang.includes("_"), `Invalid RSS language: "${lang}"`);
    const itemLinks = [...rss.matchAll(/<item>[\s\S]*?<link>([^<]+)<\/link>/g)].map(match => match[1]);
    assert.equal(itemLinks.length, postPages.length, "RSS item count must match published posts");
    for (const link of itemLinks) {
        assert.ok(canonicalUrls.has(link), `RSS item link not in canonical URLs: ${link}`);
    }
    assert.deepEqual(itemLinks.toSorted(), [...articleDownloads.keys()].sort(), "RSS articles must match posts");
    for (const [item] of rss.matchAll(/<item>[\s\S]*?<\/item>/g)) {
        const link = item.match(/<link>([^<]+)<\/link>/)?.[1];
        const content = item.match(/<content:encoded>([\s\S]*?)<\/content:encoded>/)?.[1];
        assert.ok(content, `Missing RSS content: ${link}`);
        const html = decodeHtmlEntities(content);
        const { downloads, text } = inspectContent(html, link);
        const expected = articleDownloads.get(link).map(href => new URL(href, link).href).sort();
        assert.deepEqual(downloads, expected, `RSS download links differ from article: ${link}`);
        assert.doesNotMatch(text, /<(?:a\s+href|p\s+align|\/?em>|br\s*\/?>)|\$\\to\$/i,
            `Unrendered markup outside a code example: ${link}`);
        for (const [tag] of html.matchAll(/<a\b[^>]*>/gi)) {
            const href = getAttr(tag, "href");
            if (!href?.includes("#")) continue;
            assert.ok(URL.canParse(href), `RSS fragment link needs an absolute URL: ${href}`);
            const target = new URL(href);
            if (target.origin !== site.origin || !target.hash) continue;
            const id = decodeURIComponent(target.hash.slice(1));
            const canonical = new URL(target.pathname, site).href;
            assert.ok(targets.get(canonical)?.has(id), `Missing RSS link target: ${href}`);
        }
    }
}

async function checkImage(html, src) {
    assert.ok(getMetaContent(html, "name", "robots")?.includes("max-image-preview:large"));
    if (!src) {
        assert.equal(getMetaContent(html, "property", "og:image"), undefined);
        assert.equal(getMetaContent(html, "name", "twitter:image"), undefined);
        return;
    }
    const image = new URL(src, site);
    assert.equal(getMetaContent(html, "property", "og:image"), image.href);
    assert.equal(getMetaContent(html, "name", "twitter:image"), image.href);
    if (image.origin === site.origin) {
        const asset = await readFile(new URL(`.${image.pathname}`, dist));
        assert.ok(asset.length > 0, `Missing image: ${image.pathname}`);
    }
}

function getMetaContent(html, keyAttr, keyValue) {
    for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
        const tag = match[0];
        if (getAttr(tag, keyAttr)?.toLowerCase() === keyValue.toLowerCase()) {
            return getAttr(tag, "content");
        }
    }
    return undefined;
}

function getLinkHrefs(html, relValue) {
    const hrefs = [];
    for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
        const tag = match[0];
        const rels = (getAttr(tag, "rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
        if (rels.includes(relValue.toLowerCase())) {
            const href = getAttr(tag, "href");
            if (href !== undefined) hrefs.push(href);
        }
    }
    return hrefs;
}

function getAttr(tag, attrName) {
    const match = tag.match(new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
    return match ? (match[1] ?? match[2]) : undefined;
}

function decodeHtmlEntities(str) {
    return str
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&amp;/g, "&");
}

async function checkFavicons() {
    const png = await sharp(await readFile(new URL("favicon/favicon-192x192.png", dist))).metadata();
    assert.equal(png.width, 192);
    assert.equal(png.height, 192);
    const ico = await readFile(new URL("favicon.ico", dist));
    assert.equal(ico.readUInt16LE(0), 0);
    assert.equal(ico.readUInt16LE(2), 1);
    assert.equal(ico.readUInt16LE(4), 3);
    for (const [index, size] of [16, 32, 48].entries()) {
        const offset = 6 + index * 16;
        const length = ico.readUInt32LE(offset + 8);
        const start = ico.readUInt32LE(offset + 12);
        const { info } = await sharp(ico.subarray(start, start + length))
            .raw().toBuffer({ resolveWithObject: true });
        assert.equal(info.width, size);
        assert.equal(info.height, size);
        assert.equal(ico[offset], size);
        assert.equal(ico[offset + 1], size);
    }
}
