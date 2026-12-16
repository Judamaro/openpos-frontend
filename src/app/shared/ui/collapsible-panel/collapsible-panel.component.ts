// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  effect,
  input,
  model,
  viewChild,
} from '@angular/core';

let nextId = 0;

/**
 * A panel whose content (e.g. a page's filters) starts hidden behind a header button that expands and collapses it,
 * so it does not take the screen on mobile. The content stays rendered while hidden: form state is kept.
 */
@Component({
  selector: 'app-collapsible-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel collapsible" [class.open]="open()">
      <button
        #toggle
        type="button"
        class="toggle"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="contentId"
        [attr.data-testid]="testId() + '-toggle'"
        (click)="open.set(!open())"
      >
        @if (icon()) {
          <i [class]="'pi ' + icon()" aria-hidden="true"></i>
        }
        <span class="title">{{ title() }}</span>
        @if (summary() && !open()) {
          <span class="summary" [attr.data-testid]="testId() + '-summary'">{{ summary() }}</span>
        }
        <i
          class="pi chevron"
          [class.pi-chevron-down]="!open()"
          [class.pi-chevron-up]="open()"
          aria-hidden="true"
        ></i>
      </button>
      <div #content class="content" [id]="contentId" [hidden]="!open()">
        <ng-content />
      </div>
    </section>
  `,
  styles: `
    .collapsible {
      margin-bottom: 1rem;
      padding: 0;
    }
    .toggle {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      width: 100%;
      padding: 0.75rem 1rem;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      text-align: left;
      cursor: pointer;
      border-radius: inherit;
    }
    .toggle:focus-visible {
      outline: 2px solid var(--p-primary-color);
      outline-offset: -2px;
    }
    .title {
      font-weight: 600;
    }
    .summary {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--p-text-muted-color);
      font-size: 0.875rem;
    }
    .chevron {
      margin-left: auto;
    }
    .content {
      padding: 0 1rem 1rem;
    }
  `,
})
export class CollapsiblePanelComponent {
  readonly title = input.required<string>();
  /** PrimeIcons class shown before the title, e.g. `pi-filter`. */
  readonly icon = input<string>('');
  /** Shown next to the title while collapsed (e.g. the range applied). */
  readonly summary = input<string>('');
  /** Prefix of the `data-testid` of the toggle and summary. */
  readonly testId = input<string>('collapsible');
  /** Whether the content is shown; collapsed by default. */
  readonly open = model(false);

  protected readonly contentId = `collapsible-${++nextId}`;
  private readonly toggle = viewChild.required<ElementRef<HTMLButtonElement>>('toggle');
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  constructor() {
    // Collapsed with the focus inside (e.g. by submitting the filters): it moves to the header, not to the page body.
    effect(() => {
      if (this.open()) return;
      const content = this.content().nativeElement;
      if (content.contains(content.ownerDocument.activeElement))
        this.toggle().nativeElement.focus();
    });
  }
}
