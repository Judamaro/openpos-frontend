// SPDX-License-Identifier: AGPL-3.0-or-later
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CollapsiblePanelComponent } from './collapsible-panel.component';

@Component({
  imports: [CollapsiblePanelComponent],
  template: `
    <app-collapsible-panel
      title="Filtros"
      summary="2026-12-01 → 2026-12-16"
      testId="f"
      [(open)]="open"
    >
      <input data-testid="inner" />
    </app-collapsible-panel>
  `,
})
class HostComponent {
  readonly open = signal(false);
}

describe('CollapsiblePanelComponent', () => {
  it('starts collapsed with a summary and toggles its content', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const toggle = el.querySelector<HTMLButtonElement>('[data-testid="f-toggle"]')!;
    const content = el.querySelector<HTMLElement>('.content')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(content.hidden).toBe(true);
    expect(el.querySelector('[data-testid="f-summary"]')?.textContent).toContain('2026-12-01');
    expect(toggle.getAttribute('aria-controls')).toBe(content.id);

    toggle.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.open()).toBe(true);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(content.hidden).toBe(false);
    expect(el.querySelector('[data-testid="f-summary"]')).toBeNull();

    toggle.click();
    fixture.detectChanges();
    expect(content.hidden).toBe(true);
  });

  it('moves the focus to the header when it collapses with the focus inside', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLInputElement>('[data-testid="inner"]')!.focus();
    fixture.componentInstance.open.set(false); // e.g. the filters were submitted
    fixture.detectChanges();
    expect(document.activeElement).toBe(el.querySelector('[data-testid="f-toggle"]'));
    el.remove();
  });
});
