"""Run after pnpm build. Install Python Playwright and a browser first.

    python -m pip install playwright
    python -m playwright install chromium
    python scripts/check-browser.py chromium

The test serves dist locally, blocks external traffic and never writes to the clipboard.
"""
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright

DIST = Path(__file__).resolve().parents[1] / "dist"


class StaticSite(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(DIST))

    def log_message(self, *args):
        pass


def open_page(browser, base, width, *, motion="reduce", deny_storage=False):
    context = browser.new_context(
        base_url=base,
        viewport={"width": width, "height": 844},
        has_touch=width < 768,
        is_mobile=width < 768 and browser.browser_type.name != "firefox",
        device_scale_factor=2 if width < 768 else 1,
        reduced_motion=motion,
    )
    context.route("**/*", lambda route: route.continue_()
                  if route.request.url.startswith(base + "/") else route.abort())
    page = context.new_page()
    page.set_default_timeout(8000)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    if deny_storage:
        page.add_init_script("""Object.defineProperty(window, 'localStorage', {
            get() { throw new DOMException('Blocked in test', 'SecurityError') }
        })""")
    page.add_init_script("""window.swaps = 0; window.copies = [];
        document.addEventListener('astro:after-swap', () => window.swaps++);
        Object.defineProperty(navigator, 'clipboard', {value: {
            writeText: async text => {
                if (window.failCopy) throw new Error('Blocked in test');
                window.copies.push(text);
            }
        }});""")
    return page, errors


def wait_for_scroll_end(page):
    # A browser can pass the target before finishing a smooth scroll. Do not
    # issue the next history command while the previous one is still moving.
    page.evaluate("""() => new Promise(resolve => {
        let y = scrollY, still = 0;
        function frame() {
            still = scrollY === y ? still + 1 : 0;
            y = scrollY;
            if (still >= 6) resolve();
            else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    })""")


def scroll(page, position):
    page.evaluate("y => scrollTo({top:y, behavior:'instant'})", position)
    page.wait_for_function("y => Math.abs(scrollY - y) < 2", arg=position)


def visit(page, link):
    swaps = page.evaluate("window.swaps")
    link.tap()
    page.wait_for_function("prev => swaps === prev + 1", arg=swaps)
    page.wait_for_function("!document.documentElement.classList.contains('is-changing')")


def check_scrolled_home(browser, base):
    page, errors = open_page(browser, base, 390, motion="no-preference")
    page.goto("/")
    page.wait_for_function("!!window.swup")
    page.evaluate("document.fonts.ready")
    link = page.locator("main h2 a[title]").last
    # Cards enter in sequence. Wait for the last one before targeting it.
    link.evaluate("""a => Promise.all(a.closest('.onload-animation').getAnimations()
        .map(animation => animation.finished))""")
    link.evaluate("a => a.scrollIntoView({block: 'center', behavior: 'instant'})")
    wait_for_scroll_end(page)
    back = page.locator("#back-to-top-btn")
    trigger = page.locator("#mobile-toc-trigger")
    expect(back).to_have_css("opacity", "1")
    expect(trigger).to_be_hidden()
    button_y = back.bounding_box()["y"]

    # Sample the actual scroll and catch a stale list arrow above the new TOC.
    page.evaluate("""() => {
        const back = document.querySelector('#back-to-top-btn');
        const toc = document.querySelector('#mobile-toc-trigger');
        // The tap itself can bring its target further into view.
        window.listY = 0;
        document.addEventListener('click', () => { window.listY = scrollY; },
            { capture: true, once: true });
        window.scrolledUp = false;
        window.overlap = false;
        function sample() {
            if (scrollY > 0 && scrollY < listY - 1) window.scrolledUp = true;
            if (!toc.hidden && getComputedStyle(back).opacity > 0
                && getComputedStyle(back.parentElement).opacity > 0) window.overlap = true;
            window.sampleFrame = requestAnimationFrame(sample);
        }
        sample();
    }""")
    visit(page, link)
    page.wait_for_function("scrollY < 1")
    assert page.evaluate("scrolledUp")
    expect(trigger).to_be_visible()
    expect(back).to_have_js_property("inert", True)
    expect(page.locator(".reading-controls")).to_have_css("opacity", "1")
    assert not page.evaluate("overlap")
    assert page.evaluate("scrollY") < 1
    assert abs(trigger.bounding_box()["y"] - button_y) < 1
    page.go_back(wait_until="commit")
    expect(trigger).to_be_hidden()
    expect(link).to_be_in_viewport()
    wait_for_scroll_end(page)
    assert page.evaluate("Math.abs(scrollY - listY) < 2")
    expect(back).to_have_css("opacity", "1")
    assert abs(back.bounding_box()["y"] - button_y) < 1
    # Forward restores the article without Swup's normal fade.
    page.go_forward(wait_until="commit")
    expect(trigger).to_be_visible()
    expect(back).to_have_js_property("inert", True)
    expect(page.locator(".reading-controls")).to_have_css("opacity", "1")
    assert page.evaluate("scrollY") < 1
    assert not page.evaluate("() => { cancelAnimationFrame(sampleFrame); return overlap; }")
    assert not errors, errors
    page.context.close()


def check_page_links(browser, base):
    page, errors = open_page(browser, base, 390, motion="no-preference")

    def follow(link):
        page.wait_for_function("!!window.swup")
        page.evaluate("document.fonts.ready")
        link.evaluate("""a => Promise.all(a.closest('.onload-animation').getAnimations()
            .map(animation => animation.finished))""")
        link.evaluate("a => a.scrollIntoView({behavior:'instant', block:'center'})")
        wait_for_scroll_end(page)
        # Only count motion after the tap. Automatic scrolling to reach the
        # link and layout changes during page replacement do not count.
        page.evaluate("""() => {
            window.moved = false;
            window.originY = 0;
            document.addEventListener('click', () => { originY = scrollY; },
                {capture: true, once: true});
            function sample() {
                if (scrollY > 0 && scrollY < originY - 1) window.moved = true;
                window.frame = requestAnimationFrame(sample);
            }
            sample();
            document.addEventListener('astro:before-swap',
                () => cancelAnimationFrame(frame), {once:true});
        }""")
        visit(page, link)
        page.wait_for_function("scrollY < 1")
        assert page.evaluate("moved"), page.url
        expect(page.locator("#back-to-top-btn")).to_have_js_property("inert", True)

    page.goto("/")
    follow(page.locator('main a[href="/2/"]').last)
    follow(page.locator('main a[href*="#category="]').last)
    expect(page.locator('main a[href^="/posts/"]').first).to_be_visible()
    page.goto("/archive/")
    follow(page.locator('main a[href^="/posts/"]').last)

    # Returning from an adjacent article must restore the bottom of a long
    # tutorial even when the incoming page needs the code stylesheet.
    page.goto("/posts/" + next((DIST / "posts").glob("*-new-api-*")).name + "/")
    adjacent = page.locator('main a[href^="/posts/"]:has(.btn-card)').last
    follow(adjacent)
    page.go_back(wait_until="commit")
    expect(page.locator("main h1")).to_contain_text("New API")
    expect(adjacent).to_be_in_viewport()
    wait_for_scroll_end(page)
    assert page.evaluate("Math.abs(scrollY - originY) < 2")
    # The Docker link goes directly to a chapter on a different page.
    chapter = page.locator('.custom-md a[href^="/posts/"][href*="#"]').first
    chapter.evaluate("a => a.scrollIntoView({behavior:'instant', block:'center'})")
    visit(page, chapter)
    wait_for_chapter(page)
    assert not errors, errors
    page.context.close()


def check_interrupted_back(browser, base):
    page, errors = open_page(browser, base, 390, motion="no-preference")
    page.goto("/")
    page.wait_for_function("!!window.swup")
    page.evaluate("document.fonts.ready")
    link = page.locator("main h2 a[title]").last
    link.evaluate("""a => Promise.all(a.closest('.onload-animation').getAnimations()
        .map(animation => animation.finished))""")
    link.evaluate("a => a.scrollIntoView({behavior:'instant', block:'center'})")
    wait_for_scroll_end(page)
    # Go back on the first frame of the new page, before its transitions finish.
    link.evaluate("""a => {
        window.listY = scrollY;
        swup.hooks.once('content:replace', () => requestAnimationFrame(() => history.back()));
        a.click();
    }""")
    page.wait_for_function("swaps === 2 && !document.documentElement.classList.contains('is-changing')")
    wait_for_scroll_end(page)
    expect(link).to_be_in_viewport()
    assert page.evaluate("Math.abs(listY - scrollY) < 2")
    assert not errors, errors
    page.context.close()


def check_archive_return(page, links):
    wait_for_scroll_end(page)
    url, title = page.url, page.title()
    count, top = links.count(), page.evaluate("scrollY")
    visit(page, links.first)
    expect(page.locator("#post-container")).to_be_visible()
    page.go_back(wait_until="commit")
    expect(page).to_have_url(url)
    expect(page).to_have_title(title)
    expect(links).to_have_count(count)
    wait_for_scroll_end(page)
    assert abs(page.evaluate("scrollY") - top) < 2


def check_skip_history(browser, base):
    page, errors = open_page(browser, base, 1440)
    page.goto("/about/")
    page.wait_for_function("!!window.swup")
    about = page.title()
    page.locator("#skip-to-content").press("Enter")
    main = page.locator("main")
    expect(main).to_be_focused()
    scroll(page, 0)
    page.locator('#navbar a[href="/archive/"]:visible').first.click()
    expect(page.locator("main[data-archive]")).to_be_visible()
    archive = page.title()
    # The first return may restore native focus even when later returns lose it.
    for _ in range(2):
        page.go_back(wait_until="commit")
        expect(page).to_have_url(base + "/about/#swup-container")
        expect(page).to_have_title(about)
        expect(page.locator("main[data-archive]")).to_have_count(0)
        wait_for_scroll_end(page)
        expect(main).to_be_focused()
        page.go_forward(wait_until="commit")
        expect(page).to_have_url(base + "/archive/")
        expect(page).to_have_title(archive)
        expect(page.locator("main[data-archive]")).to_be_visible()
    assert not errors, errors
    page.context.close()


def check_pending_filter(browser, base):
    page, errors = open_page(browser, base, 1440)
    page.goto("/")
    page.wait_for_function("!!window.swup")
    pending = []
    page.route("**/ArchivePanel.*.js", lambda route: pending.append(route), times=1)
    page.locator('main a[href="/archive/#tag=Docker"]').first.click()
    page.wait_for_function("""!document.documentElement.classList.contains('is-changing')
        && document.querySelector('main astro-island[ssr]')""")
    links = page.locator('main a[href^="/posts/"]')
    docker = links.filter(has_text="#Docker").all_text_contents()
    themed = links.filter(has_text="#美化").all_text_contents()
    assert docker and themed and docker != themed
    page.locator("#tags a").filter(has_text="美化").first.click()
    assert len(pending) == 1
    pending.pop().continue_()
    expect(links).to_have_text(themed)
    page.go_back(wait_until="commit")
    expect(page).to_have_url(base + "/archive/#tag=Docker")
    expect(links).to_have_text(docker)
    page.go_forward(wait_until="commit")
    expect(links).to_have_text(themed)
    assert not errors, errors
    page.context.close()


def check_archive_loading(browser, base, archive="/archive/"):
    for initial, fragment in (("", ""), ("#tag=Docker", "#tag=Docker"), ("", "#tag=Docker")):
        page, errors = open_page(browser, base, 390)
        # Firefox and WebKit delay window.load (and Swup) for the pending import.
        via_home = browser.browser_type.name != "chromium"
        if via_home:
            page.goto("/")
            page.wait_for_function("!!window.swup")
        pending = []
        chunk = "**/ArchivePanel.*.js"
        page.route(chunk, lambda route: pending.append(route), times=1)
        with page.expect_request(chunk):
            if via_home:
                page.evaluate("path => swup.navigate(path)", archive + initial)
            else:
                page.goto(archive + initial, wait_until="commit")
        page.wait_for_function("""!!window.swup && !document.documentElement.classList.contains('is-changing')
            && document.querySelector('main astro-island[ssr]')""")
        index = page.evaluate("history.state.index")
        if initial != fragment:
            page.evaluate("hash => location.hash = hash", fragment)
            page.wait_for_function("history.state?.source === 'swup'")
        path = archive + fragment
        links = page.locator('main a[href^="/posts/"]')
        total = links.count()
        docker = links.filter(has_text="#Docker").all_text_contents()
        assert 0 < len(docker) < total
        entries = page.evaluate("history.length")
        skip = page.locator('a[href="#swup-container"]')
        if via_home:
            skip.focus()
        else:
            page.keyboard.press("Tab")
        expect(skip).to_be_focused()
        page.keyboard.press("Enter")
        expect(page.locator("main")).to_be_focused()
        assert page.url == base + path
        assert page.evaluate("n => history.length === n && history.state?.source === 'swup'", entries)
        assert page.evaluate("history.state.index") == index
        assert len(pending) == 1
        pending.pop().continue_()
        page.wait_for_function("document.querySelector('main astro-island:not([ssr])')")
        expect(page).to_have_url(base + path)
        expect(page.locator("main")).to_be_focused()
        if fragment:
            expect(links).to_have_text(docker)
        else:
            expect(links).to_have_count(total)
        check_archive_return(page, links)
        assert not errors, errors
        page.context.close()


def check_archive_bookmark(browser, base):
    page, errors = open_page(browser, base, 390)
    links = page.locator('main a[href^="/posts/"]')
    page.goto("/archive/")
    page.wait_for_function("!!window.swup && document.querySelector('main astro-island:not([ssr])')")
    total = links.count()
    docker = links.filter(has_text="#Docker").all_text_contents()
    assert 0 < len(docker) < total
    for fragment in ("", "#tag=Docker"):
        if fragment:
            page.evaluate("hash => location.hash = hash", fragment)
            expect(links).to_have_text(docker)
        else:
            page.locator('a[href="#swup-container"]').press("Enter")
            expect(page.locator("main")).to_be_focused()
            # WebKit skips ordinary links in its default Tab order.
            if browser.browser_type.name != "webkit":
                page.keyboard.press("Tab")
                expect(links.first).to_be_focused()
        expect(page).to_have_url(base + "/archive/" + fragment)
        check_archive_return(page, links)
    # Opening the generated file directly must preserve its URL and Swup entry.
    for fragment in ("", "#tag=Docker"):
        path = "/archive/index.html" + fragment
        page.goto(path)
        page.wait_for_function("!!window.swup && document.querySelector('main astro-island:not([ssr])')")
        entries = page.evaluate("history.length")
        page.locator('a[href="#swup-container"]').press("Enter")
        expect(page.locator("main")).to_be_focused()
        assert page.url == base + path
        assert page.evaluate("n => history.length === n && history.state?.source === 'swup'", entries)
        if fragment:
            expect(links).to_have_text(docker)
        else:
            expect(links).to_have_count(total)
        check_archive_return(page, links)
    # Retired query parameters must neither filter nor rewrite a normal fragment.
    legacy = "/archive/?tag=Docker#swup-container"
    page.goto(legacy)
    page.wait_for_function("!!window.swup && document.querySelector('main astro-island:not([ssr])')")
    expect(links).to_have_count(total)
    assert page.url == base + legacy
    assert not errors, errors
    page.context.close()


def check_archive_scroll(browser, base):
    page, errors = open_page(browser, base, 390, motion="no-preference")
    page.goto("/archive/")
    page.wait_for_function("!!window.swup && document.querySelector('main astro-island:not([ssr])')")
    posts = page.locator('main a[href^="/posts/"]')
    total = posts.count()
    tag = page.locator("#tags a:not([inert])").first
    tag.evaluate("a => a.scrollIntoView({behavior:'instant', block:'center'})")
    wait_for_scroll_end(page)
    assert page.evaluate("scrollY > 300")
    tag.tap()
    page.wait_for_function("location.hash.startsWith('#tag=') && scrollY < 1")
    wait_for_scroll_end(page)
    assert 0 < posts.count() < total
    expect(posts.first).to_be_in_viewport()
    page.go_back(wait_until="commit")
    expect(posts).to_have_count(total)
    assert not errors, errors
    page.context.close()


def check_navigation(browser, base):
    page, errors = open_page(browser, base, 390, deny_storage=True)
    page.goto("/")
    page.wait_for_function("!!window.swup")
    assert page.locator("main").bounding_box()["y"] > 250
    # A storage failure must not stop runtime theme changes or banner measurements.
    page.locator("#display-settings-switch").tap()
    page.locator("#colorSlider").fill("115")
    page.wait_for_function("""() => {
        const body = getComputedStyle(document.body);
        return body.getPropertyValue('--hue').trim() === '115'
            && parseFloat(body.getPropertyValue('--banner-height-extend')) > 0;
    }""")
    page.keyboard.press("Escape")
    for index in range(5):
        if index % 2:
            visit(page, page.locator("#navbar .navbar-panel > a"))
            expect(page.locator("#mobile-toc-trigger")).to_be_hidden()
        else:
            visit(page, page.locator('main h2 a[title*="New API"]').first)
            expect(page.locator("#mobile-toc-trigger")).to_be_visible()
        for selector in ["#nav-menu-switch", "#display-settings-switch"]:
            toggle = page.locator(selector)
            toggle.tap()
            expect(toggle).to_have_attribute("aria-expanded", "true")
            page.keyboard.press("Escape")
            expect(toggle).to_have_attribute("aria-expanded", "false")
        if index % 2 == 0:
            pre = page.locator(".expressive-code pre").first
            pre.evaluate("el => el.scrollIntoView({block:'center'})")
            page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
            pre.tap(position={"x": 24, "y": 18})
            pre.locator(".copy-btn").tap()
            expect(pre.locator(".copy-btn")).to_have_class(re.compile("success"))
            assert page.evaluate("copies.length") == index // 2 + 1
            assert page.evaluate("copies.at(-1).trim().length > 0")
            scroll(page, 0)
    assert not errors, errors
    page.context.close()


def check_article_menu(browser, base):
    page, errors = open_page(browser, base, 420, motion="no-preference")
    page.goto("/")
    page.wait_for_function("!!window.swup")
    page.evaluate("""() => {
        window.entrances = new WeakSet();
        document.addEventListener('animationend', event => {
            if (event.animationName === 'fade-in-up') entrances.add(event.target);
        });
    }""")
    visit(page, page.locator('main h2 a[title*="New API"]').first)
    page.evaluate("document.fonts.ready")
    # Both layers must actually animate and then release their finished effects.
    page.wait_for_function("""() => ['#content-wrapper', '.custom-md'].every(selector => {
        const el = document.querySelector(selector);
        return entrances.has(el) && getComputedStyle(el).opacity === '1'
            && !el.getAnimations().some(a => a.animationName === 'fade-in-up');
    })""")
    menu = page.locator("#nav-menu-switch")
    panel = page.locator("#nav-menu-panel")
    # Both the button and its background should retain touch transitions.
    assert menu.evaluate("""button => {
        const style = getComputedStyle(button);
        const bg = getComputedStyle(button, '::before');
        return parseFloat(style.transitionDuration) > 0 &&
            bg.content !== 'none' && parseFloat(bg.transitionDuration) > 0;
    }""")
    panel.evaluate("""panel => {
        window.menuTransitions = [];
        panel.addEventListener('transitionrun', event => {
            if (event.target === panel) menuTransitions.push(event.propertyName);
        });
    }""")
    for width in (420, 320):
        page.set_viewport_size({"width": width, "height": 844})
        wait_for_scroll_end(page)
        # Wrapping must produce the same positions as a fully painted article.
        if page.evaluate("""matchMedia('(hover:none)').matches &&
                            CSS.supports('contain-intrinsic-block-size', '1px')"""):
            page.wait_for_function("""() => document.querySelector('.expressive-code')
                ?.style.contentVisibility === 'auto'""")
            assert page.evaluate("""() => {
                const blocks = [...document.querySelectorAll('.custom-md .expressive-code')]
                    .filter(b => b.style.contentVisibility === 'auto');
                const heights = blocks.map(b => b.getBoundingClientRect().height);
                blocks.forEach(b => b.style.contentVisibility = 'visible');
                const stable = blocks.every((b,i) =>
                    Math.abs(b.getBoundingClientRect().height - heights[i]) < 1);
                blocks.forEach(b => b.style.contentVisibility = 'auto');
                return stable;
            }""")
        scroll(page, 5500)
        expect(page.locator("#navbar-wrapper")).to_have_css("opacity", "0")
        scroll(page, 5100)
        expect(page.locator("#navbar-wrapper")).to_have_css("opacity", "1")
        for opacity in ("1", "0", "1", "0"):
            menu.tap()
            expect(panel).to_have_css("opacity", opacity)
            transitions = page.evaluate("menuTransitions.splice(0)")
            assert {"opacity", "transform"} <= set(transitions), transitions
            assert abs(page.evaluate("scrollY") - 5100) < 2
    assert not errors, errors
    page.context.close()


def check_code(browser, base, width):
    page, errors = open_page(browser, base, width)
    page.goto("/posts/" + next((DIST / "posts").glob("rabbitmq*")).name + "/")
    page.evaluate("document.fonts.ready")
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    block = page.locator(".frame:not(.has-title) pre[data-language=python]").first
    block.evaluate("el => el.scrollIntoView({block:'center'})")
    button = block.locator(".copy-btn")
    height = block.bounding_box()["height"]

    def state(badge, copy):
        expect(button).to_have_css("opacity", str(copy))
        page.wait_for_function("""opacity => {
            const pre = document.querySelector('.frame:not(.has-title) pre[data-language=python]');
            return getComputedStyle(pre, '::before').opacity === opacity;
        }""", arg=str(badge))
        assert abs(block.bounding_box()["height"] - height) < 1

    state(1, 0)
    wait_for_scroll_end(page)
    # The first tap must only reveal the control, even directly over its hidden hit area.
    box = button.bounding_box()
    page.touchscreen.tap(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    state(0, 1)
    assert page.evaluate("copies.length") == 0
    button.tap()
    expect(button).to_have_class(re.compile("success"))
    state(1, 0)
    assert page.evaluate("copies.length") == 1
    # Simulate a held finger without relying on OS-specific text selection UI.
    pointer = {"pointerType": "touch", "pointerId": 9, "isPrimary": True}
    block.dispatch_event("pointerdown", pointer)
    state(0, 0)
    block.dispatch_event("pointerup", pointer)
    state(1, 0)
    block.tap(position={"x": 68, "y": 20})
    state(0, 1)
    page.evaluate("scrollBy(0, 36)")
    state(1, 0)
    page.evaluate("window.failCopy = true")
    block.tap(position={"x": 68, "y": 20})
    button.tap()
    expect(page.locator("#copy-notice")).not_to_be_empty()
    assert not errors, errors
    page.context.close()


def wait_for_chapter(page):
    page.wait_for_function("""() => {
        const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
        const navbar = document.querySelector('#navbar-wrapper');
        if (!target || getComputedStyle(navbar).opacity !== '1') return false;
        const bar = navbar.getBoundingClientRect();
        const gap = target.getBoundingClientRect().top - bar.bottom;
        return Math.abs(bar.top) < 1 && gap > 0 && gap < 20;
    }""")
    wait_for_scroll_end(page)
    expect(page.locator("#navbar-wrapper")).to_be_in_viewport()
    expect(page.locator("#navbar-wrapper")).to_have_css("opacity", "1")


def check_mobile_history(browser, base):
    page, errors = open_page(browser, base, 390, motion="no-preference")
    page.goto("/posts/" + next((DIST / "posts").glob("*-new-api-*")).name + "/")
    page.wait_for_function("!!window.swup")
    page.evaluate("document.fonts.ready")
    page.locator(".custom-md").evaluate("""md => Promise.all(md.getAnimations()
        .map(animation => animation.finished))""")
    for index in (6, 18):
        page.locator("#toc a").nth(index).evaluate("a => a.click()")
        wait_for_chapter(page)
    chapter = page.url
    # Back between chapters can change the article beneath an open sheet.
    page.locator("#mobile-toc-trigger").tap()
    expect(page.locator("#mobile-toc")).to_be_visible()
    page.go_back(wait_until="commit")
    expect(page.locator("#mobile-toc")).to_be_hidden()
    assert page.url != chapter
    wait_for_chapter(page)
    page.go_forward(wait_until="commit")
    wait_for_chapter(page)
    assert page.url == chapter
    # The initial article stylesheet and the navbar must survive a round trip.
    visit(page, page.locator("#navbar .navbar-panel > a"))
    page.wait_for_function("scrollY < 1")
    page.locator("#search-switch").tap()
    expect(page.locator("#search-panel")).to_have_js_property("inert", False)
    page.go_back(wait_until="commit")
    expect(page.locator("#search-panel")).to_have_js_property("inert", True)
    wait_for_chapter(page)
    assert page.url == chapter
    assert not errors, errors
    page.context.close()


def check_shared_link(browser, base):
    page, errors = open_page(browser, base, 390, motion="no-preference")
    # Open a deep link with many lazy screenshots above it in a fresh document.
    page.goto("/posts/" + next((DIST / "posts").glob("jetson-*")).name + "/")
    url = page.locator("#toc a").nth(-2).evaluate("a => a.href")
    # Leaving during Swup's idle imports can abort a module in Firefox.
    page.wait_for_function("!!window.swup")
    page.goto("about:blank")
    page.goto(url)
    page.evaluate("document.fonts.ready")
    # The native fragment jump can align the heading before the entrance ends
    # and the site's final scrollIntoView runs.
    page.wait_for_function("""() => !!window.swup &&
        [...document.querySelectorAll('main, #content-wrapper, .custom-md')]
            .every(el => el.getAnimations().every(a => a.playState === 'finished'))""")
    wait_for_chapter(page)
    # Reloading after reading further should not re-run the original jump.
    y = page.evaluate("scrollY + 360")
    scroll(page, y)
    wait_for_scroll_end(page)
    assert abs(page.evaluate("scrollY") - y) < 3
    page.reload()
    page.evaluate("document.fonts.ready")
    page.wait_for_function("y => Math.abs(scrollY - y) < 3", arg=y)
    wait_for_scroll_end(page)
    assert abs(page.evaluate("scrollY") - y) < 3
    assert not errors, errors
    page.context.close()


def check_heading_levels(browser, base):
    page, errors = open_page(browser, base, 390)
    page.goto("/posts/" + next((DIST / "posts").glob("rabbitmq*")).name + "/")
    page.wait_for_function("!!window.swup")
    page.evaluate("document.fonts.ready")
    # This post starts at H2, so a three-level TOC lists H2 through H4.
    ids = page.locator(".custom-md :is(h2,h3,h4)[id]").evaluate_all(
        "headings => headings.map(h => h.id)")
    assert page.locator("#toc a").evaluate_all(
        "links => links.map(a => decodeURIComponent(a.hash.slice(1)))") == ids
    for level in range(2, 5):
        heading = page.locator(f".custom-md h{level}[id]").first
        page.locator("#mobile-toc-trigger").tap()
        item = page.locator(f'#mobile-toc a[data-level="{level - 2}"]').first
        item.tap()
        wait_for_chapter(page)
        assert page.evaluate("decodeURIComponent(location.hash.slice(1))") == heading.get_attribute("id")
        expect(heading).to_be_focused()
        page.keyboard.press("Tab")
        expect(heading.locator("a.anchor")).to_be_focused()
        scroll(page, page.evaluate("scrollY + 80"))
        expect(page.locator("#navbar-wrapper")).to_have_css("opacity", "0")
        # Swup handles the heading's own permalink separately from TOC links.
        heading.locator("a.anchor").evaluate("link => link.click()")
        wait_for_chapter(page)
    # Deeper headings still reveal the navbar through their own permalinks.
    deep = page.locator(".custom-md h5[id]").first
    scroll(page, page.evaluate("scrollY + 80"))
    expect(page.locator("#navbar-wrapper")).to_have_css("opacity", "0")
    deep.locator("a.anchor").evaluate("link => link.click()")
    wait_for_chapter(page)
    assert page.evaluate("decodeURIComponent(location.hash.slice(1))") == deep.get_attribute("id")
    # Open the shared link without reusing the current page's scroll position.
    shared_link = page.url
    page.emulate_media(reduced_motion="no-preference")
    page.goto("about:blank")
    page.goto(shared_link)
    wait_for_chapter(page)
    # Interrupt a jump and deliver the previous scrollend during the new one.
    start = page.evaluate("scrollY")
    page.locator("#toc a").first.evaluate("link => link.click()")
    page.wait_for_function("start => scrollY < start - 20", arg=start)
    link = page.locator('#toc a[data-level="1"]').nth(-2)
    link.evaluate("""link => {
        link.click();
        document.dispatchEvent(new Event('scrollend'));
    }""")
    wait_for_chapter(page)
    assert page.url == link.evaluate("link => link.href")
    assert not errors, errors
    page.context.close()


def check_sheet(browser, base, motion):
    page, errors = open_page(browser, base, 390, motion=motion)
    page.goto("/posts/" + next((DIST / "posts").glob("*-new-api-*")).name + "/")
    page.evaluate("document.fonts.ready")
    sheet = page.locator("#mobile-toc")
    trigger = page.locator("#mobile-toc-trigger")
    back = page.locator("#back-to-top-btn")

    def settle():
        sheet.evaluate("d => Promise.all(d.getAnimations().map(a => a.finished))")

    def drag(distance):
        y = sheet.locator(".toc-handle").bounding_box()["y"] + 12
        page.mouse.move(110, y)
        page.mouse.down()
        page.mouse.move(110, y + distance, steps=4)
        assert abs(sheet.bounding_box()["y"] - (y - 12 + distance)) < 2
        page.mouse.up()

    # The TOC stays in thumb reach as the upper button appears and disappears.
    initial_y = trigger.bounding_box()["y"]
    for position, hidden in [(0, True), (360, False), (280, False), (160, True)]:
        scroll(page, position)
        expect(back).to_have_js_property("inert", hidden)
        expect(back).to_have_css("opacity", "0" if hidden else "1")
        assert abs(trigger.bounding_box()["y"] - initial_y) < 1

    scroll(page, 12000)
    page.wait_for_function("document.querySelector('#navbar-wrapper').classList.contains('navbar-hidden')")
    scroll(page, 11600)
    page.wait_for_function("!document.querySelector('#navbar-wrapper').classList.contains('navbar-hidden')")
    assert back.bounding_box()["y"] < initial_y
    trigger.tap()
    expect(trigger).to_have_attribute("aria-expanded", "true")
    expect(page.locator(".reading-controls")).to_have_css("opacity", "0")
    settle()
    assert sheet.evaluate("""dialog => {
        const style = getComputedStyle(dialog, '::backdrop');
        return style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backdropFilter === 'none';
    }""")
    expect(sheet.locator("a")).to_have_count(page.locator("#toc a").count())
    expect(sheet.locator('[aria-current="location"]')).to_be_in_viewport()
    top = sheet.bounding_box()["y"]
    drag(14)
    settle()
    assert abs(sheet.bounding_box()["y"] - top) < 1
    drag(130)
    expect(sheet).to_be_hidden()
    expect(trigger).to_have_attribute("aria-expanded", "false")
    expect(page.locator(".reading-controls")).to_have_css("opacity", "1")

    # Check motion in the same frame as each click, independent of machine speed.
    for button in [trigger, sheet.locator("button")]:
        animating = button.evaluate("""button => {
            button.click();
            return document.querySelector('#mobile-toc').getAnimations()
                .some(animation => animation.transitionProperty === 'transform');
        }""")
        assert animating == (motion == "no-preference")
        settle()
    expect(sheet).to_be_hidden()
    trigger.tap()
    page.keyboard.press("Escape")
    expect(sheet).to_be_hidden()
    trigger.tap()
    page.touchscreen.tap(80, 80)
    expect(sheet).to_be_hidden()
    assert abs(page.evaluate("scrollY") - 11600) < 2

    # Interrupt a return to the top. The active chapter must match the frozen page.
    back.tap()
    page.wait_for_function("scrollY < 11600")
    position = trigger.evaluate("button => { const y = scrollY; button.click(); return y; }")
    settle()
    wait_for_scroll_end(page)
    assert abs(page.evaluate("scrollY") - position) < 2
    previous_length = page.evaluate("history.length")
    sheet.locator("a").nth(10).tap()
    expect(sheet).to_be_hidden()
    wait_for_chapter(page)
    assert page.evaluate("history.length") == previous_length + 1
    scroll(page, page.evaluate("scrollY + 160"))
    expect(page.locator("#navbar-wrapper")).to_have_css("opacity", "0")
    back.tap()
    page.wait_for_function("scrollY < 1")
    expect(back).to_have_js_property("inert", True)
    assert abs(trigger.bounding_box()["y"] - initial_y) < 1

    # A canceled open and external [open] removal must undo both the native
    # modal and the temporary offscreen styles before the next interaction.
    if motion == "reduce":
        page.evaluate("document.fonts.ready")
        sections = page.locator(".custom-md > section")
        before = sections.evaluate_all("nodes => nodes.map(s => s.getAttribute('style'))")
        if sheet.evaluate("d => 'onbeforetoggle' in d"):
            sheet.evaluate("""d => d.addEventListener('beforetoggle',
                e => e.preventDefault(), {once: true})""")
            trigger.evaluate("b => b.click()")
            expect(sheet).to_be_hidden()
            expect(trigger).to_have_attribute("aria-expanded", "false")
            assert sections.evaluate_all("nodes => nodes.map(s => s.getAttribute('style'))") == before
        trigger.evaluate("b => b.click()")
        assert sheet.evaluate("d => d.matches(':modal')")
        if page.evaluate("""CSS.supports('contain-intrinsic-block-size', '1px') &&
                            CSS.supports('content-visibility', 'hidden')"""):
            assert sections.evaluate_all("nodes => nodes.some(s => s.style.contentVisibility === 'hidden')")
        sheet.evaluate("d => d.removeAttribute('open')")
        expect(trigger).to_have_attribute("aria-expanded", "false")
        assert sheet.evaluate("d => !d.open && !d.matches(':modal')")
        assert not page.evaluate("document.documentElement.hasAttribute('data-mobile-toc-open')")
        assert sections.evaluate_all("nodes => nodes.map(s => s.getAttribute('style'))") == before
        trigger.focus()
        expect(trigger).to_be_focused()
    assert not errors, errors
    page.context.close()


def check_keyboard(browser, base):
    page, errors = open_page(browser, base, 1440)
    page.goto("/")
    page.wait_for_function("!!window.swup")
    page.evaluate("document.fonts.ready")
    page.wait_for_function("document.hasFocus() && getComputedStyle(document.querySelector('#navbar')).opacity === '1'")
    page.bring_to_front()
    wait_for_scroll_end(page)
    page.keyboard.press("Tab")
    expect(page.locator('a[href="#swup-container"]')).to_be_focused()
    page.keyboard.press("Enter")
    expect(page.locator("main")).to_be_focused()
    scroll(page, 0)
    search = page.locator("#search-bar input")
    search.fill("New API")
    first = page.locator("#search-panel a").first
    expect(first).to_contain_text("New API")
    palette = page.locator("#display-settings-switch")
    palette.press("Enter")
    expect(palette).to_have_attribute("aria-expanded", "true")
    page.locator("#scheme-switch").hover()
    expect(page.locator("#light-dark-panel")).to_have_js_property("inert", True)
    expect(palette).to_have_attribute("aria-expanded", "true")
    page.mouse.move(0, 0)
    page.keyboard.press("Shift+Tab")
    expect(search).to_be_focused()
    expect(palette).to_have_attribute("aria-expanded", "false")
    expect(first).to_contain_text("New API")
    search.press("Escape")
    expect(search).to_be_focused()
    expect(page.locator("#search-panel")).to_have_js_property("inert", True)
    search.fill("New API")
    expect(first).to_contain_text("New API")
    page.locator("#scheme-switch").hover()
    expect(page.locator("#light-dark-panel")).to_have_js_property("inert", True)
    expect(page.locator("#search-panel")).to_have_js_property("inert", False)
    # Click without moving the pointer off the switch and back.
    page.mouse.down()
    page.mouse.up()
    expect(page.locator("#search-panel")).to_have_js_property("inert", True)
    expect(page.locator("#light-dark-panel")).to_have_js_property("inert", False)
    expect(page.locator("#scheme-switch")).to_have_attribute("aria-expanded", "true")
    assert page.evaluate("localStorage.theme") == "light"
    page.keyboard.press("Escape")
    expect(page.locator("#scheme-switch")).to_be_focused()
    expect(page.locator("#light-dark-panel")).to_have_js_property("inert", True)
    search.focus()
    expect(search).to_have_value("New API")
    expect(page.locator("#search-panel")).to_have_js_property("inert", False)
    # Escape leaves focus in the field. Typing must also dismiss a subsequent hover.
    search.press("Escape")
    page.mouse.move(0, 0)
    page.locator("#scheme-switch").hover()
    expect(page.locator("#light-dark-panel")).to_have_js_property("inert", False)
    search.fill("New API")
    expect(first).to_contain_text("New API")
    expect(page.locator("#light-dark-panel")).to_have_js_property("inert", True)
    search.dispatch_event("keydown", {"key": "Enter", "isComposing": True})
    expect(search).to_be_focused()
    search.press("ArrowDown")
    expect(first).to_be_focused()
    page.keyboard.press("ArrowUp")
    expect(search).to_be_focused()
    search.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(page.locator("main h1")).to_contain_text("New API")
    page.wait_for_function("!document.documentElement.classList.contains('is-changing')")
    anchor = page.locator(".custom-md a.anchor").first
    anchor.focus()
    expect(anchor).to_have_css("opacity", "1")
    expect(anchor).to_have_accessible_name(re.compile(r"[^#\s]"))
    assert not errors, errors
    page.context.close()


def check_history(browser, base, motion):
    page, errors = open_page(browser, base, 1440, motion=motion)
    page.goto("/posts/" + next((DIST / "posts").glob("*-new-api-*")).name + "/")
    page.evaluate("document.fonts.ready")
    page.wait_for_function("!!window.swup")
    page.wait_for_function("""document.querySelector('#content-wrapper').getAnimations()
        .every(animation => animation.playState === 'finished')""")
    scroll(page, 3500)
    wait_for_scroll_end(page)
    positions = [3500]
    for i in (6, 10):
        # Scroll only the sidebar. Playwright's implicit scrollIntoView can
        # otherwise shift the article itself before dispatching the click.
        link = page.locator("#toc a").nth(i)
        link.evaluate("""link => {
            const list = link.closest('#toc-inner-wrapper');
            const offset = link.getBoundingClientRect().top - list.getBoundingClientRect().top;
            list.scrollTo({top: list.scrollTop + offset - list.clientHeight / 2, behavior: 'instant'});
        }""")
        link.click()
        wait_for_chapter(page)
        positions.append(page.evaluate("scrollY"))
    for target in (positions[1], positions[0]):
        page.go_back(wait_until="commit")
        page.wait_for_function("y => Math.abs(scrollY - y) < 3", arg=target)
        wait_for_scroll_end(page)
    page.go_forward(wait_until="commit")
    page.wait_for_function("y => Math.abs(scrollY - y) < 3", arg=positions[1])
    assert not errors, errors
    page.context.close()


def run(name, base):
    with sync_playwright() as pw:
        browser = (pw.chromium.launch(channel="msedge") if name == "msedge"
                   else getattr(pw, name).launch())
        try:
            for test, args in [
                (check_scrolled_home, ()),
                (check_page_links, ()), (check_interrupted_back, ()),
                (check_skip_history, ()), (check_pending_filter, ()),
                (check_archive_loading, ()), (check_archive_loading, ("/archive/index.html",)),
                (check_archive_bookmark, ()), (check_archive_scroll, ()),
                (check_navigation, ()), (check_article_menu, ()),
                (check_code, (390,)), (check_code, (320,)),
                (check_heading_levels, ()), (check_mobile_history, ()),
                (check_shared_link, ()),
                (check_sheet, ("reduce",)), (check_sheet, ("no-preference",)),
                (check_keyboard, ()),
                (check_history, ("reduce",)), (check_history, ("no-preference",)),
            ]:
                test(browser, base, *args)
                print(name, test.__name__, *args, "passed", flush=True)
        finally:
            browser.close()


if __name__ == "__main__":
    if not (DIST / "pagefind/pagefind.js").is_file():
        raise SystemExit("Build the production site with pnpm build first.")
    with ThreadingHTTPServer(("127.0.0.1", 0), StaticSite) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for engine in sys.argv[1:] or ["chromium"]:
                run(engine, f"http://127.0.0.1:{server.server_port}")
        finally:
            server.shutdown()
