import { Pipe, PipeTransform } from '@angular/core';
import { textOn } from '../utils/color.utils';

/** `label.color | textOn`: the color of text that can be read on that background. */
@Pipe({ name: 'textOn', standalone: true })
export class TextOnPipe implements PipeTransform {
  transform(background: string | null | undefined): string {
    return textOn(background ?? '');
  }
}
