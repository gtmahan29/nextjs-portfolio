import { play } from "./sfx";
import { SPRING_PEAK } from "./motion-curve";

export const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const stagedIn = (root: HTMLElement, exclude?: string) =>
  Array.from(root.querySelectorAll<HTMLElement>("[data-beat]")).filter(n => !exclude || !n.closest(exclude));
export const entrySound = () => { if (!document.hidden) play("ui_pop", 0.2 + SPRING_PEAK); };
/** True once the section's top passes `at` of the viewport; false again only when it is fully below. */
export const entering = (el: HTMLElement, was: boolean, at = 0.7) => {
  const top = el.getBoundingClientRect().top;
  return top < innerHeight * at ? true : top > innerHeight ? false : was;
};

