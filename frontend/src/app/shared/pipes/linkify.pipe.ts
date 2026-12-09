import { Pipe, PipeTransform } from '@angular/core';
import { ITextPart, linkify } from '../utils/links';

/** A text as plain pieces and web addresses, for a template to show the addresses as links. */
@Pipe({ name: 'linkify', standalone: true })
export class LinkifyPipe implements PipeTransform {
  transform(text: string | null | undefined): ITextPart[] {
    return linkify(text ?? '');
  }
}
