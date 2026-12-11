import { test, expect } from "@playwright/test";
import { installGmMock, USERSCRIPT_PATH } from "./gm-mock.js";

function buildModalHtml({
  initialPriority = 4,
  narrowLayout = false,
  disabled = false,
  subtasks = 2,
} = {}) {
  const priorityControl = narrowLayout
    ? `
      <button
        id="parent-priority-btn"
        aria-controls="dropdown-select-1-popup"
        aria-expanded="false"
        aria-haspopup="dialog"
        type="button"
        aria-disabled="${disabled ? "true" : "false"}"
      >
        <svg data-icon-name="priority-icon" data-priority="${initialPriority}"></svg>
        <span class="priority-label">P${initialPriority}</span>
      </button>
    `
    : `
      <div role="group" aria-label="Priority">
        <div>Priority</div>
        <button
          id="parent-priority-btn"
          aria-controls="dropdown-select-1-popup"
          aria-expanded="false"
          aria-haspopup="dialog"
          type="button"
          aria-disabled="${disabled ? "true" : "false"}"
        >
          <svg data-icon-name="priority-icon" data-priority="${initialPriority}"></svg>
          <span class="priority-label">P${initialPriority}</span>
        </button>
      </div>
    `;

  const subtaskItems = Array.from(
    { length: subtasks },
    (_, idx) => `
      <li class="task_list_item" data-item-id="sub-${idx + 1}" aria-selected="false">
        <div class="task_list_item__body" tabindex="0">Subtask ${idx + 1}</div>
      </li>
    `,
  ).join("");

  return `
    <div data-testid="task-details-modal">
      <div data-testid="task-main-content-container">
        <div class="task-overview">
          <button
            class="task_checkbox priority_${5 - initialPriority}"
            type="button"
            role="checkbox"
            aria-checked="false"
            data-action-hint="task-detail-view-complete"
          ></button>
          <div class="task_content">Parent Task</div>
        </div>
        <div id="title-editor" contenteditable="true" role="textbox"></div>
        <input id="quick-input" type="text" />
        <ul class="items">${subtaskItems}</ul>
      </div>
      <div class="sidebar">
        ${priorityControl}
      </div>
    </div>
  `;
}

async function mountPriorityPopupMock(page, { delayMs = 15 } = {}) {
  await page.evaluate((delay) => {
    window.__priorityBtnClicks = 0;
    window.__optionClicks = [];

    const btn = document.getElementById("parent-priority-btn");
    if (!btn) return;

    function closePopup() {
      const existing = document.getElementById("dropdown-select-1-popup");
      if (existing) existing.remove();
      btn.setAttribute("aria-expanded", "false");
    }

    function openPopup() {
      if (document.getElementById("dropdown-select-1-popup")) return;
      const popup = document.createElement("div");
      popup.id = "dropdown-select-1-popup";
      popup.setAttribute("role", "dialog");
      popup.setAttribute("data-popover-popup", "");
      popup.setAttribute("aria-label", "Select a priority");

      const picker = document.createElement("div");
      picker.className = "dropdown_select--popup priority_picker";
      const ul = document.createElement("ul");
      ul.setAttribute("role", "listbox");

      for (const uiPriority of [1, 2, 3, 4]) {
        const apiPriority = 5 - uiPriority;
        const li = document.createElement("li");
        li.className = "priority_picker_item";
        li.setAttribute("role", "option");
        li.setAttribute("data-action-hint", `task-actions-priority-${apiPriority}`);
        li.setAttribute("data-value", String(apiPriority));
        li.setAttribute("aria-label", `Priority ${uiPriority}`);
        li.innerHTML = `<svg data-icon-name="priority-icon" data-priority="${uiPriority}"></svg><span>Priority ${uiPriority}</span>`;
        li.addEventListener("click", () => {
          window.__optionClicks.push(uiPriority);
          const icon = btn.querySelector('[data-icon-name="priority-icon"]');
          if (icon) icon.setAttribute("data-priority", String(uiPriority));
          const label = btn.querySelector(".priority-label");
          if (label) label.textContent = `P${uiPriority}`;
          closePopup();
        });
        ul.appendChild(li);
      }

      picker.appendChild(ul);
      popup.appendChild(picker);
      document.body.appendChild(popup);
      btn.setAttribute("aria-expanded", "true");
    }

    btn.addEventListener("click", () => {
      window.__priorityBtnClicks++;
      if (btn.getAttribute("aria-disabled") === "true" || btn.disabled) return;
      if (btn.getAttribute("aria-expanded") === "true") {
        closePopup();
        return;
      }
      if (delay > 0) {
        setTimeout(openPopup, delay);
      } else {
        openPopup();
      }
    });
  }, delayMs);
}

test("keys 1-4 set parent task priority in modal when no subtask is focused", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(buildModalHtml({ initialPriority: 4 }));
  await mountPriorityPopupMock(page, { delayMs: 15 });
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  const currentPriority = () =>
    page
      .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
      .getAttribute("data-priority");

  await page.keyboard.press("1");
  await expect.poll(currentPriority).toBe("1");

  await page.keyboard.press("2");
  await expect.poll(currentPriority).toBe("2");

  await page.keyboard.press("3");
  await expect.poll(currentPriority).toBe("3");

  await page.keyboard.press("4");
  await expect.poll(currentPriority).toBe("4");

  const clicksBeforeNoop = await page.evaluate(() => window.__priorityBtnClicks);
  await page.keyboard.press("4");
  await page.waitForTimeout(40);
  expect(await page.evaluate(() => window.__priorityBtnClicks)).toBe(
    clicksBeforeNoop,
  );
  await expect(page.locator("#dropdown-select-1-popup")).toHaveCount(0);
});

test("keys 1-4 pass through to Todoist when a subtask is focused or selected", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(buildModalHtml({ initialPriority: 4 }));
  await mountPriorityPopupMock(page, { delayMs: 0 });
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.evaluate(() => {
    window.__subtaskKeys = [];
    document.addEventListener("keydown", (e) => {
      if (["1", "2", "3", "4"].includes(e.key)) {
        window.__subtaskKeys.push({
          key: e.key,
          defaultPrevented: e.defaultPrevented,
        });
      }
    });
  });

  // 1. Subtask has keyboard focus
  await page.locator(".task_list_item__body").first().focus();
  await page.keyboard.press("1");
  await page.keyboard.press("2");

  expect(await page.evaluate(() => window.__priorityBtnClicks)).toBe(0);
  expect(
    await page
      .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
      .getAttribute("data-priority"),
  ).toBe("4");
  expect(await page.evaluate(() => window.__subtaskKeys)).toEqual([
    { key: "1", defaultPrevented: false },
    { key: "2", defaultPrevented: false },
  ]);

  // 2. Subtask is selected (aria-selected="true") even without DOM focus
  await page.evaluate(() => {
    document.activeElement?.blur?.();
    document
      .querySelector('li.task_list_item[data-item-id="sub-2"]')
      .setAttribute("aria-selected", "true");
  });
  await page.keyboard.press("3");
  expect(await page.evaluate(() => window.__priorityBtnClicks)).toBe(0);
  expect(
    await page
      .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
      .getAttribute("data-priority"),
  ).toBe("4");
});

test("works in narrow / localized modal layout without Priority group aria-label", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(
    buildModalHtml({ initialPriority: 4, narrowLayout: true }),
  );
  await mountPriorityPopupMock(page, { delayMs: 10 });
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  await page.keyboard.press("2");
  await expect
    .poll(() =>
      page
        .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
        .getAttribute("data-priority"),
    )
    .toBe("2");
});

test("handles rapid consecutive presses, already-open priority popup, and safety guards", async ({
  page,
}) => {
  await installGmMock(page);
  await page.setContent(buildModalHtml({ initialPriority: 4 }));
  await mountPriorityPopupMock(page, { delayMs: 40 });
  await page.addScriptTag({ path: USERSCRIPT_PATH });

  // Rapid 1 then 3 before popup mounts: only one toggle click, lands on P3
  await page.keyboard.press("1");
  await page.keyboard.press("3");
  await expect
    .poll(() =>
      page
        .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
        .getAttribute("data-priority"),
    )
    .toBe("3");
  expect(await page.evaluate(() => window.__priorityBtnClicks)).toBe(1);

  // If priority popup is already open, pressing 1 selects P1 without toggling it closed
  await page.locator("#parent-priority-btn").click();
  await expect(page.locator("#dropdown-select-1-popup")).toBeVisible();
  const clicksWhileOpen = await page.evaluate(() => window.__priorityBtnClicks);
  await page.keyboard.press("1");
  await expect
    .poll(() =>
      page
        .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
        .getAttribute("data-priority"),
    )
    .toBe("1");
  expect(await page.evaluate(() => window.__priorityBtnClicks)).toBe(
    clicksWhileOpen,
  );

  // Guard: editing input or contenteditable does not trigger priority change
  await page.locator("#quick-input").focus();
  await page.keyboard.press("4");
  await page.locator("#title-editor").focus();
  await page.keyboard.press("4");
  expect(
    await page
      .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
      .getAttribute("data-priority"),
  ).toBe("1");

  // Guard: modifiers do not trigger priority change
  await page.evaluate(() => document.activeElement?.blur?.());
  await page.keyboard.press("Alt+Digit4");
  await page.keyboard.press("Control+Digit4");
  await page.keyboard.press("Shift+Digit4");
  await page.waitForTimeout(60);
  expect(
    await page
      .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
      .getAttribute("data-priority"),
  ).toBe("1");

  // Guard: another menu open blocks priority change
  await page.evaluate(() => {
    const menu = document.createElement("div");
    menu.id = "other-menu";
    menu.setAttribute("role", "menu");
    document.body.appendChild(menu);
  });
  await page.keyboard.press("4");
  await page.waitForTimeout(60);
  expect(
    await page
      .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
      .getAttribute("data-priority"),
  ).toBe("1");
  await page.evaluate(() => document.getElementById("other-menu")?.remove());

  // Guard: disabled button (completed task) does not click
  const clicksBeforeDisabled = await page.evaluate(
    () => window.__priorityBtnClicks,
  );
  await page.evaluate(() => {
    document
      .getElementById("parent-priority-btn")
      .setAttribute("aria-disabled", "true");
  });
  await page.keyboard.press("2");
  await page.waitForTimeout(60);
  expect(await page.evaluate(() => window.__priorityBtnClicks)).toBe(
    clicksBeforeDisabled,
  );

  // Guard: feature flag disabled in storage prevents action
  await page.evaluate(() => {
    document
      .getElementById("parent-priority-btn")
      .setAttribute("aria-disabled", "false");
    const store = window.__gmMock.getStore();
    store.settings = { ...store.settings, parentTaskPriorityKeys: false };
    window.__gmMock.simulateRemoteChange("settings", store.settings);
  });
  await page.keyboard.press("2");
  await page.waitForTimeout(60);
  expect(
    await page
      .locator('#parent-priority-btn [data-icon-name="priority-icon"]')
      .getAttribute("data-priority"),
  ).toBe("1");
});
