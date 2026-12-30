(() => {
  "use strict";

  const STORAGE_KEY = "checklist.tasks.v1";
  const PREFS_KEY = "checklist.prefs.v1";
  const COMPLETE_DELAY_MS = 320;
  const UNCOMPLETE_DELAY_MS = 200;
  const DELETE_DELAY_MS = 180;
  const TOAST_DURATION_MS = 4500;

  const prefersReducedMotion = () =>
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // DOM references
  const currentDateEl = document.getElementById("current-date");
  const progressBadgeEl = document.getElementById("progress-badge");
  const progressCountEl = document.getElementById("progress-count");
  const progressFillEl = document.getElementById("progress-fill");

  const activeSectionEl = document.getElementById("active-section");
  const activeListEl = document.getElementById("active-list");

  const emptyStateEl = document.getElementById("empty-state");
  const emptyTitleEl = document.getElementById("empty-title");
  const emptySubtitleEl = document.getElementById("empty-subtitle");

  const completedSectionEl = document.getElementById("completed-section");
  const completedToggleEl = document.getElementById("completed-toggle");
  const completedCountEl = document.getElementById("completed-count");
  const completedPanelEl = document.getElementById("completed-panel");
  const completedListEl = document.getElementById("completed-list");
  const clearCompletedBtn = document.getElementById("clear-completed-btn");

  const addFormEl = document.getElementById("add-form");
  const taskInputEl = document.getElementById("task-input");
  const addBtnEl = document.getElementById("add-btn");

  const undoToastEl = document.getElementById("undo-toast");
  const toastMessageEl = document.getElementById("toast-message");
  const toastUndoBtn = document.getElementById("toast-undo-btn");

  // App state
  let tasks = loadTasks();
  let prefs = loadPrefs();
  let pendingToggles = new Map(); // id -> { timerId, nextCompleted }
  let undoState = null; // { type: 'delete' | 'clear', items: Array<{ task, index }> }
  let toastTimer = null;
  let enteringIds = new Set();

  // Storage helpers
  function loadTasks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((item) => item && typeof item.id === "string" && typeof item.text === "string")
        .map((item) => ({
          id: item.id,
          text: item.text,
          completed: Boolean(item.completed),
          createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
          completedAt: typeof item.completedAt === "number" ? item.completedAt : null,
        }));
    } catch {
      return [];
    }
  }

  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch {
      // Silently ignore quota or privacy-mode storage errors
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return { completedExpanded: true };
      const parsed = JSON.parse(raw);
      return {
        completedExpanded:
          typeof parsed.completedExpanded === "boolean"
            ? parsed.completedExpanded
            : true,
      };
    } catch {
      return { completedExpanded: true };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Silently ignore storage errors
    }
  }

  // Generate unique task ID
  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return `t-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }

  // Flush any in-flight toggle animations before the page hides/unloads
  function flushPendingToggles() {
    if (pendingToggles.size === 0) return;
    for (const [id, entry] of pendingToggles.entries()) {
      clearTimeout(entry.timerId);
      const task = tasks.find((t) => t.id === id);
      if (task) {
        task.completed = entry.nextCompleted;
        task.completedAt = entry.nextCompleted ? Date.now() : null;
      }
    }
    pendingToggles.clear();
    saveTasks();
  }

  // Format today's date in header
  function renderDate() {
    const now = new Date();
    const formatted = now.toLocaleDateString(undefined, {
      weekday: "long",
      month: "short",
      day: "numeric",
    });
    currentDateEl.textContent = formatted;
  }

  // Sync Add button visual state with input value
  function updateAddButtonState() {
    const isEmpty = taskInputEl.value.trim().length === 0;
    addBtnEl.classList.toggle("is-empty", isEmpty);
  }

  // Show undo toast notification
  function showToast(message, undoPayload) {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    undoState = undoPayload;
    toastMessageEl.textContent = message;
    undoToastEl.hidden = false;

    // Restart subtle entrance animation
    undoToastEl.style.animation = "none";
    void undoToastEl.offsetWidth;
    undoToastEl.style.animation = "";

    toastTimer = setTimeout(() => {
      hideToast();
    }, TOAST_DURATION_MS);
  }

  function hideToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    undoToastEl.hidden = true;
    undoState = null;
  }

  // Create SVG icons cleanly without innerHTML injection
  function createSvg(viewBox, paths, className) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    if (className) svg.classList.add(className);

    for (const def of paths) {
      const path = document.createElementNS(ns, def.tag || "path");
      for (const [attr, value] of Object.entries(def)) {
        if (attr !== "tag") path.setAttribute(attr, value);
      }
      svg.appendChild(path);
    }
    return svg;
  }

  // Build a single task list item element
  function buildTaskElement(task) {
    const li = document.createElement("li");
    li.className = "task-item";
    li.dataset.id = task.id;
    if (task.completed) li.classList.add("is-completed");
    if (enteringIds.has(task.id)) li.classList.add("is-entering");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "task-toggle";
    toggleBtn.setAttribute("role", "checkbox");
    toggleBtn.setAttribute("aria-checked", String(task.completed));
    toggleBtn.setAttribute(
      "aria-label",
      task.completed ? `Mark "${task.text}" as incomplete` : `Mark "${task.text}" as complete`
    );

    const checkboxZone = document.createElement("span");
    checkboxZone.className = "checkbox-zone";

    const circle = document.createElement("span");
    circle.className = "checkbox-circle";

    const checkSvg = createSvg(
      "0 0 16 16",
      [{ d: "M3.2 8.4l3 3.1 6.6-6.9", "stroke-width": "2.4" }],
      "checkmark"
    );

    circle.appendChild(checkSvg);
    checkboxZone.appendChild(circle);

    const textWrap = document.createElement("span");
    textWrap.className = "task-text-wrap";

    const textEl = document.createElement("span");
    textEl.className = "task-text";
    textEl.textContent = task.text;

    textWrap.appendChild(textEl);
    toggleBtn.appendChild(checkboxZone);
    toggleBtn.appendChild(textWrap);

    toggleBtn.addEventListener("click", () => handleToggleTask(task.id, li, toggleBtn));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "delete-btn";
    deleteBtn.setAttribute("aria-label", `Delete "${task.text}"`);
    deleteBtn.appendChild(
      createSvg(
        "0 0 24 24",
        [
          { d: "M4 7h16", "stroke-width": "1.8" },
          { d: "M10 11v6", "stroke-width": "1.8" },
          { d: "M14 11v6", "stroke-width": "1.8" },
          { d: "M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12", "stroke-width": "1.8" },
          { d: "M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7", "stroke-width": "1.8" },
        ]
      )
    );
    deleteBtn.addEventListener("click", () => handleDeleteTask(task.id, li));

    li.appendChild(toggleBtn);
    li.appendChild(deleteBtn);
    return li;
  }

  // Render entire list, header progress, empty states, and Completed panel
  function render() {
    const activeTasks = tasks.filter((t) => !t.completed);
    const completedTasks = tasks
      .filter((t) => t.completed)
      .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));

    const totalCount = tasks.length;
    const completedCount = completedTasks.length;

    // Progress header & bar
    if (totalCount === 0) {
      progressBadgeEl.hidden = true;
      progressFillEl.style.width = "0%";
      progressBadgeEl.classList.remove("is-all-done");
    } else {
      progressBadgeEl.hidden = false;
      progressCountEl.textContent = `${completedCount} / ${totalCount}`;
      const percent = Math.round((completedCount / totalCount) * 100);
      progressFillEl.style.width = `${percent}%`;
      progressBadgeEl.classList.toggle("is-all-done", completedCount === totalCount);
    }

    // Active list
    activeListEl.textContent = "";
    for (const task of activeTasks) {
      activeListEl.appendChild(buildTaskElement(task));
    }
    activeSectionEl.hidden = activeTasks.length === 0;

    // Completed list & collapsible header
    completedListEl.textContent = "";
    for (const task of completedTasks) {
      completedListEl.appendChild(buildTaskElement(task));
    }
    completedSectionEl.hidden = completedCount === 0;
    completedCountEl.textContent = String(completedCount);
    completedToggleEl.setAttribute("aria-expanded", String(prefs.completedExpanded));
    completedPanelEl.classList.toggle("is-collapsed", !prefs.completedExpanded);

    // Empty / All-done states
    if (totalCount === 0) {
      emptyStateEl.hidden = false;
      emptyStateEl.classList.remove("is-all-done", "is-compact");
      emptyTitleEl.textContent = "Nothing on your list yet";
      emptySubtitleEl.textContent = "Add a task below to get started.";
    } else if (activeTasks.length === 0) {
      emptyStateEl.hidden = false;
      emptyStateEl.classList.add("is-all-done", "is-compact");
      emptyTitleEl.textContent = "All done for now";
      emptySubtitleEl.textContent = "Everything on your list is checked off.";
    } else {
      emptyStateEl.hidden = true;
    }

    // Clear one-shot entering flags after rendering
    enteringIds.clear();
  }

  // Actions
  function handleAddTask(event) {
    event.preventDefault();
    const text = taskInputEl.value.trim();
    if (!text) return;

    const newTask = {
      id: createId(),
      text,
      completed: false,
      createdAt: Date.now(),
      completedAt: null,
    };

    tasks.push(newTask);
    enteringIds.add(newTask.id);
    saveTasks();

    taskInputEl.value = "";
    updateAddButtonState();
    render();

    // Smoothly keep newly added item visible above the bottom input dock
    const newEl = activeListEl.querySelector(`[data-id="${CSS.escape(newTask.id)}"]`);
    if (newEl) {
      newEl.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "nearest",
      });
    }

    // Keep focus for rapid consecutive entry
    taskInputEl.focus({ preventScroll: true });
  }

  function handleToggleTask(id, rowEl, toggleBtn) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;

    // Allow canceling an in-flight toggle immediately if tapped again
    if (pendingToggles.has(id)) {
      const existing = pendingToggles.get(id);
      clearTimeout(existing.timerId);
      pendingToggles.delete(id);
      rowEl.classList.remove("is-completing", "is-uncompleting");
      toggleBtn.setAttribute("aria-checked", String(task.completed));
      return;
    }

    const nextCompleted = !task.completed;
    const delay = prefersReducedMotion()
      ? 0
      : nextCompleted
        ? COMPLETE_DELAY_MS
        : UNCOMPLETE_DELAY_MS;

    toggleBtn.setAttribute("aria-checked", String(nextCompleted));
    rowEl.classList.add(nextCompleted ? "is-completing" : "is-uncompleting");

    const commit = () => {
      pendingToggles.delete(id);
      const current = tasks.find((t) => t.id === id);
      if (!current) return;
      current.completed = nextCompleted;
      current.completedAt = nextCompleted ? Date.now() : null;
      enteringIds.add(id);
      saveTasks();
      render();
    };

    if (delay === 0) {
      commit();
    } else {
      const timerId = setTimeout(commit, delay);
      pendingToggles.set(id, { timerId, nextCompleted });
    }
  }

  function handleDeleteTask(id, rowEl) {
    // Cancel any pending toggle animation for this item
    if (pendingToggles.has(id)) {
      clearTimeout(pendingToggles.get(id).timerId);
      pendingToggles.delete(id);
    }

    const index = tasks.findIndex((t) => t.id === id);
    if (index === -1) return;

    const finalizeDelete = () => {
      const currentIndex = tasks.findIndex((t) => t.id === id);
      if (currentIndex === -1) return;
      const [removed] = tasks.splice(currentIndex, 1);
      saveTasks();
      render();
      showToast("Task deleted", {
        type: "delete",
        items: [{ task: removed, index: currentIndex }],
      });
    };

    if (prefersReducedMotion()) {
      finalizeDelete();
    } else {
      rowEl.classList.add("is-deleting");
      setTimeout(finalizeDelete, DELETE_DELAY_MS);
    }
  }

  function handleToggleCompletedSection() {
    prefs.completedExpanded = !prefs.completedExpanded;
    savePrefs();
    completedToggleEl.setAttribute("aria-expanded", String(prefs.completedExpanded));
    completedPanelEl.classList.toggle("is-collapsed", !prefs.completedExpanded);
  }

  function handleClearCompleted() {
    flushPendingToggles();
    const cleared = [];
    tasks.forEach((task, index) => {
      if (task.completed) {
        cleared.push({ task, index });
      }
    });
    if (cleared.length === 0) return;

    tasks = tasks.filter((t) => !t.completed);
    saveTasks();
    render();

    const label =
      cleared.length === 1
        ? "Cleared 1 completed task"
        : `Cleared ${cleared.length} completed tasks`;
    showToast(label, { type: "clear", items: cleared });
  }

  function handleUndo() {
    if (!undoState) return;
    const itemsToRestore = [...undoState.items].sort((a, b) => a.index - b.index);
    for (const { task, index } of itemsToRestore) {
      if (!tasks.some((t) => t.id === task.id)) {
        const targetIndex = Math.min(Math.max(0, index), tasks.length);
        tasks.splice(targetIndex, 0, task);
        enteringIds.add(task.id);
      }
    }
    saveTasks();
    hideToast();
    render();
  }

  // Event listeners
  addFormEl.addEventListener("submit", handleAddTask);
  taskInputEl.addEventListener("input", updateAddButtonState);
  completedToggleEl.addEventListener("click", handleToggleCompletedSection);
  clearCompletedBtn.addEventListener("click", handleClearCompleted);
  toastUndoBtn.addEventListener("click", handleUndo);

  window.addEventListener("beforeunload", flushPendingToggles);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPendingToggles();
  });

  // Register lightweight service worker over HTTP/HTTPS for offline PWA support
  if (
    "serviceWorker" in navigator &&
    (location.protocol === "https:" ||
      location.hostname === "localhost" ||
      location.hostname === "127.0.0.1")
  ) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // Ignore SW registration failures in restricted environments
      });
    });
  }

  // Initial render
  renderDate();
  updateAddButtonState();
  render();
})();
