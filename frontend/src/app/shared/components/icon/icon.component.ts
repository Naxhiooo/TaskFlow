import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ICONS, IconName } from './icons';

export type { IconName } from './icons';

/**
 * An icon from Lucide, drawn as inline SVG in the current text color. By default it is as big as the text around it
 * (1em), so it sits in a line of text or a button the way an emoji did. It is decorative, hidden from screen readers,
 * unless it gets a label: give one only to an icon that is all a control shows, and leave it out when text says it.
 *
 * The shapes come from the template, never from innerHTML, so Angular's sanitizer is not bypassed.
 */
@Component({
  selector: 'app-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         stroke-linecap="round" stroke-linejoin="round" focusable="false"
         [attr.width]="size()" [attr.height]="size()" [attr.stroke-width]="strokeWidth()"
         [attr.role]="label() ? 'img' : null" [attr.aria-label]="label() || null"
         [attr.aria-hidden]="label() ? null : 'true'">
      @for (shape of shapes(); track $index) {
        @switch (shape[0]) {
          @case ('path') {
            <svg:path [attr.d]="shape[1]['d']"></svg:path>
          }
          @case ('circle') {
            <svg:circle [attr.cx]="shape[1]['cx']" [attr.cy]="shape[1]['cy']" [attr.r]="shape[1]['r']"
                        [attr.fill]="shape[1]['fill']"></svg:circle>
          }
          @case ('line') {
            <svg:line [attr.x1]="shape[1]['x1']" [attr.y1]="shape[1]['y1']"
                      [attr.x2]="shape[1]['x2']" [attr.y2]="shape[1]['y2']"></svg:line>
          }
          @case ('rect') {
            <svg:rect [attr.x]="shape[1]['x']" [attr.y]="shape[1]['y']" [attr.width]="shape[1]['width']"
                      [attr.height]="shape[1]['height']" [attr.rx]="shape[1]['rx']" [attr.ry]="shape[1]['ry']"></svg:rect>
          }
        }
      }
    </svg>
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
  /** Width and height: a CSS length, or a number of pixels. */
  readonly size = input<string | number>('1em');
  readonly strokeWidth = input<number>(2);
  /** What the icon means, read by screen readers. */
  readonly label = input<string>();

  protected readonly shapes = computed(() => ICONS[this.name()]);
}
