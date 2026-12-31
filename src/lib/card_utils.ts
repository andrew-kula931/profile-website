export type Suit = "S" | "H" | "D" | "C";

export interface StdCard {
  id: string;
  suit: Suit;
  rank: number; // 1 = Ace .. 13 = King (or 14 = Ace where mapped)
}

export const SUITS: Suit[] = ["S", "H", "D", "C"];

export const SUIT_SYMBOLS: Record<Suit, string> = {
  S: "♠",
  H: "♥",
  D: "♦",
  C: "♣",
};

export const SUIT_NAMES: Record<Suit, string> = {
  S: "Spades",
  H: "Hearts",
  D: "Diamonds",
  C: "Clubs",
};

const RANK_FILE_MAP: Record<number, string> = {
  1: "A",
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

export function rankShort(rank: number): string {
  return RANK_FILE_MAP[rank] ?? String(rank);
}

export function stdCardImage(card: { suit: Suit; rank: number }): string {
  return `${rankShort(card.rank)}${card.suit}.png`;
}

export function stdCardName(card: { suit: Suit; rank: number }): string {
  return `${rankShort(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
}

export function randomInt(max: number): number {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  }
  return Math.floor(Math.random() * max);
}

export function shuffleCards<T>(arr: T[]): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function createStandard52Deck(aceHigh = false): StdCard[] {
  const minR = aceHigh ? 2 : 1;
  const maxR = aceHigh ? 14 : 13;
  const deck: StdCard[] = [];
  for (const suit of SUITS) {
    for (let rank = minR; rank <= maxR; rank++) {
      deck.push({ id: `${rankShort(rank)}${suit}`, suit, rank });
    }
  }
  return shuffleCards(deck);
}

// =====================================================================
// Surgical DOM helpers (zero full-board rebuilds / zero forced reflows)
// =====================================================================

export function setClassFlag(el: Element, cls: string, active: boolean): void {
  if (el.classList.contains(cls) !== active) {
    el.classList.toggle(cls, active);
  }
}

export function setText(el: Element, text: string): void {
  if (el.textContent !== text) {
    el.textContent = text;
  }
}

export function setAttr(el: Element, name: string, value: string | null): void {
  if (value === null) {
    if (el.hasAttribute(name)) el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function animateCardFlip(el: HTMLElement, delayMs = 0): void {
  if (prefersReducedMotion()) return;
  el.animate(
    [
      { transform: "perspective(650px) rotateY(90deg) scale(0.95)", opacity: 0.72 },
      { transform: "perspective(650px) rotateY(0deg) scale(1)", opacity: 1 },
    ],
    {
      duration: 230,
      delay: delayMs,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      fill: "backwards",
    },
  );
}

export function animateCardPop(el: HTMLElement): void {
  if (prefersReducedMotion()) return;
  el.animate(
    [{ transform: "scale(1.1)" }, { transform: "scale(1)" }],
    { duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
  );
}

export function reconcileChildren(container: HTMLElement, desired: HTMLElement[]): void {
  const desiredSet = new Set(desired);
  for (const child of Array.from(container.children)) {
    if (!desiredSet.has(child as HTMLElement)) {
      child.remove();
    }
  }
  for (let i = 0; i < desired.length; i++) {
    if (container.children[i] !== desired[i]) {
      container.appendChild(desired[i]);
    }
  }
}

export interface LogEntryLike {
  id: number;
  message: string;
  tone: "player" | "bot" | "system";
  badge?: string;
}

export function syncIncrementalLog(
  logEl: HTMLElement,
  entries: LogEntryLike[],
  renderedIds: Set<number>,
  reset: boolean,
  maxItems = 14,
): void {
  if (reset) {
    logEl.innerHTML = "";
    renderedIds.clear();
  }
  const recent = entries.slice(0, maxItems);
  const fresh = recent.filter((e) => !renderedIds.has(e.id)).reverse();
  for (const entry of fresh) {
    renderedIds.add(entry.id);
    const li = document.createElement("li");
    li.className = "flex items-start justify-between gap-2";

    const span = document.createElement("span");
    span.textContent = entry.message;
    span.className =
      entry.tone === "player"
        ? "text-sky-700 dark:text-sky-300"
        : entry.tone === "bot"
          ? "text-amber-700 dark:text-amber-300"
          : "text-stone-500 dark:text-slate-400";
    li.appendChild(span);

    if (entry.badge) {
      const b = document.createElement("span");
      b.className = "shrink-0 font-bold text-emerald-600 dark:text-emerald-400";
      b.textContent = entry.badge;
      li.appendChild(b);
    }
    logEl.prepend(li);
  }
  while (logEl.children.length > maxItems) {
    logEl.lastElementChild?.remove();
  }
}
