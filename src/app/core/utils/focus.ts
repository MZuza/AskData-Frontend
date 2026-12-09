import { Injector, afterNextRender } from '@angular/core';

/**
 * Po najbliższym renderze przenosi fokus na pierwszy element pasujący do selektora
 * (np. pole z `aria-invalid="true"` albo komunikat błędu, który dopiero się pojawi).
 */
export function focusAfterRender(root: HTMLElement, selector: string, injector: Injector): void {
  afterNextRender(() => root.querySelector<HTMLElement>(selector)?.focus(), { injector });
}
