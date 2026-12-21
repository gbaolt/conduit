"""Repeatable M5 Issues exit check and smoke tests (two live signed-in sessions).

Run from repository root:
  python .agents/skills/verify-conduit/scripts/drive.py run --script .agents/skills/verify-conduit/scripts/m5-exit-check.py

Prerequisites:
  - Conduit dev servers running (`drive.py launch` and `drive.py doctor` passing).
  - `account` journey creates Member A and a fresh workspace; this script adds Member B
    via the workspace join link in a second independent Playwright browser context.

Evidence rules:
  - Every mutation asserts the state BEFORE and AFTER the action.
  - Missing controls fail immediately (no silent `if count > 0` skips).
  - Records the exact git HEAD SHA and test accounts in report.md.
"""

from dataclasses import dataclass
import json
import re
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any
from playwright.sync_api import expect

ROOT = Path(__file__).resolve().parents[4]
SCRIPTS = Path(__file__).resolve().parent
APP = "http://localhost:3000"
PASSWORD = "Verify-pass-1A!"
NAV_TIMEOUT = 180_000
ACTION_TIMEOUT = 30_000


@dataclass
class M5Context:
    run: Any
    page_a: Any
    page_b: Any
    email_b: str
    name_b: str
    ts: int
    work_channel: str
    work_prefix: str
    work_url: str = ""
    source_text: str = ""
    source_msg_id: str = ""
    issue_key: str = ""
    secret_channel: str = ""
    secret_url: str = ""
    sec_key: str = ""
    sec_title: str = ""


def _git_head():
    out = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return out.stdout.strip()


def _mark_verified(email):
    script = SCRIPTS / "mark-verified.mts"
    pnpm = shutil.which("pnpm")
    if not pnpm:
        raise RuntimeError("pnpm is not on PATH")
    done = subprocess.run(
        [pnpm, "exec", "tsx", str(script), email],
        cwd=ROOT / "apps/server",
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    return done.returncode == 0, (done.stdout + done.stderr).strip().splitlines()[-1:]


def _visit(page, url=None):
    if url:
        page.goto(url, timeout=NAV_TIMEOUT)
    else:
        page.reload(timeout=NAV_TIMEOUT)
    page.wait_for_load_state("networkidle", timeout=NAV_TIMEOUT)


def _shot(run, page, caption):
    """Take a screenshot from a specific page (Session A or Session B) into run.folder."""
    n = len(run.steps) + 1
    slug = re.sub(r"[^a-z0-9]+", "-", f"{run.journey}-{caption}".lower()).strip("-")[:60]
    path = run.folder / f"{n:02d}-{slug}.png"
    page.screenshot(path=path, full_page=False)
    run.steps.append({"journey": run.journey, "caption": caption, "path": path, "url": page.url})
    return path


def _channel_link(name):
    return re.compile(rf"^{re.escape(name)}( , (unread|draft|muted))*$")


def _send_message(page, room_name, text):
    box = page.get_by_role("textbox", name=re.compile(rf"^Message #{re.escape(room_name)}$"))
    box.wait_for(timeout=NAV_TIMEOUT)
    box.click()
    box.type(text)
    page.keyboard.press("Enter")
    log = page.get_by_role("log")
    sent = log.get_by_role("article").filter(has_text=text)
    expect(sent).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(sent).not_to_have_accessible_name(re.compile("sending"), timeout=ACTION_TIMEOUT)
    return sent


def _open_message_more_menu(article):
    article.hover()
    more = article.get_by_role("button", name="More actions")
    expect(more).to_be_visible(timeout=ACTION_TIMEOUT)
    more.click()


def _close_filter_menu(page):
    menu = page.get_by_role("menu")
    page.keyboard.press("Escape")
    expect(menu).to_have_count(1, timeout=ACTION_TIMEOUT)
    page.keyboard.press("Escape")
    expect(menu).to_have_count(0, timeout=ACTION_TIMEOUT)


def _create_channel(page, name, private=False):
    nav = page.get_by_role("navigation", name="Channels and direct messages")
    nav.get_by_role("group", name="Channels").get_by_role("button", name="Add channels").click(timeout=ACTION_TIMEOUT)
    page.get_by_role("menuitem", name="Create a new channel").click()
    dialog = page.get_by_role("dialog", name="Create a channel")
    expect(dialog).to_be_visible(timeout=ACTION_TIMEOUT)
    dialog.get_by_role("textbox", name="Name").fill(name)
    if private:
        priv = dialog.get_by_role("checkbox", name="Make private")
        expect(priv).to_be_visible(timeout=ACTION_TIMEOUT)
        priv.click()
    dialog.get_by_role("button", name="Create channel").click()
    page.wait_for_url("**/channels/**", timeout=NAV_TIMEOUT)
    expect(page.get_by_role("heading", name=name, level=1)).to_be_visible(timeout=NAV_TIMEOUT)
    return page.url.split("?")[0]


def _enable_issues(page, channel_name, prefix):
    add_btn = page.get_by_role("button", name="Add to channel")
    expect(add_btn).to_be_visible(timeout=ACTION_TIMEOUT)
    add_btn.click()
    item = page.get_by_role("menuitem", name="Issues")
    expect(item).to_be_visible(timeout=ACTION_TIMEOUT)
    item.click()
    dialog = page.get_by_role("dialog", name=f"Turn on Issues in #{channel_name}")
    expect(dialog).to_be_visible(timeout=ACTION_TIMEOUT)
    prefix_input = dialog.get_by_role("textbox", name="Issue prefix")
    prefix_input.fill(prefix)
    dialog.get_by_role("button", name="Turn on Issues").click()
    expect(dialog).to_be_hidden(timeout=ACTION_TIMEOUT)
    issues_tab = page.get_by_role("tab", name="Issues")
    expect(issues_tab).to_be_visible(timeout=ACTION_TIMEOUT)
    return issues_tab


def _sign_up_teammate_and_join(run, browser, join_url, workspace_name, default_channel):
    ctx_b = browser.new_context(viewport={"width": 1440, "height": 900})
    page_b = ctx_b.new_page()
    page_b.on(
        "console",
        lambda m: m.type == "error"
        and not m.text.startswith("Failed to load resource")
        and run.console_errors.append(f"[session-b] {m.text}"),
    )
    page_b.on(
        "response",
        lambda r: r.status >= 400
        and run.console_errors.append(
            f"[session-b] {r.status} {r.request.method} {r.url.split('?')[0]} (journey {run.journey})"
        ),
    )
    page_b.on("pageerror", lambda e: run.console_errors.append(f"[session-b] {e}"))

    ts = int(time.time())
    email_b = f"delivered+m5teammate{ts}@resend.dev"
    name_b = f"Teammate {ts % 10000}"

    _visit(page_b, f"{APP}/sign-up")
    page_b.get_by_label("Name").fill(name_b)
    page_b.get_by_label("Email").fill(email_b)
    page_b.get_by_label("Password", exact=True).fill(PASSWORD)
    page_b.get_by_label("Confirm your password").fill(PASSWORD)
    page_b.get_by_role("checkbox", name="I agree to all Terms").click()
    page_b.get_by_role("button", name="Create account").click()
    page_b.wait_for_url("**/verify-email**", timeout=NAV_TIMEOUT)

    ok, out = _mark_verified(email_b)
    run.check(ok, f"marked teammate {email_b} verified ({' '.join(out)})")

    _visit(page_b, f"{APP}/sign-in")
    page_b.get_by_label("Email").fill(email_b)
    page_b.get_by_label("Password", exact=True).fill(PASSWORD)
    page_b.get_by_role("button", name="Sign in").click()
    page_b.wait_for_url("**/onboarding**", timeout=NAV_TIMEOUT)

    _visit(page_b, join_url)
    join_btn = page_b.get_by_role("button", name="Join", exact=True)
    expect(join_btn).to_be_visible(timeout=ACTION_TIMEOUT)
    join_btn.click()
    page_b.wait_for_url("**/channels/**", timeout=NAV_TIMEOUT)
    nav_b = page_b.get_by_role("navigation", name="Channels and direct messages")
    expect(nav_b.get_by_role("button", name=workspace_name)).to_be_visible(timeout=NAV_TIMEOUT)
    expect(nav_b.get_by_role("link", name=_channel_link(default_channel))).to_be_visible(timeout=NAV_TIMEOUT)
    run.check(True, f"{name_b} ({email_b}) joined workspace '{workspace_name}' via join link")
    return ctx_b, page_b, email_b, name_b


def _join_public_channel(page, channel_url, channel_name):
    _visit(page, channel_url)
    expect(page.get_by_role("heading", name=channel_name, level=1)).to_be_visible(timeout=NAV_TIMEOUT)
    join_btn = page.get_by_role("button", name=re.compile(r"^Join channel$", re.I))
    expect(join_btn).to_be_visible(timeout=ACTION_TIMEOUT)
    join_btn.click()
    expect(join_btn).to_be_hidden(timeout=ACTION_TIMEOUT)
    expect(page.get_by_role("textbox", name=re.compile(rf"^Message #{re.escape(channel_name)}$"))).to_be_visible(
        timeout=ACTION_TIMEOUT
    )


def _exit_check(ctx: M5Context):
    """Part 1: Core M5 exit check across two live signed-in sessions."""
    run, page_a, page_b = ctx.run, ctx.page_a, ctx.page_b

    page_a.get_by_role("link", name="Home").click()
    page_a.wait_for_url("**/channels/**", timeout=NAV_TIMEOUT)
    ctx.work_url = _create_channel(page_a, ctx.work_channel, private=False)
    _enable_issues(page_a, ctx.work_channel, ctx.work_prefix)
    _shot(run, page_a, "issues-enabled-in-channel")
    run.check(True, f"Member A enabled Issues (prefix {ctx.work_prefix}) in #{ctx.work_channel}")

    # Member B joins work_channel so both members can read/post/edit issues there
    _join_public_channel(page_b, ctx.work_url, ctx.work_channel)

    # Member A switches back to Messages tab, posts source message, uses Create issue
    page_a.get_by_role("tab", name="Messages").click()
    ctx.source_text = f"Ship invite flow audit {ctx.ts} omega77"
    source_article = _send_message(page_a, ctx.work_channel, ctx.source_text)
    ctx.source_msg_id = source_article.locator("xpath=ancestor::*[@data-message-id][1]").get_attribute(
        "data-message-id"
    )
    run.check(bool(ctx.source_msg_id), f"recorded source message id: {ctx.source_msg_id}")
    _open_message_more_menu(source_article)
    create_issue_item = page_a.get_by_role("menuitem", name="Create issue")
    expect(create_issue_item).to_be_visible(timeout=ACTION_TIMEOUT)
    create_issue_item.click()

    composer = page_a.get_by_role("dialog", name="New issue")
    expect(composer).to_be_visible(timeout=ACTION_TIMEOUT)

    # Assign Member B
    assignee_trigger = composer.get_by_role("button", name="Assignee")
    expect(assignee_trigger).to_be_visible(timeout=ACTION_TIMEOUT)
    assignee_trigger.click()
    option_b = page_a.get_by_role("option", name=ctx.name_b)
    expect(option_b).to_be_visible(timeout=ACTION_TIMEOUT)
    option_b.click()
    expect(assignee_trigger).to_contain_text(ctx.name_b, timeout=ACTION_TIMEOUT)

    # Set a due date via the calendar picker (day 15 never collides with outside-month days)
    due_trigger = composer.get_by_role("button", name="Due date")
    expect(due_trigger).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(due_trigger).to_contain_text("None")
    due_trigger.click()
    day_btn = page_a.get_by_role("gridcell", name=re.compile(r"\b15\b")).first
    expect(day_btn).to_be_visible(timeout=ACTION_TIMEOUT)
    day_btn.click()
    expect(due_trigger).not_to_contain_text("None", timeout=ACTION_TIMEOUT)

    _shot(run, page_a, "create-issue-dialog-filled")
    composer.get_by_role("button", name="Create issue").click()
    expect(composer).to_be_hidden(timeout=ACTION_TIMEOUT)

    # Verify issue card appears in work_channel
    ctx.issue_key = f"{ctx.work_prefix}-1"
    card_a = page_a.get_by_role("group", name=f"Issue {ctx.issue_key}: {ctx.source_text}")
    expect(card_a).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(card_a).to_contain_text("Todo")
    expect(card_a).to_contain_text(ctx.name_b)

    # Record root message ID and channel message count BEFORE completion
    root_wrapper_before = card_a.locator("xpath=ancestor::*[@data-message-id][1]")
    expect(root_wrapper_before).to_be_visible(timeout=ACTION_TIMEOUT)
    root_id_before = root_wrapper_before.get_attribute("data-message-id")
    msg_count_before = page_a.get_by_role("log").get_by_role("article").count()
    run.check(bool(root_id_before), f"recorded issue card root message id: {root_id_before}")
    run.check(msg_count_before == 2, f"channel message count before completion is {msg_count_before} (source + card)")
    _shot(run, page_a, "channel-card-before-done")

    # Open issue detail from card and verify backlink to source message
    card_a.get_by_role("button", name=f"Open {ctx.issue_key}").click()
    detail_section = page_a.get_by_role("region", name=f"Issue {ctx.issue_key}")
    expect(detail_section).to_be_visible(timeout=ACTION_TIMEOUT)
    backlink = detail_section.get_by_role("link", name="View original message")
    expect(backlink).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(backlink).to_have_attribute("href", re.compile(rf"message={re.escape(ctx.source_msg_id)}"), timeout=ACTION_TIMEOUT)
    _shot(run, page_a, "issue-detail-with-backlink")
    backlink.click()
    expect(detail_section).to_be_hidden(timeout=ACTION_TIMEOUT)
    expect(page_a.get_by_role("tab", name="Messages")).to_have_attribute("aria-selected", "true", timeout=ACTION_TIMEOUT)
    expect(page_a.locator(f'[data-message-id="{ctx.source_msg_id}"]').get_by_role("article")).to_be_visible(
        timeout=ACTION_TIMEOUT
    )
    run.check(True, "opening backlink from issue detail navigates back to the source message")

    # Keep Session A on work_channel Messages tab watching issue card (NO reload!)
    expect(card_a).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(card_a).to_contain_text("Todo")

    # Step 2: Member B opens /issues -> My issues and marks issue_key Done using ONLY keyboard
    _visit(page_b, f"{APP}/issues")
    my_issues_tab = page_b.get_by_role("tab", name="My issues")
    expect(my_issues_tab).to_be_visible(timeout=NAV_TIMEOUT)
    expect(my_issues_tab).to_have_attribute("aria-selected", "true", timeout=ACTION_TIMEOUT)

    row_b = page_b.get_by_role("button", name=f"Open {ctx.issue_key} {ctx.source_text}")
    expect(row_b).to_be_visible(timeout=ACTION_TIMEOUT)
    desc_before = row_b.get_attribute("aria-description") or ""
    run.check(
        "Todo" in desc_before and "Done" not in desc_before,
        f"before keyboard edit, {ctx.issue_key} is Todo ({desc_before})",
    )
    _shot(run, page_b, "teammate-my-issues-before-done")

    # Reach issue_key row using ONLY keyboard (Tab from active tab until data-issue-key == issue_key)
    my_issues_tab.focus()
    reached = False
    for _ in range(30):
        page_b.keyboard.press("Tab")
        active_key = page_b.evaluate("() => document.activeElement?.getAttribute('data-issue-key')")
        if active_key == ctx.issue_key:
            reached = True
            break
    run.check(reached, f"reached {ctx.issue_key} on My issues using only keyboard Tab navigation")

    # Press 's' to open status command menu, then '4' for Done (Backlog=1, Todo=2, In progress=3, Done=4)
    page_b.keyboard.press("s")
    status_cmd = page_b.get_by_role("combobox", name=f"Change status for {ctx.issue_key}")
    expect(status_cmd).to_be_visible(timeout=ACTION_TIMEOUT)
    _shot(run, page_b, "teammate-status-command-menu-keyboard")
    page_b.keyboard.press("4")
    expect(status_cmd).to_be_hidden(timeout=ACTION_TIMEOUT)

    # Verify issue_key updated to Done on Session B
    expect(row_b).to_have_attribute("aria-description", re.compile(r"\bDone\b"), timeout=ACTION_TIMEOUT)
    _shot(run, page_b, "teammate-my-issues-after-done")
    run.check(True, f"Member B marked {ctx.issue_key} Done from My issues using only the keyboard (Tab -> s -> 4)")

    # Step 3: Assert live update in Session A WITHOUT reload
    t0 = time.monotonic()
    expect(card_a).to_contain_text("Done", timeout=ACTION_TIMEOUT)
    live_ms = int((time.monotonic() - t0) * 1000)
    root_wrapper_after = card_a.locator("xpath=ancestor::*[@data-message-id][1]")
    root_id_after = root_wrapper_after.get_attribute("data-message-id")
    msg_count_after = page_a.get_by_role("log").get_by_role("article").count()
    _shot(run, page_a, "channel-card-done-live-no-reload")

    run.check(
        root_id_after == root_id_before,
        f"channel card kept the same root message id ({root_id_before} == {root_id_after}) and updated live in {live_ms} ms",
    )
    run.check(
        msg_count_after == msg_count_before,
        f"channel message count did not change on completion ({msg_count_before} -> {msg_count_after})",
    )

    # Assert Done survives refresh in BOTH sessions
    _visit(page_a)
    card_a_reloaded = page_a.get_by_role("group", name=f"Issue {ctx.issue_key}: {ctx.source_text}")
    expect(card_a_reloaded).to_be_visible(timeout=NAV_TIMEOUT)
    expect(card_a_reloaded).to_contain_text("Done", timeout=ACTION_TIMEOUT)
    root_id_reloaded = card_a_reloaded.locator("xpath=ancestor::*[@data-message-id][1]").get_attribute(
        "data-message-id"
    )
    msg_count_reloaded = page_a.get_by_role("log").get_by_role("article").count()
    run.check(
        root_id_reloaded == root_id_before and msg_count_reloaded == msg_count_before,
        f"Done survives reload in Session A with same root id ({root_id_reloaded}) and count ({msg_count_reloaded})",
    )
    _shot(run, page_a, "session-a-done-after-reload")

    _visit(page_b)
    row_b_reloaded = page_b.get_by_role("button", name=f"Open {ctx.issue_key} {ctx.source_text}")
    expect(row_b_reloaded).to_be_visible(timeout=NAV_TIMEOUT)
    expect(row_b_reloaded).to_have_attribute("aria-description", re.compile(r"\bDone\b"), timeout=ACTION_TIMEOUT)
    _shot(run, page_b, "session-b-done-after-reload")
    run.check(True, "Done survives reload in Session B on /issues My issues")


def _smoke_board_and_filters(ctx: M5Context):
    """Part 2a-2b: Assignment Activity, board pointer drag, and List/Board filters."""
    run, page_a, page_b = ctx.run, ctx.page_a, ctx.page_b

    # 2a. Assignment Activity (Member B checks /activity)
    _visit(page_b, f"{APP}/activity")
    activity_item = page_b.get_by_text(
        re.compile(rf"assigned.*{re.escape(ctx.issue_key)}", re.I)
    ).first
    expect(activity_item).to_be_visible(timeout=ACTION_TIMEOUT)
    _shot(run, page_b, "smoke-activity-assignment")
    run.check(True, f"assignment notification for {ctx.issue_key} appears in Member B's Activity feed")

    # 2b. Board pointer drag to a DIFFERENT column + List and Board filters
    page_a.get_by_role("tab", name="Issues").click()
    expect(page_a.get_by_role("button", name="New issue").first).to_be_visible(timeout=ACTION_TIMEOUT)
    page_a.get_by_role("button", name="New issue").first.click()
    dlg2 = page_a.get_by_role("dialog", name="New issue")
    expect(dlg2).to_be_visible(timeout=ACTION_TIMEOUT)
    drag_title = f"Board drag smoke {ctx.ts}"
    dlg2.get_by_role("textbox", name="Title").fill(drag_title)
    # Set Priority = High so we can test Priority filter too
    dlg2.get_by_role("combobox", name="Priority").click()
    page_a.get_by_role("option", name="High").click()
    dlg2.get_by_role("button", name="Create issue").click()
    expect(dlg2).to_be_hidden(timeout=ACTION_TIMEOUT)
    # Close auto-opened detail panel
    close_detail = page_a.get_by_role("button", name="Close issue")
    expect(close_detail).to_be_visible(timeout=ACTION_TIMEOUT)
    close_detail.click()

    drag_key = f"{ctx.work_prefix}-2"
    # List filter check BEFORE board switch
    expect(page_a.locator(f'[data-issue-key="{ctx.issue_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(page_a.locator(f'[data-issue-key="{drag_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)
    page_a.get_by_role("button", name="Filter").click()
    page_a.get_by_role("menuitem", name="Status").hover()
    page_a.get_by_role("menuitemradio", name="Done").click()
    _close_filter_menu(page_a)
    expect(page_a.locator(f'[data-issue-key="{ctx.issue_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(page_a.locator(f'[data-issue-key="{drag_key}"]')).to_be_hidden(timeout=ACTION_TIMEOUT)
    _shot(run, page_a, "smoke-list-filter-done")
    run.check(True, f"list filter (Status: Done) keeps {ctx.issue_key} visible and hides {drag_key}")
    page_a.get_by_role("button", name="Clear filters").click()
    expect(page_a.locator(f'[data-issue-key="{drag_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)

    # Switch to Board view and pointer-drag drag_key from TODO to IN_PROGRESS
    page_a.get_by_role("button", name="Board", exact=True).click()
    col_src = page_a.locator('[data-issue-column="TODO"]')
    col_in_progress = page_a.locator('[data-issue-column="IN_PROGRESS"]')
    expect(col_src).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(col_in_progress).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(col_src.locator(f'[data-issue-key="{drag_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(col_in_progress.locator(f'[data-issue-key="{drag_key}"]')).to_have_count(0)
    _shot(run, page_a, "smoke-board-before-drag")

    src_box = col_src.locator(f'[data-issue-key="{drag_key}"]').bounding_box()
    dst_box = col_in_progress.bounding_box()
    run.check(src_box is not None and dst_box is not None, "measured board card and target column bounding boxes")
    page_a.mouse.move(src_box["x"] + src_box["width"] / 2, src_box["y"] + src_box["height"] / 2)
    page_a.mouse.down()
    page_a.mouse.move(dst_box["x"] + dst_box["width"] / 2, dst_box["y"] + 80, steps=12)
    page_a.mouse.up()

    expect(col_in_progress.locator(f'[data-issue-key="{drag_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(col_src.locator(f'[data-issue-key="{drag_key}"]')).to_have_count(0)
    _shot(run, page_a, "smoke-board-after-drag")
    _visit(page_a)
    expect(page_a.locator('[data-issue-column="IN_PROGRESS"]').locator(f'[data-issue-key="{drag_key}"]')).to_be_visible(
        timeout=NAV_TIMEOUT
    )
    run.check(True, f"board pointer drag moved {drag_key} from Todo to In progress and persisted across reload")

    # Board filter check (Priority: High keeps drag_key and hides issue_key)
    page_a.get_by_role("button", name="Filter").click()
    page_a.get_by_role("menuitem", name="Priority").hover()
    page_a.get_by_role("menuitemradio", name="High").click()
    _close_filter_menu(page_a)
    expect(page_a.locator(f'[data-issue-key="{drag_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(page_a.locator(f'[data-issue-key="{ctx.issue_key}"]')).to_be_hidden(timeout=ACTION_TIMEOUT)
    _shot(run, page_a, "smoke-board-filter-priority")
    run.check(True, f"board filter (Priority: High) keeps {drag_key} visible and hides {ctx.issue_key}")
    page_a.get_by_role("button", name="Clear filters").click()


def _smoke_filing(ctx: M5Context):
    """Part 2c-2d: Filing from a thread reply and from a DM with privacy preview."""
    run, page_a = ctx.run, ctx.page_a

    # 2c. Reply filing (Create issue from a thread reply)
    page_a.get_by_role("tab", name="Messages").click()
    src_msg = page_a.locator(f'[data-message-id="{ctx.source_msg_id}"]').get_by_role("article")
    src_msg.hover()
    reply_btn = src_msg.get_by_role("button", name="Reply in thread")
    expect(reply_btn).to_be_visible(timeout=ACTION_TIMEOUT)
    reply_btn.click()
    thread_region = page_a.get_by_role("region", name="Thread")
    expect(thread_region).to_be_visible(timeout=ACTION_TIMEOUT)
    thread_box = thread_region.get_by_role("textbox").first
    expect(thread_box).to_be_visible(timeout=ACTION_TIMEOUT)
    reply_text = f"Thread reply issue {ctx.ts}"
    thread_box.click()
    thread_box.type(reply_text)
    page_a.keyboard.press("Enter")
    reply_article = thread_region.get_by_role("article").filter(has_text=reply_text)
    expect(reply_article).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(reply_article).not_to_have_accessible_name(re.compile("sending"), timeout=ACTION_TIMEOUT)
    _open_message_more_menu(reply_article)
    page_a.get_by_role("menuitem", name="Create issue").click()
    reply_dlg = page_a.get_by_role("dialog", name="New issue")
    expect(reply_dlg).to_be_visible(timeout=ACTION_TIMEOUT)
    reply_dlg.get_by_role("button", name="Create issue").click()
    expect(reply_dlg).to_be_hidden(timeout=ACTION_TIMEOUT)
    reply_key = f"{ctx.work_prefix}-3"
    expect(page_a.get_by_role("group", name=f"Issue {reply_key}: {reply_text}")).to_be_visible(timeout=ACTION_TIMEOUT)
    run.check(True, f"created issue {reply_key} from a thread reply")

    # 2d. DM filing with preview
    nav_a = page_a.get_by_role("navigation", name="Channels and direct messages")
    nav_a.get_by_role("button", name="New message").click(timeout=ACTION_TIMEOUT)
    to_option = page_a.get_by_role("option", name=re.compile(re.escape(ctx.name_b)))
    expect(to_option).to_be_visible(timeout=ACTION_TIMEOUT)
    to_option.click()
    dm_box = page_a.get_by_role("textbox", name=re.compile(r"^(Message |Start a new message|Write a message)", re.I)).last
    expect(dm_box).to_be_visible(timeout=ACTION_TIMEOUT)
    dm_text = f"Private DM follow-up {ctx.ts}"
    dm_box.click()
    dm_box.type(dm_text)
    page_a.keyboard.press("Enter")
    page_a.wait_for_url("**/dms/**", timeout=NAV_TIMEOUT)
    dm_article = page_a.get_by_role("log").get_by_role("article").filter(has_text=dm_text)
    expect(dm_article).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(dm_article).not_to_have_accessible_name(re.compile("sending"), timeout=ACTION_TIMEOUT)

    _open_message_more_menu(dm_article)
    page_a.get_by_role("menuitem", name="Create issue").click()
    dm_issue_dlg = page_a.get_by_role("dialog", name="New issue")
    expect(dm_issue_dlg).to_be_visible(timeout=ACTION_TIMEOUT)
    ch_combo = dm_issue_dlg.get_by_role("combobox", name="Channel")
    expect(ch_combo).to_be_visible(timeout=ACTION_TIMEOUT)
    ch_combo.click()
    page_a.get_by_role("option", name=re.compile(re.escape(ctx.work_channel))).click()
    preview_btn = dm_issue_dlg.get_by_role("button", name=f"Preview in #{ctx.work_channel}")
    expect(preview_btn).to_be_visible(timeout=ACTION_TIMEOUT)
    preview_btn.click()
    preview_card = dm_issue_dlg.get_by_role("group", name="Channel preview")
    expect(preview_card).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(dm_issue_dlg).to_contain_text("The original DM stays private.")
    _shot(run, page_a, "smoke-dm-filing-preview")
    dm_issue_dlg.get_by_role("button", name=f"Create in #{ctx.work_channel}").click()
    expect(dm_issue_dlg).to_be_hidden(timeout=ACTION_TIMEOUT)

    dm_key = f"{ctx.work_prefix}-4"
    _visit(page_a, ctx.work_url)
    expect(page_a.get_by_role("group", name=f"Issue {dm_key}: {dm_text}")).to_be_visible(timeout=ACTION_TIMEOUT)
    run.check(True, f"filed DM message into #{ctx.work_channel} ({dm_key}) with mandatory privacy preview")


def _smoke_search(ctx: M5Context):
    """Part 2e: Private channel issue and search by ID/word without private leaks."""
    run, page_a, page_b = ctx.run, ctx.page_a, ctx.page_b

    page_a.get_by_role("link", name="Home").click()
    page_a.wait_for_url("**/channels/**", timeout=NAV_TIMEOUT)
    ctx.secret_channel = f"m5-sec-{ctx.ts % 10000}"
    sec_prefix = f"S{ctx.ts % 1000}"
    ctx.sec_key = f"{sec_prefix}-1"
    ctx.secret_url = _create_channel(page_a, ctx.secret_channel, private=True)
    _enable_issues(page_a, ctx.secret_channel, sec_prefix)
    page_a.get_by_role("tab", name="Issues").click()
    page_a.get_by_role("button", name="New issue").first.click()
    sec_dlg = page_a.get_by_role("dialog", name="New issue")
    secret_word = f"zephyrsec{ctx.ts}"
    ctx.sec_title = f"Secret audit {secret_word}"
    sec_dlg.get_by_role("textbox", name="Title").fill(ctx.sec_title)
    sec_dlg.get_by_role("button", name="Create issue").click()
    expect(sec_dlg).to_be_hidden(timeout=ACTION_TIMEOUT)
    expect(page_a.locator(f'[data-issue-key="{ctx.sec_key}"]')).to_be_visible(timeout=ACTION_TIMEOUT)

    # Member A searches by ID (issue_key) and by word (secret_word) on the Issues tab
    _visit(page_a, f"{APP}/search?q={ctx.issue_key}")
    page_a.get_by_role("tab", name=re.compile(r"^Issues")).click()
    expect(page_a.get_by_text(ctx.source_text).first).to_be_visible(timeout=ACTION_TIMEOUT)
    _visit(page_a, f"{APP}/search?q={secret_word}")
    page_a.get_by_role("tab", name=re.compile(r"^Issues")).click()
    expect(page_a.get_by_text(ctx.sec_title).first).to_be_visible(timeout=ACTION_TIMEOUT)
    _shot(run, page_a, "smoke-search-member-a-sees-sec-1")
    run.check(True, f"Member A finds {ctx.issue_key} by ID and {ctx.sec_key} by word in search")

    # Member B searches for issue_key (allowed) and sec_key / secret_word (private -> MUST NOT LEAK)
    _visit(page_b, f"{APP}/search?q={ctx.issue_key}")
    page_b.get_by_role("tab", name=re.compile(r"^Issues")).click()
    expect(page_b.get_by_text(ctx.source_text).first).to_be_visible(timeout=ACTION_TIMEOUT)
    _visit(page_b, f"{APP}/search?q={secret_word}")
    page_b.get_by_role("tab", name=re.compile(r"^Issues")).click()
    expect(page_b.get_by_role("tab", name=re.compile(r"^Issues\s*0$"))).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(page_b.get_by_text(ctx.sec_title)).to_have_count(0)
    _visit(page_b, f"{APP}/search?q={ctx.sec_key}")
    page_b.get_by_role("tab", name=re.compile(r"^Issues")).click()
    expect(page_b.get_by_role("tab", name=re.compile(r"^Issues\s*0$"))).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(page_b.get_by_text(ctx.sec_title)).to_have_count(0)
    _shot(run, page_b, "smoke-search-member-b-no-private-leak")
    run.check(
        True,
        f"Member B finds {ctx.issue_key} in search and sees zero results for private {ctx.sec_key} by ID or word",
    )


def _smoke_canvas_embed(ctx: M5Context):
    """Part 2f: Live canvas embed including access removal."""
    run, page_a, page_b = ctx.run, ctx.page_a, ctx.page_b

    # Add Member B to secret_channel so Member B can initially see sec_key
    _visit(page_a, ctx.secret_url)
    page_a.get_by_role("button", name=re.compile(r"members|channel details", re.I)).first.click()
    details_dlg = page_a.get_by_role("dialog").last
    expect(details_dlg).to_be_visible(timeout=ACTION_TIMEOUT)
    add_people = details_dlg.get_by_role("button", name=re.compile(r"Add people|Add member", re.I))
    expect(add_people).to_be_visible(timeout=ACTION_TIMEOUT)
    add_people.click()
    add_dlg = page_a.get_by_role("dialog").last
    expect(add_dlg).to_be_visible(timeout=ACTION_TIMEOUT)
    add_dlg.get_by_placeholder("Search people").fill(ctx.name_b)
    add_opt = page_a.get_by_role("option", name=re.compile(re.escape(ctx.name_b))).first
    expect(add_opt).to_be_visible(timeout=ACTION_TIMEOUT)
    add_opt.click()
    page_a.keyboard.press("Escape")
    add_dlg.get_by_role("button", name="Add", exact=True).click()
    expect(add_dlg).to_be_hidden(timeout=ACTION_TIMEOUT)

    # Create standalone canvas, share with Member B, embed sec_key
    _visit(page_a, f"{APP}/canvases")
    page_a.get_by_role("button", name="New canvas").click()
    page_a.wait_for_url("**/canvases/**", timeout=NAV_TIMEOUT)
    canvas_url = page_a.url.split("?")[0]

    # Share with Member B
    canvas_actions = page_a.get_by_role("button", name=re.compile(r"^Canvas actions"))
    expect(canvas_actions).to_be_visible(timeout=ACTION_TIMEOUT)
    canvas_actions.click()
    page_a.get_by_role("menuitem", name="Share").click()
    share_dlg = page_a.get_by_role("dialog").last
    expect(share_dlg).to_be_visible(timeout=ACTION_TIMEOUT)
    share_input = share_dlg.get_by_role("combobox", name="Add people")
    share_input.click()
    share_input.fill(ctx.name_b)
    share_opt = page_a.get_by_role("option", name=re.compile(re.escape(ctx.name_b))).first
    expect(share_opt).to_be_visible(timeout=ACTION_TIMEOUT)
    share_opt.click()
    page_a.keyboard.press("Escape")
    share_btn = share_dlg.get_by_role("button", name=re.compile(r"^(Share|Add)$", re.I)).last
    expect(share_btn).to_be_enabled(timeout=ACTION_TIMEOUT)
    share_btn.click()
    expect(share_dlg.locator('[data-slot="combobox-chip"]')).to_have_count(0, timeout=ACTION_TIMEOUT)
    expect(share_dlg.get_by_text(ctx.name_b).first).to_be_visible(timeout=ACTION_TIMEOUT)
    page_a.keyboard.press("Escape")

    # Embed sec_key via /issue slash command -> Embed an issue dialog
    editor = page_a.locator('[contenteditable="true"]').last
    expect(editor).to_be_visible(timeout=ACTION_TIMEOUT)
    editor.click()
    editor.type("/issue")
    issue_slash = page_a.get_by_role("option", name=re.compile(r"Issue", re.I)).first
    expect(issue_slash).to_be_visible(timeout=ACTION_TIMEOUT)
    issue_slash.click()
    picker_dlg = page_a.get_by_role("dialog", name="Embed an issue")
    expect(picker_dlg).to_be_visible(timeout=ACTION_TIMEOUT)
    picker_dlg.get_by_role("textbox", name="Issue ID").fill(ctx.sec_key)
    embed_btn = picker_dlg.get_by_role("button", name=f"Embed {ctx.sec_key}")
    expect(embed_btn).to_be_visible(timeout=ACTION_TIMEOUT)
    embed_btn.click()
    expect(picker_dlg).to_be_hidden(timeout=ACTION_TIMEOUT)
    embed_a = page_a.get_by_role("group", name=f"Issue {ctx.sec_key}: {ctx.sec_title}")
    expect(embed_a).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(embed_a).to_contain_text("Todo")
    _shot(run, page_a, "smoke-canvas-embed-created")

    # Member B opens shared canvas and sees sec_key (Todo)
    _visit(page_b, canvas_url)
    embed_b = page_b.get_by_role("group", name=f"Issue {ctx.sec_key}: {ctx.sec_title}")
    expect(embed_b).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(embed_b).to_contain_text("Todo")
    _shot(run, page_b, "smoke-canvas-embed-member-b-visible")

    # Remove Member B from secret_channel and verify embed becomes Issue unavailable
    _visit(page_a, ctx.secret_url)
    page_a.get_by_role("button", name=re.compile(r"members|channel details", re.I)).first.click()
    rm_dlg = page_a.get_by_role("dialog").last
    expect(rm_dlg).to_be_visible(timeout=ACTION_TIMEOUT)
    member_actions = rm_dlg.get_by_role(
        "button", name=re.compile(rf"Actions.*{re.escape(ctx.name_b)}|{re.escape(ctx.name_b)}", re.I)
    ).last
    expect(member_actions).to_be_visible(timeout=ACTION_TIMEOUT)
    member_actions.click()
    rm_item = page_a.get_by_role("menuitem", name=re.compile(r"Remove", re.I)).first
    expect(rm_item).to_be_visible(timeout=ACTION_TIMEOUT)
    rm_item.click()
    expect(rm_dlg.get_by_text(ctx.name_b)).to_have_count(0, timeout=ACTION_TIMEOUT)

    _visit(page_b, canvas_url)
    expect(page_b.get_by_text("Issue unavailable")).to_be_visible(timeout=ACTION_TIMEOUT)
    expect(page_b.get_by_role("group", name=f"Issue {ctx.sec_key}: {ctx.sec_title}")).to_have_count(0)
    _shot(run, page_b, "smoke-canvas-embed-access-removed")
    run.check(True, f"canvas embed shows 'Issue unavailable' after Member B loses access to #{ctx.secret_channel}")


def journey(run):
    page_a = run.page
    head_sha = _git_head()
    account_path = ROOT / ".verify" / "account.json"
    account_a = json.loads(account_path.read_text(encoding="utf-8"))
    run.check(bool(head_sha), f"M5 exit check running against commit {head_sha}")
    run.check(
        bool(account_a.get("email")),
        f"Member A account: {account_a['email']} in workspace '{account_a['workspace']}'",
    )

    _visit(page_a, f"{APP}/settings/access")
    join_input = page_a.get_by_role("textbox", name="Join link")
    expect(join_input).to_be_visible(timeout=NAV_TIMEOUT)
    join_url = join_input.input_value()
    run.check("/join/" in join_url, f"copied workspace join link: {join_url}")

    ctx_b, page_b, email_b, name_b = _sign_up_teammate_and_join(
        run,
        page_a.context.browser,
        join_url,
        account_a["workspace"],
        account_a["channel"],
    )

    ts = int(time.time())
    ctx = M5Context(
        run=run,
        page_a=page_a,
        page_b=page_b,
        email_b=email_b,
        name_b=name_b,
        ts=ts,
        work_channel=f"m5-work-{ts % 10000}",
        work_prefix=f"W{ts % 1000}",
    )

    try:
        _exit_check(ctx)
        _smoke_board_and_filters(ctx)
        _smoke_filing(ctx)
        _smoke_search(ctx)
        _smoke_canvas_embed(ctx)
    finally:
        ctx_b.close()
