import { test, expect } from "@playwright/test";
import { installGmMock, USERSCRIPT_PATH } from "./gm-mock.js";

test("adds spacing between parent task label and project icon in filter view", async ({
  page,
}) => {
  await page.route("https://app.todoist.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `
        <!doctype html>
        <html>
          <body style="margin: 0; font: 12px/1.4 sans-serif">
            <ul class="items" style="margin: 0; padding: 0; list-style: none; width: 600px">
              <li class="task_list_item" data-item-id="sub-1" style="display: flex; justify-content: flex-end; width: 600px">
                <a href="/app/project/proj-1" style="display: inline-flex; align-items: center; text-decoration: none">
                  <span>Life</span>
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                    <rect width="16" height="16" fill="green"></rect>
                  </svg>
                </a>
              </li>
              <li class="task_list_item" data-item-id="sub-2" style="display: flex; justify-content: flex-end; width: 600px">
                <a href="/app/project/proj-1" style="display: inline-flex; align-items: center; text-decoration: none">
                  <span>Life</span>
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                    <rect width="16" height="16" fill="green"></rect>
                  </svg>
                </a>
              </li>
              <li class="task_list_item" data-item-id="sub-no-icon" style="display: flex; justify-content: flex-end; width: 600px">
                <a href="/app/project/proj-1" style="display: inline-flex; align-items: center; text-decoration: none">
                  <span>Life</span>
                </a>
              </li>
            </ul>
          </body>
        </html>
      `,
    }),
  );

  await page.goto("https://app.todoist.com/app/filter/next");
  await installGmMock(page);

  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("todoist.sync", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore("tasks", { keyPath: "id" });
        db.createObjectStore("projects", { keyPath: "id" });
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(["tasks", "projects"], "readwrite");
        const tasks = tx.objectStore("tasks");
        tasks.put({
          id: "parent-1",
          content: "Implement smooth scrolling in `gpui`",
          parent_id: null,
          project_id: "proj-1",
        });
        tasks.put({
          id: "sub-1",
          content: "Review changes",
          parent_id: "parent-1",
          project_id: "proj-1",
        });
        tasks.put({
          id: "parent-2",
          content:
            "A very long parent task title that definitely exceeds fifty percent of the task row width",
          parent_id: null,
          project_id: "proj-1",
        });
        tasks.put({
          id: "sub-2",
          content: "Check truncation",
          parent_id: "parent-2",
          project_id: "proj-1",
        });
        tasks.put({
          id: "sub-no-icon",
          content: "Check no icon",
          parent_id: "parent-1",
          project_id: "proj-1",
        });
        tx.objectStore("projects").put({ id: "proj-1", name: "Life" });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
    });
  });

  await page.addScriptTag({ path: USERSCRIPT_PATH });

  const shortItem = page.locator('li[data-item-id="sub-1"]');
  const longItem = page.locator('li[data-item-id="sub-2"]');
  const noIconItem = page.locator('li[data-item-id="sub-no-icon"]');

  await expect(shortItem.locator(".kbd-parent-label")).toBeVisible();
  await expect(longItem.locator(".kbd-parent-label")).toBeVisible();
  await expect(noIconItem.locator(".kbd-parent-label")).toBeVisible();

  const shortGap = await shortItem.evaluate((li) => {
    const label = li.querySelector(".kbd-parent-label").getBoundingClientRect();
    const icon = li.querySelector("svg").getBoundingClientRect();
    return icon.left - label.right;
  });

  const longGap = await longItem.evaluate((li) => {
    const label = li.querySelector(".kbd-parent-label").getBoundingClientRect();
    const icon = li.querySelector("svg").getBoundingClientRect();
    return icon.left - label.right;
  });

  const noIconMarginRight = await noIconItem.evaluate((li) =>
    getComputedStyle(li.querySelector(".kbd-parent-label")).marginRight,
  );

  expect(shortGap).toBeGreaterThanOrEqual(4);
  expect(longGap).toBeGreaterThanOrEqual(4);
  expect(noIconMarginRight).toBe("0px");
});
