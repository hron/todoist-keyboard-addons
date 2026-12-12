import { test, expect } from "@playwright/test";
import path from "path";
import { installGmMock, ROOT, USERSCRIPT_PATH } from "./gm-mock.js";

function buildModalFixture({
  extraHtml = "",
  addButtonLabel = "Add task",
  includeSidebarButton = true,
} = {}) {
  return `
    <div data-testid="app-sidebar-container">
      <nav>
        <button aria-expanded="true" aria-controls="sidebar" aria-label="Open/close sidebar" type="button">Toggle</button>
        ${
          includeSidebarButton
            ? `<button type="button" id="sidebar-add-task"><span>${addButtonLabel}</span></button>`
            : ""
        }
        <button aria-label="Dictate tasks with Ramble" type="button"></button>
        <button aria-label="Search" type="button">Search</button>
      </nav>
    </div>

    <div data-open="true" data-dialog="" role="dialog" tabindex="-1" data-testid="task-details-modal">
      <header data-component="ModalHeader">
        <div data-testid="button-container">
          <button aria-label="More actions" aria-expanded="false" aria-haspopup="menu" type="button">More</button>
          <button aria-label="Close task" type="button" id="close-task-btn">Close</button>
        </div>
      </header>
      <div class="modal-body" tabindex="0">
        <input id="text-input" type="text" />
        <textarea id="text-area"></textarea>
        <select id="select-input"><option>A</option></select>
        <div id="ce-editor" contenteditable="true"><p id="ce-child">Hello</p></div>
        <div id="role-textbox" role="textbox" tabindex="0">Editable</div>
        <div id="role-combobox" role="combobox" tabindex="0">Combo</div>
        <div id="role-searchbox" role="searchbox" tabindex="0">Search</div>
        <button id="subtasks-toggle" aria-expanded="true" type="button">Sub-tasks</button>
      </div>
    </div>

    ${extraHtml}

    <script>
      window.__events = [];
      const addBtn = document.getElementById("sidebar-add-task");
      if (addBtn) {
        addBtn.addEventListener("click", () => {
          window.__events.push("open-quick-add");
        });
      }
      const closeBtn = document.getElementById("close-task-btn");
      if (closeBtn) {
        closeBtn.addEventListener("click", () => {
          window.__events.push("close-modal");
          const modal = document.querySelector('[data-testid="task-details-modal"]');
          if (modal) modal.remove();
        });
      }
    </script>
  `;
}

test("q opens Quick Add on top of the task detail modal without closing it", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(buildModalFixture());
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.locator(".modal-body").focus();
  await page.keyboard.press("KeyQ");

  await expect
    .poll(() => page.evaluate(() => window.__events))
    .toEqual(["open-quick-add"]);
  await expect(page.locator('[data-testid="task-details-modal"]')).toBeVisible();
});

test("q works against the real saved Todoist modal fixture DOM without closing modal", async ({
  page,
}) => {
  await installGmMock(page);
  await page.goto(
    `file://${path.join(ROOT, "tests/fixtures/follow-link-in-modal-sample.html")}`,
  );
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.evaluate(() => {
    window.__events = [];
    const modal = document.querySelector('[data-testid="task-details-modal"]');
    const closeBtn = modal.querySelector('button[aria-label="Close task"]');
    closeBtn.addEventListener("click", () => {
      window.__events.push("close-modal");
    });
    const sidebarButtons = Array.from(
      document.querySelectorAll('[data-testid="app-sidebar-container"] button'),
    );
    const addBtn = sidebarButtons.find((b) => b.textContent.trim() === "Add task");
    addBtn.addEventListener("click", () => {
      window.__events.push("open-quick-add");
    });
  });

  await page.keyboard.press("KeyQ");

  await expect
    .poll(() => page.evaluate(() => window.__events))
    .toEqual(["open-quick-add"]);
  await expect(page.locator('[data-testid="task-details-modal"]')).toBeVisible();
});

test("q finds localized sidebar Add task button when label is not English", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(buildModalFixture({ addButtonLabel: "Добавить задачу" }));
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.keyboard.press("KeyQ");

  await expect
    .poll(() => page.evaluate(() => window.__events))
    .toEqual(["open-quick-add"]);
  await expect(page.locator('[data-testid="task-details-modal"]')).toBeVisible();
});

test("q supports non-Latin layout (й on KeyQ) and ignores modifiers or AZERTY a", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(buildModalFixture());
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  for (const combo of ["Shift+KeyQ", "Control+KeyQ", "Alt+KeyQ", "Meta+KeyQ"]) {
    await page.keyboard.press(combo);
  }

  // AZERTY pressing 'a' produces key='a' with code='KeyQ' — must not trigger
  await page.evaluate(() => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "a",
        code: "KeyQ",
        bubbles: true,
        cancelable: true,
      }),
    );
  });

  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.__events)).toEqual([]);

  // Cyrillic layout pressing 'й' produces key='й' with code='KeyQ' — must trigger
  await page.evaluate(() => {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "й",
        code: "KeyQ",
        bubbles: true,
        cancelable: true,
      }),
    );
  });

  await expect
    .poll(() => page.evaluate(() => window.__events))
    .toEqual(["open-quick-add"]);
});

test("q is ignored when any input, editor, or Shadow DOM input is focused", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(buildModalFixture());
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  const focusableSelectors = [
    "#text-input",
    "#text-area",
    "#select-input",
    "#ce-editor",
    "#role-textbox",
    "#role-combobox",
    "#role-searchbox",
  ];

  for (const sel of focusableSelectors) {
    await page.locator(sel).focus();
    await page.keyboard.press("KeyQ");
  }

  // Focus a descendant inside contenteditable (ProseMirror pattern)
  await page.evaluate(() => {
    const child = document.getElementById("ce-child");
    const range = document.createRange();
    range.selectNodeContents(child);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    document.getElementById("ce-editor").focus();
  });
  await page.keyboard.press("KeyQ");

  // Focus an input inside Shadow DOM
  await page.evaluate(() => {
    const host = document.createElement("div");
    const shadow = host.attachShadow({ mode: "open" });
    const input = document.createElement("input");
    shadow.appendChild(input);
    document.body.appendChild(host);
    input.focus();
  });
  await page.keyboard.press("KeyQ");

  await page.waitForTimeout(60);
  expect(await page.evaluate(() => window.__events)).toEqual([]);
  await expect(page.locator("#text-input")).toHaveValue("q");
  await expect(page.locator("#text-area")).toHaveValue("q");
});

test("q is ignored when a menu, popover, secondary dialog, or settings modal is open", async ({
  page,
}) => {
  const overlayCases = [
    `<div role="menu"><button role="menuitem">Delete</button></div>`,
    `<div role="listbox"><div role="option">Priority 1</div></div>`,
    `<div class="scheduler_popper">Date picker</div>`,
    `<div role="dialog" aria-label="Quick Add">Quick Add</div>`,
    `<div role="alertdialog">Unsaved changes</div>`,
  ];

  for (const overlayHtml of overlayCases) {
    await installGmMock(page);
    await page.setContent(buildModalFixture({ extraHtml: overlayHtml }));
    await page.addScriptTag({ path: USERSCRIPT_PATH });

    await page.keyboard.press("KeyQ");
    await page.waitForTimeout(50);
    expect(await page.evaluate(() => window.__events)).toEqual([]);
  }

  // Expanded popup trigger inside the modal (e.g. More actions button expanded)
  await installGmMock(page);
  await page.setContent(buildModalFixture());
  await page.addScriptTag({ path: USERSCRIPT_PATH });
  await page.evaluate(() => {
    document
      .querySelector('button[aria-label="More actions"]')
      .setAttribute("aria-expanded", "true");
  });
  await page.keyboard.press("KeyQ");
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.__events)).toEqual([]);

  // Standalone Keyboard Add-ons settings modal open over the task modal
  await installGmMock(page);
  await page.setContent(buildModalFixture());
  await page.addScriptTag({ path: USERSCRIPT_PATH });
  await page.evaluate(() => window.__gmMock.triggerMenu("Settings"));
  await expect(page.locator("[data-kbd-settings-modal]")).toBeVisible();
  await page.keyboard.press("KeyQ");
  await page.waitForTimeout(50);
  expect(await page.evaluate(() => window.__events)).toEqual([]);
});

test("q still works when only hidden menus exist in DOM", async ({ page }) => {
  await installGmMock(page);
  await page.setContent(
    buildModalFixture({
      extraHtml: `<div role="menu" hidden>Closed menu</div><div role="dialog" aria-hidden="true">Hidden dialog</div>`,
    }),
  );
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.keyboard.press("KeyQ");

  await expect
    .poll(() => page.evaluate(() => window.__events))
    .toEqual(["open-quick-add"]);
  await expect(page.locator('[data-testid="task-details-modal"]')).toBeVisible();
});

test("q does nothing if sidebar Add task button is absent", async ({ page }) => {
  await installGmMock(page);
  await page.setContent(buildModalFixture({ includeSidebarButton: false }));
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.keyboard.press("KeyQ");
  await page.waitForTimeout(50);

  expect(await page.evaluate(() => window.__events)).toEqual([]);
  await expect(page.locator('[data-testid="task-details-modal"]')).toBeVisible();
});

test("q is untouched when no task detail modal is open", async ({ page }) => {
  await installGmMock(page);
  await page.setContent(`
    <div data-testid="app-sidebar-container">
      <button type="button" id="sidebar-add-task">Add task</button>
    </div>
    <script>
      window.__events = [];
      document.getElementById("sidebar-add-task").addEventListener("click", () => {
        window.__events.push("sidebar-click");
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "q") window.__events.push("keydown-defaultPrevented:" + e.defaultPrevented);
      });
    </script>
  `);
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.keyboard.press("KeyQ");
  await page.waitForTimeout(50);

  expect(await page.evaluate(() => window.__events)).toEqual([
    "keydown-defaultPrevented:false",
  ]);
});
