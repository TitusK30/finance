// Swipe left on a row to reveal Delete. The Delete button presses the row's own remove control,
// so every existing "are you sure" check still applies.

const DELETE_CONTROLS = "[data-remove-theme], [data-remove-todo], [data-remove-goal], [data-remove-entry], [data-remove-expected], [data-remove-benefit], [data-remove-overtime], [data-whatif-remove], [data-setup-remove-card], [data-setup-remove-bill], [data-setup-remove-subscription], [data-setup-remove-override], [data-setup-remove-otherpay], [data-setup-remove-othercard], [data-setup-remove-benefit], [data-setup-remove-rule], [data-remove-typed-pay], [data-remove-hsa-item], [data-remove-budget], [data-remove-pto], [data-remove-bill-item], [data-remove-points], [data-remove-other-points], [data-remove-other-card], [data-hide-review], [data-hide-tab], [data-dismiss-alert], [data-remove-wish], [data-remove-login], [data-remove-asset], [data-setup-remove-loan], [data-hide-start-here]";
const SWIPE_REVEAL_PIXELS = 90;
const SWIPE_TO_OPEN_PIXELS = 50;
let swipeRow = null;
let swipeFrom = null;
let swipeDistance = 0;
let swipeIsHorizontal = false;

// The biggest block around the touch that holds exactly one remove control (so a whole task, not a whole list).
function rowToSwipe(target) {
  let found = null;
  for (let element = target.closest(".charge-row, .tile, .tile-row, .menu-swipe, .swipe-item"); element; element = element.parentElement) {
    if (element.querySelectorAll(DELETE_CONTROLS).length > 1 || element.matches(".no-swipe-parent")) break; // a tile marked no-swipe-parent is never swiped as a whole
    if (element.querySelectorAll(DELETE_CONTROLS).length === 1 && element.matches(".charge-row, .tile, .tile-row, .menu-swipe, .swipe-item")) found = element;
  }
  return found;
}

function closeSwipedRows(exceptRow) {
  for (const row of document.querySelectorAll(".swiped")) {
    if (row === exceptRow) continue;
    row.classList.remove("swiped");
    row.style.transform = "";
  }
}

document.addEventListener("touchstart", (event) => {
  const touch = event.touches[0];
  const row = rowToSwipe(event.target);
  closeSwipedRows(row);
  swipeRow = row;
  swipeFrom = { x: touch.clientX, y: touch.clientY };
  swipeDistance = 0;
  swipeIsHorizontal = false;
  if (row && !row.querySelector(".swipe-delete")) {
    row.classList.add("swipe-row");
    const deleteButton = document.createElement("button");
    deleteButton.className = "swipe-delete";
    const control = row.querySelector(DELETE_CONTROLS);
    deleteButton.textContent = (control && control.dataset.swipeLabel) || "Delete"; // a row can name its own action (Month in review says Hide)
    row.appendChild(deleteButton);
  }
}, { passive: true });

document.addEventListener("touchmove", (event) => {
  if (!swipeRow) return;
  const sideways = event.touches[0].clientX - swipeFrom.x;
  const upDown = event.touches[0].clientY - swipeFrom.y;
  if (!swipeIsHorizontal && Math.abs(sideways) > 10 && Math.abs(sideways) > Math.abs(upDown) * 1.5) swipeIsHorizontal = true;
  if (!swipeIsHorizontal) return;
  const alreadyOpen = swipeRow.classList.contains("swiped") ? -SWIPE_REVEAL_PIXELS : 0;
  swipeDistance = Math.max(-SWIPE_REVEAL_PIXELS, Math.min(0, alreadyOpen + sideways));
  swipeRow.style.transition = "none";
  swipeRow.style.transform = `translateX(${swipeDistance}px)`;
  event.preventDefault(); // a sideways swipe on a row moves only the row, never the page
}, { passive: false });

function finishSwipe() {
  if (!swipeRow || !swipeIsHorizontal) { swipeRow = null; return; }
  swipeRow.style.transition = "";
  const open = swipeDistance <= -SWIPE_TO_OPEN_PIXELS;
  swipeRow.classList.toggle("swiped", open);
  swipeRow.style.transform = open ? `translateX(-${SWIPE_REVEAL_PIXELS}px)` : "";
  if (open && navigator.vibrate) navigator.vibrate(8);
  swipeRow = null;
}
document.addEventListener("touchend", finishSwipe, { passive: true });
document.addEventListener("touchcancel", finishSwipe, { passive: true }); // iOS can cancel a touch mid-swipe; snap open or shut instead of sticking halfway

document.addEventListener("click", (event) => {
  if (!event.target.classList.contains("swipe-delete")) return;
  event.stopPropagation();
  const row = event.target.closest(".swipe-row");
  const control = row.querySelector(DELETE_CONTROLS);
  row.classList.remove("swiped");
  row.style.transform = "";
  control.click();
}, true);

// Long-press a charge on the Spending page to move it to another category, a Bills item or a Set up row to edit it (no animation: the list simply opens).
const LONG_PRESS_MS = 550;
let longPressTimer = null;
let longPressStart = null;
let longPressFired = false;

document.addEventListener("touchstart", (event) => {
  const row = event.target.closest("#page-spending .charge-row[data-charge-id], #page-bills .bill-tile[data-bill-source], #page-setup [data-setup-hold], #page-car [data-setup-hold], #page-rewards [data-setup-hold], #page-credit [data-setup-hold], #page-spending [data-budget-hold], #page-goals [data-item-hold], #page-hsa [data-item-hold], #page-pto [data-item-hold], #page-rewards [data-item-hold], #credit-score-tile [data-item-hold], #transfer-advice [data-item-hold], #page-budget [data-item-hold], #page-earnings [data-item-hold]");
  longPressFired = false;
  clearTimeout(longPressTimer);
  if (!row) return;
  longPressStart = { x: event.touches[0].clientX, y: event.touches[0].clientY };
  longPressTimer = setTimeout(() => {
    longPressFired = true;
    if (row.dataset.itemHold) editTrackedItem(row.dataset.itemHold);
    else if (row.dataset.budgetHold) openBudgetSheet(row.dataset.budgetHold);
    else if (row.dataset.setupHold) editSetupItem(row.dataset.setupHold);
    else if (row.dataset.billSource) editBillItem(row.dataset.billSource, Number(row.dataset.billIndex));
    else chooseCategoryForCharge(row.dataset.chargeId);
  }, LONG_PRESS_MS);
}, { passive: true });

document.addEventListener("touchmove", (event) => {
  if (!longPressTimer) return;
  const moved = Math.abs(event.touches[0].clientX - longPressStart.x) + Math.abs(event.touches[0].clientY - longPressStart.y);
  if (moved > 10) { clearTimeout(longPressTimer); longPressTimer = null; }
}, { passive: true });

document.addEventListener("touchend", () => { clearTimeout(longPressTimer); longPressTimer = null; }, { passive: true });
document.addEventListener("touchcancel", () => { clearTimeout(longPressTimer); longPressTimer = null; }, { passive: true });
document.addEventListener("contextmenu", (event) => { if (event.target.closest("#page-spending .charge-row, #page-bills .bill-tile, #page-setup [data-setup-hold], #page-car [data-setup-hold], #page-rewards [data-setup-hold], #page-credit [data-setup-hold], #page-credit .credit-tile, #page-credit .other-card-row, #page-rewards .rewards-tile, #page-spending .budget-card, [data-item-hold]")) event.preventDefault(); });
// The tap that ends a long-press must not also open or toggle anything.
document.addEventListener("click", (event) => { if (longPressFired) { longPressFired = false; event.preventDefault(); event.stopPropagation(); } }, true);

// ---- Pop-up motion, the same for every one in the app: a bottom sheet rises (a small centered question grows) when it is added to the page and sinks when it is
// removed. A sheet that draws itself again stays put. With "reduce motion" on, it only fades.
const SHEET_EASING = "cubic-bezier(0.32, 0.72, 0, 1)"; // fast start, long soft landing, like iPhone sheets
const reducedMotionSetting = window.matchMedia("(prefers-reduced-motion: reduce)");
const motionIsReduced = () => reducedMotionSetting.matches;
const isSheet = (element) => element.nodeType === Node.ELEMENT_NODE && element.matches(".date-cover");

const hiddenSheetTransform = (cover) => (cover.matches(".category-picker") ? "translateY(100%)" : "scale(0.92)");

function raiseSheet(cover) {
  if (motionIsReduced()) { cover.animate({ opacity: [0, 1] }, 120); return; }
  cover.animate({ opacity: [0, 1] }, { duration: 280, easing: "ease-out", pseudoElement: "::before" }); // the dimmed page; the sheet stays solid
  const box = cover.querySelector(".date-box");
  if (box) box.animate({ transform: [hiddenSheetTransform(cover), "none"] }, { duration: 440, easing: SHEET_EASING });
}

// The sheet itself is already gone (its work is done), so a copy without ids sinks out of view. It takes no taps.
const sheetScrollTops = new WeakMap();
document.addEventListener("scroll", (event) => {
  if (event.target.nodeType === Node.ELEMENT_NODE && event.target.closest(".date-cover")) sheetScrollTops.set(event.target, event.target.scrollTop);
}, { capture: true, passive: true });
function lowerSheet(cover) {
  const box = cover.querySelector(".date-box");
  if (!box || motionIsReduced() || cover.style.getPropertyValue("--dim-left") === "0") return; // already pulled down by a finger
  const copy = cover.cloneNode(true);
  for (const element of copy.querySelectorAll("[id]")) element.removeAttribute("id");
  const holder = document.createElement("div");
  holder.className = "leaving-sheet";
  holder.inert = true;
  holder.setAttribute("aria-hidden", "true");
  holder.appendChild(copy);
  document.body.appendChild(holder);
  const parts = cover.querySelectorAll("*"), copiedParts = copy.querySelectorAll("*");
  parts.forEach((part, position) => {
    if (part.matches("input:not([type='file']), select, textarea")) copiedParts[position].value = part.value;
    if (sheetScrollTops.has(part)) copiedParts[position].scrollTop = sheetScrollTops.get(part);
  });
  copy.animate({ opacity: [1, 0] }, { duration: 240, easing: "ease-in", fill: "forwards", pseudoElement: "::before" });
  const sinking = copy.querySelector(".date-box").animate({ transform: ["none", hiddenSheetTransform(cover)], ...(cover.matches(".category-picker") ? {} : { opacity: [1, 0] }) }, { duration: 240, easing: "cubic-bezier(0.4, 0, 0.9, 0.6)", fill: "forwards" });
  sinking.onfinish = () => holder.remove();
}

// The on-screen keyboard covers the bottom of the screen: lift the open sheet above it, so its buttons stay in reach.
if (window.visualViewport) {
  const liftSheets = () => {
    const { height, offsetTop, scale } = window.visualViewport;
    const covered = window.innerHeight - height - offsetTop;
    const isKeyboard = covered > 80 && scale < 1.05; // small differences are browser bars; a zoomed page is not a keyboard
    document.documentElement.style.setProperty("--keyboard-height", isKeyboard ? `${Math.round(covered)}px` : "0px");
  };
  window.visualViewport.addEventListener("resize", liftSheets);
  window.visualViewport.addEventListener("scroll", liftSheets);
}

// While any pop-up (a .date-cover) is open, the page behind it is frozen in place: it cannot scroll or bounce, so every
// touch goes to the pop-up. The page is pinned with position: fixed and put back at the same spot when the pop-up closes.
(() => {
  let frozenScrollY = null;
  const freezePage = () => {
    if (frozenScrollY !== null) return;
    frozenScrollY = window.scrollY;
    document.documentElement.classList.add("sheet-open");
    Object.assign(document.body.style, { position: "fixed", top: `-${frozenScrollY}px`, left: "0", right: "0" });
  };
  const unfreezePage = () => {
    if (frozenScrollY === null) return;
    document.documentElement.classList.remove("sheet-open");
    Object.assign(document.body.style, { position: "", top: "", left: "", right: "" });
    window.scrollTo(0, frozenScrollY);
    frozenScrollY = null;
  };
  new MutationObserver((changes) => {
    for (const change of changes) {
      for (const added of change.addedNodes) if (added.isConnected && isSheet(added)) raiseSheet(added);
      for (const removed of change.removedNodes) if (!removed.isConnected && isSheet(removed)) lowerSheet(removed);
    }
    if (document.querySelector("body > .date-cover")) freezePage(); else unfreezePage();
  }).observe(document.body, { childList: true });
  // A drag on the dimmed background never scrolls anything.
  document.addEventListener("touchmove", (event) => {
    if (event.target.classList && event.target.classList.contains("date-cover")) event.preventDefault();
  }, { passive: false });
})();

// Pull a bottom sheet down to close it: from its grab bar, from the dimmed area above it, or from anywhere in it when its
// list is already scrolled to the top (like iPhone sheets). Pushing up still scrolls the list. Tapping outside still works.
// Closing is done by clicking the dimmed background, so each sheet's own "cancel" code runs.
(() => {
  let drag = null; // { box, startY, ... , active }
  const scrollerFor = (target, box) => target.closest(".tool-scroll") || box;
  document.addEventListener("touchstart", (event) => {
    if (event.touches.length !== 1) return;
    const cover = event.target.closest(".category-picker");
    if (!cover) return;
    const box = cover.querySelector(".date-box");
    if (!box) return;
    const touch = event.touches[0];
    const onBackground = event.target === cover;
    const onGrabArea = !onBackground && touch.clientY - box.getBoundingClientRect().top <= 56;
    const scroller = onBackground ? null : scrollerFor(event.target, box);
    if (!onBackground && !onGrabArea && scroller.scrollTop > 0) return; // mid-list: the list scrolls as usual
    if (event.target.closest("input, textarea, select, .customize-handle")) return; // typing, sliders and drag handles keep their own moves
    drag = { box, startX: touch.clientX, startY: touch.clientY, lastY: touch.clientY, lastTime: Date.now(), speed: 0, offset: 0, active: onBackground || onGrabArea };
    for (const move of box.getAnimations()) move.finish(); // still rising: the finger takes over
    if (drag.active) box.style.transition = "none";
  }, { passive: true });
  document.addEventListener("touchmove", (event) => {
    if (!drag) return;
    const y = event.touches[0].clientY;
    if (!drag.active) {
      // Not started from the top: it becomes a close-drag only if the first move is downward.
      // Decided on the very first move (iPhone only lets the first move be stopped): down = close-drag, up = scroll.
      const x = event.touches[0].clientX;
      if (y < drag.startY || Math.abs(x - drag.startX) > Math.abs(y - drag.startY)) { drag = null; return; } // up or sideways (a swipe on a row)
      if (y === drag.startY) return;
      drag.active = true;
      drag.box.style.transition = "none";
    }
    const now = Date.now();
    drag.speed = (y - drag.lastY) / Math.max(1, now - drag.lastTime);
    drag.lastY = y;
    drag.lastTime = now;
    drag.offset = Math.max(0, y - drag.startY);
    drag.box.style.transform = `translateY(${drag.offset}px)`;
    drag.box.parentElement.style.setProperty("--dim-left", String(1 - 0.7 * Math.min(1, drag.offset / drag.box.offsetHeight))); // the page behind comes back as the sheet goes down
    event.preventDefault();
  }, { passive: false });
  const letGo = () => {
    if (!drag) return;
    const { box, offset, speed, active } = drag;
    drag = null;
    if (!active) return;
    const cover = box.parentElement;
    box.style.transition = "transform 0.2s ease-out";
    if (offset > 100 || (offset > 30 && speed > 0.5)) {
      box.style.transform = "translateY(100%)";
      cover.style.setProperty("--dim-left", "0");
      setTimeout(() => cover.click(), 190);
    } else {
      box.style.transform = "";
      cover.style.removeProperty("--dim-left");
    }
  };
  document.addEventListener("touchend", letGo);
  document.addEventListener("touchcancel", letGo);
})();
