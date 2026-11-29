#!/usr/bin/env python3
"""Time keystrokes from one browser to another on a shared canvas. Run `python measure-canvas-keystroke.py -h`.

Browser A types 200 characters at 8 a second while browser B types in another paragraph. Each character is timed
from its `keydown` in A to its appearance in B's DOM. Prints p50, p95, and p99, and exits 1 when p95 is 200 ms or more
or when a character never reaches B. Both browsers run on this machine, so their clocks agree.

Passwords come only from KEYSTROKE_A_PASSWORD and KEYSTROKE_B_PASSWORD, so they stay out of shell history and
process lists. The two paragraphs the run types are deleted again before the browsers close, even when it fails.
"""

import argparse
import asyncio
import math
import os
import random
import string
import sys

from playwright.async_api import async_playwright

CHARACTERS = 200
RATE = 8
BUDGET_MS = 200
SETTLE_S = 10
EDITOR = '[contenteditable="true"][aria-placeholder="Type / for blocks"]'
NOW = "performance.timeOrigin + performance.now()"

RECORD_KEYDOWNS = f"""() => {{
  window.__keydowns = [];
  window.addEventListener('keydown', (event) => {{
    if (event.key.length === 1) window.__keydowns.push({NOW});
  }}, {{ capture: true }});
}}"""

WATCH_PARAGRAPH = f"""([selector, marker]) => {{
  window.__arrivals = [];
  const root = document.querySelector(selector);
  const record = () => {{
    const paragraph = [...root.children].find((node) => node.textContent.startsWith(marker));
    if (!paragraph) return;
    const now = {NOW};
    const typed = paragraph.textContent.length - marker.length;
    while (window.__arrivals.length < typed) window.__arrivals.push(now);
  }};
  new MutationObserver(record).observe(root, {{ subtree: true, childList: true, characterData: true }});
  record();
}}"""

SELECT_CONTENTS = """(node) => {
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}"""


def option(value, env, name):
    found = value or os.environ.get(env)
    if not found:
        sys.exit(f"missing {name}: pass it as an argument or set {env}")
    return found


def secret(env, name):
    found = os.environ.get(env)
    if not found:
        sys.exit(f"missing {name}: set {env}")
    return found


def parse_args():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--app-url", help="the client, for example http://localhost:3000 (CONDUIT_APP_URL)")
    parser.add_argument("--api-url", help="the API, for example http://localhost:3333 (CONDUIT_API_URL)")
    parser.add_argument("--canvas-id", help="a canvas both users can edit (CONDUIT_CANVAS_ID)")
    parser.add_argument("--workspace-id", help="the canvas's workspace (CONDUIT_WORKSPACE_ID)")
    parser.add_argument("--a-email", help="user A's email (KEYSTROKE_A_EMAIL)")
    parser.add_argument("--b-email", help="user B's email (KEYSTROKE_B_EMAIL)")
    parser.add_argument("--headed", action="store_true", help="show both browsers")
    args = parser.parse_args()
    return {
        "app": option(args.app_url, "CONDUIT_APP_URL", "the app URL").rstrip("/"),
        "api": option(args.api_url, "CONDUIT_API_URL", "the API URL").rstrip("/"),
        "canvas": option(args.canvas_id, "CONDUIT_CANVAS_ID", "the canvas id"),
        "workspace": option(args.workspace_id, "CONDUIT_WORKSPACE_ID", "the workspace id"),
        "a": (option(args.a_email, "KEYSTROKE_A_EMAIL", "user A's email"),
              secret("KEYSTROKE_A_PASSWORD", "user A's password")),
        "b": (option(args.b_email, "KEYSTROKE_B_EMAIL", "user B's email"),
              secret("KEYSTROKE_B_PASSWORD", "user B's password")),
        "headed": args.headed,
    }


async def open_canvas(playwright, config, account):
    browser = await playwright.chromium.launch(headless=not config["headed"])
    context = await browser.new_context()
    email, password = account
    response = await context.request.post(
        f"{config['api']}/auth/sign-in/email",
        data={"email": email, "password": password},
        headers={"Origin": config["app"]},
    )
    if not response.ok:
        sys.exit(f"sign-in failed for {email}: HTTP {response.status}")
    # A session made through the API has no active workspace, and the canvas API refuses without one.
    response = await context.request.post(
        f"{config['api']}/auth/organization/set-active",
        data={"organizationId": config["workspace"]},
        headers={"Origin": config["app"]},
    )
    if not response.ok:
        sys.exit(f"could not open the workspace for {email}: HTTP {response.status}")
    page = await context.new_page()
    await page.goto(f"{config['app']}/canvases/{config['canvas']}")
    await page.locator(EDITOR).wait_for(state="visible", timeout=60_000)
    return browser, page


async def start_paragraph(page, text):
    await page.locator(EDITOR).click()
    await page.keyboard.press("Control+End")
    await page.keyboard.press("Enter")
    await page.keyboard.type(text)


async def remove_paragraph(page, marker):
    paragraph = page.locator(EDITOR).locator(":scope > *", has_text=marker)
    if await paragraph.count() == 0:
        return
    await paragraph.first.click()
    await paragraph.first.evaluate(SELECT_CONTENTS)
    await page.wait_for_timeout(100)
    await page.keyboard.press("Backspace")
    await page.keyboard.press("Backspace")


async def remove_typed(page_a, page_b, marker_a, marker_b):
    for page, marker, other in ((page_a, marker_a, page_b), (page_b, marker_b, page_a)):
        try:
            await remove_paragraph(page, marker)
            await other.get_by_text(marker).wait_for(state="detached", timeout=SETTLE_S * 1000)
        except Exception as error:
            print(f"warning: could not remove {marker}: {error}", file=sys.stderr)


async def type_paced(page, text):
    loop = asyncio.get_running_loop()
    start = loop.time()
    for index, character in enumerate(text):
        await asyncio.sleep(max(0, start + index / RATE - loop.time()))
        await page.keyboard.type(character)


def percentile(sorted_values, fraction):
    return sorted_values[max(0, math.ceil(fraction * len(sorted_values)) - 1)]


async def measure(config):
    tag = "".join(random.choices(string.ascii_lowercase, k=6))
    marker_a, marker_b = f"keystroke-{tag}-a:", f"keystroke-{tag}-b:"
    payload = "".join(random.choices(string.ascii_lowercase, k=CHARACTERS))
    async with async_playwright() as playwright:
        browser_a, page_a = await open_canvas(playwright, config, config["a"])
        browser_b, page_b = await open_canvas(playwright, config, config["b"])
        try:
            try:
                await start_paragraph(page_a, marker_a)
                await page_b.get_by_text(marker_a).wait_for(timeout=30_000)
                await page_b.evaluate(WATCH_PARAGRAPH, [EDITOR, marker_a])
                await start_paragraph(page_b, marker_b)
                await page_a.evaluate(RECORD_KEYDOWNS)

                await asyncio.gather(
                    type_paced(page_a, payload),
                    type_paced(page_b, "".join(random.choices(string.ascii_lowercase, k=CHARACTERS))),
                )
                await page_b.wait_for_function(
                    f"window.__arrivals.length >= {CHARACTERS}", timeout=SETTLE_S * 1000
                )
            except Exception as error:
                print(f"warning: {error}", file=sys.stderr)
            sent = await page_a.evaluate("window.__keydowns ?? []")
            arrived = await page_b.evaluate("window.__arrivals ?? []")
        finally:
            await remove_typed(page_a, page_b, marker_a, marker_b)
            await browser_a.close()
            await browser_b.close()
    return sent, arrived


def main():
    config = parse_args()
    sent, arrived = asyncio.run(measure(config))
    if len(sent) < CHARACTERS:
        sys.exit(f"only {len(sent)} of {CHARACTERS} keydowns were recorded in browser A")
    if len(arrived) < CHARACTERS:
        print(f"only {len(arrived)} of {CHARACTERS} characters reached browser B", file=sys.stderr)
        sys.exit(1)
    latencies = sorted(arrived[index] - sent[index] for index in range(CHARACTERS))
    p50, p95, p99 = (percentile(latencies, fraction) for fraction in (0.5, 0.95, 0.99))
    print(f"characters={CHARACTERS} p50={p50:.0f}ms p95={p95:.0f}ms p99={p99:.0f}ms")
    if p95 >= BUDGET_MS:
        print(f"p95 {p95:.0f}ms is at or over the {BUDGET_MS}ms budget", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
