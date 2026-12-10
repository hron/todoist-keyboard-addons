import { test, expect } from "@playwright/test";
import { installGmMock, USERSCRIPT_PATH } from "./gm-mock.js";

test("modal navigation keys move focus between subtasks", async ({ page }) => {
  await installGmMock(page);

  await page.setContent(`
    <div data-testid="task-details-modal">
      <div data-testid="task-main-content-container" style="height: 80px; overflow: auto">
        <ul class="items" style="margin: 0; padding: 0">
          ${Array.from(
            { length: 5 },
            (_, idx) => `
              <li class="task_list_item" style="display: block; height: 40px">
                <div class="task_list_item__body" tabindex="0">Subtask ${idx + 1}</div>
              </li>
            `,
          ).join("")}
        </ul>
      </div>
    </div>
  `);

  await page.addScriptTag({ path: USERSCRIPT_PATH });

  const focusedSubtask = () =>
    page.locator(".task_list_item__body:focus").textContent();

  await page.keyboard.press("ArrowDown");
  await expect.poll(focusedSubtask).toBe("Subtask 1");

  await page.keyboard.press("PageDown");
  await expect.poll(focusedSubtask).toBe("Subtask 3");

  await page.keyboard.press("End");
  await expect.poll(focusedSubtask).toBe("Subtask 5");

  await page.keyboard.press("PageUp");
  await expect.poll(focusedSubtask).toBe("Subtask 3");

  await page.keyboard.press("Home");
  await expect.poll(focusedSubtask).toBe("Subtask 1");
});

test("Escape returns focus from a subtask to the parent task without closing the modal", async ({
  page,
}) => {
  await installGmMock(page);

  await page.setContent(`
    <div data-testid="task-details-modal" role="dialog" tabindex="-1">
      <div data-testid="task-main-content-container" style="height: 200px; overflow: auto">
        <div class="task-overview">
          <div class="task-overview-content">Parent task</div>
        </div>
        <ul class="items" style="margin: 0; padding: 0">
          ${Array.from(
            { length: 5 },
            (_, idx) => `
              <li class="task_list_item" data-supports-active-task="true" style="display: block; height: 40px">
                <div class="task_list_item__body" tabindex="0">Subtask ${idx + 1}</div>
              </li>
            `,
          ).join("")}
        </ul>
      </div>
    </div>
  `);

  // Mirror Todoist's real modal active-task tracking, `e` completion shortcut,
  // `j`/`k` task-focus navigation, and Reactist Modal Escape dismissal.
  await page.evaluate(() => {
    const modal = document.querySelector('[data-testid="task-details-modal"]');
    window.__completed = [];
    window.__modalCloses = 0;
    window.__activeSubtask = null;

    const setActiveSubtask = (li) => {
      if (window.__activeSubtask) {
        window.__activeSubtask.classList.remove(
          "task_list_item--keyboard_shortcuts_active",
        );
      }
      window.__activeSubtask = li;
      if (li) {
        li.classList.add("task_list_item--keyboard_shortcuts_active");
      }
    };

    modal.addEventListener("focusin", (e) => {
      const li = e.target.closest?.("li.task_list_item");
      if (li) setActiveSubtask(li);
    });

    // Mirror Todoist's active-task onBlur (z.d$): clears active subtask when focus
    // leaves the subtask to any element outside [data-supports-active-task].
    modal.addEventListener("focusout", (e) => {
      const li = e.target.closest?.("li.task_list_item");
      if (!li) return;
      const next = e.relatedTarget;
      if (!next || !next.closest?.("[data-supports-active-task]")) {
        setActiveSubtask(null);
      }
    });

    // Mirror Todoist's bubble-phase Escape dismissal on the modal dialog
    modal.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        window.__modalCloses++;
      }
    });

    // Mirror Todoist's capture-phase BODY Escape dismissal (eR in TaskDetail)
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape" && e.target?.tagName === "BODY") {
          window.__modalCloses++;
        }
      },
      true,
    );

    // Mirror Todoist's `e` (complete active subtask or parent task) and `j`/`k`
    document.addEventListener("keydown", (e) => {
      if (e.defaultPrevented) return;
      const t = e.target;
      if (
        t?.tagName === "INPUT" ||
        t?.tagName === "TEXTAREA" ||
        t?.isContentEditable
      ) {
        return;
      }
      if (e.key === "e") {
        if (window.__activeSubtask) {
          window.__completed.push(
            window.__activeSubtask
              .querySelector(".task_list_item__body")
              .textContent.trim(),
          );
        } else {
          window.__completed.push("Parent task");
        }
      } else if (e.key === "j" || e.key === "k") {
        const items = Array.from(modal.querySelectorAll("li.task_list_item"));
        const idx = window.__activeSubtask
          ? items.indexOf(window.__activeSubtask)
          : -1;
        const nextIdx =
          e.key === "j"
            ? idx === -1
              ? 0
              : Math.min(items.length - 1, idx + 1)
            : idx === -1
              ? items.length - 1
              : Math.max(0, idx - 1);
        items[nextIdx]?.querySelector(".task_list_item__body")?.focus();
      }
    });
  });

  await page.addScriptTag({ path: USERSCRIPT_PATH });

  const focusedSubtask = () =>
    page.evaluate(
      () =>
        document.activeElement?.closest?.(".task_list_item__body")
          ?.textContent ?? null,
    );

  // Move keyboard focus into subtasks
  await page.keyboard.press("ArrowDown");
  await expect.poll(focusedSubtask).toBe("Subtask 1");
  await page.keyboard.press("ArrowDown");
  await expect.poll(focusedSubtask).toBe("Subtask 2");

  // While on a subtask, `e` acts on the subtask
  await page.keyboard.press("e");
  expect(await page.evaluate(() => window.__completed)).toEqual(["Subtask 2"]);

  // Press Escape -> returns focus to parent task without closing the modal
  await page.keyboard.press("Escape");
  await expect.poll(focusedSubtask).toBeNull();
  expect(await page.evaluate(() => window.__modalCloses)).toBe(0);
  expect(
    await page.evaluate(() => ({
      activeSubtask: window.__activeSubtask,
      inModal: document
        .querySelector('[data-testid="task-details-modal"]')
        .contains(document.activeElement),
    })),
  ).toEqual({ activeSubtask: null, inModal: true });

  // Now `e` acts on the parent task
  await page.keyboard.press("e");
  expect(await page.evaluate(() => window.__completed)).toEqual([
    "Subtask 2",
    "Parent task",
  ]);

  // ArrowDown moves focus back into subtasks as usual (first subtask)
  await page.keyboard.press("ArrowDown");
  await expect.poll(focusedSubtask).toBe("Subtask 1");

  // Escape again, then ArrowUp moves focus back into subtasks (last subtask)
  await page.keyboard.press("Escape");
  await expect.poll(focusedSubtask).toBeNull();
  await page.keyboard.press("ArrowUp");
  await expect.poll(focusedSubtask).toBe("Subtask 5");

  // Escape again, then j/k moves focus back into subtasks as usual
  await page.keyboard.press("Escape");
  await expect.poll(focusedSubtask).toBeNull();
  await page.keyboard.press("j");
  await expect.poll(focusedSubtask).toBe("Subtask 1");

  await page.keyboard.press("Escape");
  await expect.poll(focusedSubtask).toBeNull();
  await page.keyboard.press("k");
  await expect.poll(focusedSubtask).toBe("Subtask 5");

  // Pressing Escape when already on the parent task closes the modal normally
  await page.keyboard.press("Escape");
  await expect.poll(focusedSubtask).toBeNull();
  expect(await page.evaluate(() => window.__modalCloses)).toBe(0);

  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__modalCloses)).toBe(1);
});

test("Escape does not intercept inline editing or open menus in the task modal", async ({
  page,
}) => {
  await installGmMock(page);

  await page.setContent(`
    <div data-testid="task-details-modal" role="dialog" tabindex="-1">
      <div data-testid="task-main-content-container">
        <ul class="items">
          <li class="task_list_item">
            <div class="task_list_item__body" tabindex="0">
              Subtask 1
              <input id="subtask-editor" type="text" value="Editing" />
            </div>
          </li>
        </ul>
      </div>
    </div>
    <div id="popup-menu" role="menu" style="display: none">Menu</div>
  `);

  await page.evaluate(() => {
    window.__propagatedEscapes = 0;
    document
      .querySelector('[data-testid="task-details-modal"]')
      .addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          window.__propagatedEscapes++;
        }
      });
  });

  await page.addScriptTag({ path: USERSCRIPT_PATH });

  // 1. Editing an input inside a subtask -> Escape propagates to cancel editing
  await page.locator("#subtask-editor").focus();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__propagatedEscapes)).toBe(1);
  expect(
    await page.evaluate(() => document.activeElement?.id),
  ).toBe("subtask-editor");

  // 2. Open menu while subtask has focus -> Escape propagates to close menu
  await page.locator(".task_list_item__body").focus();
  await page.evaluate(() => {
    document.getElementById("popup-menu").style.display = "block";
  });
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__propagatedEscapes)).toBe(2);
  expect(
    await page.evaluate(() =>
      document.activeElement?.classList.contains("task_list_item__body"),
    ),
  ).toBe(true);

  // 3. Once menu is hidden, Escape returns focus to the parent task
  await page.evaluate(() => {
    document.getElementById("popup-menu").style.display = "none";
  });
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__propagatedEscapes)).toBe(2);
  expect(
    await page.evaluate(
      () =>
        document.activeElement ===
        document.querySelector('[data-testid="task-details-modal"]'),
    ),
  ).toBe(true);

  // 4. Subsequent Escape when focus is already on the parent task propagates to close the modal
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => window.__propagatedEscapes)).toBe(3);
});
