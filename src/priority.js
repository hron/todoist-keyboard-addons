// ---------------------------------------------------------------------------
// Parent task priority selection (1-4 keys) in the task detail modal
// ---------------------------------------------------------------------------

let pendingPriority = null;

function clearPendingPriority() {
  if (!pendingPriority) return;
  pendingPriority.observer?.disconnect();
  if (pendingPriority.timer) clearTimeout(pendingPriority.timer);
  pendingPriority = null;
}

export function findParentPriorityButton(modal) {
  if (!modal) return null;
  const groupBtn = modal.querySelector(
    '[role="group"][aria-label="Priority"] button',
  );
  if (groupBtn) return groupBtn;

  // Fallback for narrow/responsive modal layouts and non-English locales.
  for (const icon of modal.querySelectorAll(
    '[data-icon-name="priority-icon"]',
  )) {
    if (icon.closest("li.task_list_item")) continue;
    const btn = icon.closest("button");
    if (btn && modal.contains(btn)) return btn;
  }
  return null;
}

function findPriorityPopup(btn) {
  const popupId =
    btn.getAttribute("aria-controls") || btn.getAttribute("aria-owns");
  if (popupId) {
    const byId = document.getElementById(popupId);
    if (byId) return byId;
  }
  return document.querySelector(".priority_picker") || null;
}

function findPriorityOption(popup, priority) {
  // Todoist's internal priority values are inverted relative to UI labels:
  // UI P1 -> API 4, UI P2 -> API 3, UI P3 -> API 2, UI P4 -> API 1.
  const apiPriority = 5 - priority;
  return (
    popup.querySelector(
      `[role="option"][data-action-hint="task-actions-priority-${apiPriority}"]`,
    ) ||
    popup.querySelector(`[role="option"][data-value="${apiPriority}"]`) ||
    popup
      .querySelector(
        `[data-icon-name="priority-icon"][data-priority="${priority}"]`,
      )
      ?.closest('[role="option"]') ||
    null
  );
}

function hasBlockingOverlay(btn) {
  if (document.querySelector('[data-kbd-settings-modal="1"]')) return true;
  const priorityPopup = findPriorityPopup(btn);
  const overlays = document.querySelectorAll(
    '[role="menu"], [role="listbox"], [data-popover-popup]',
  );
  for (const el of overlays) {
    if (priorityPopup && (el === priorityPopup || priorityPopup.contains(el))) {
      continue;
    }
    return true;
  }
  return false;
}

/**
 * Sets the priority (1 = P1 highest .. 4 = P4 lowest) of the parent task in an
 * open task detail modal by driving Todoist's Priority dropdown control.
 *
 * Returns `true` if the action was handled (or is already satisfied), `false`
 * if the control is unavailable/disabled or another overlay is blocking input.
 */
export function setParentTaskPriority(modal, priority) {
  if (priority < 1 || priority > 4) return false;

  const btn = findParentPriorityButton(modal);
  if (!btn) return false;
  if (btn.disabled || btn.getAttribute("aria-disabled") === "true") {
    return false;
  }
  if (hasBlockingOverlay(btn)) return false;

  // If a prior keypress already clicked the Priority button and is waiting for
  // the popup to mount, just update its target priority instead of toggling
  // the button a second time.
  if (pendingPriority && pendingPriority.btn === btn && btn.isConnected) {
    pendingPriority.target = priority;
    return true;
  }
  clearPendingPriority();

  const existingPopup = findPriorityPopup(btn);
  if (existingPopup) {
    const opt = findPriorityOption(existingPopup, priority);
    if (opt) {
      opt.click();
      return true;
    }
  }

  const isExpanded = btn.getAttribute("aria-expanded") === "true";
  const currentPriority = btn
    .querySelector('[data-icon-name="priority-icon"]')
    ?.getAttribute("data-priority");
  if (!isExpanded && currentPriority === String(priority)) {
    return true;
  }

  const state = { btn, target: priority, observer: null, timer: null };
  pendingPriority = state;

  const trySelect = () => {
    if (pendingPriority !== state) return true;
    if (!btn.isConnected) {
      clearPendingPriority();
      return true;
    }
    const popup = findPriorityPopup(btn);
    if (!popup) return false;
    const opt = findPriorityOption(popup, state.target);
    if (!opt) return false;
    clearPendingPriority();
    opt.click();
    return true;
  };

  if (!isExpanded) {
    btn.click();
  }
  if (trySelect()) return true;

  state.observer = new MutationObserver(() => {
    trySelect();
  });
  state.observer.observe(document.body, { childList: true, subtree: true });
  state.timer = setTimeout(() => {
    if (pendingPriority === state) {
      clearPendingPriority();
    }
  }, 500);

  return true;
}
