import { TestBed } from '@angular/core/testing';
import { IconComponent } from './icon.component';
import { ICONS, IconName } from './icons';

const SVG = 'http://www.w3.org/2000/svg';

describe('IconComponent', () => {
  const render = (inputs: { name: IconName; size?: string | number; label?: string }) => {
    const fixture = TestBed.createComponent(IconComponent);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('svg') as SVGSVGElement;
  };

  it('draws each shape of the icon as an SVG element, with its attributes', () => {
    const svg = render({ name: 'bell' });
    expect(svg.namespaceURI).toBe(SVG);
    expect(svg.children).toHaveLength(ICONS.bell.length);
    const paths = [...svg.querySelectorAll('path')];
    expect(paths.map((path) => path.namespaceURI)).toEqual(ICONS.bell.map(() => SVG));
    expect(paths.map((path) => path.getAttribute('d'))).toEqual(ICONS.bell.map(([, attrs]) => attrs['d']));
  });

  it('draws circles, lines and rectangles too, and leaves out the attributes a shape has not got', () => {
    const tags = (name: IconName) => [...render({ name }).children].map((child) => child.tagName);
    expect(tags('info')).toEqual(ICONS.info.map(([tag]) => tag));
    expect(tags('calendar')).toEqual(ICONS.calendar.map(([tag]) => tag));
    expect(tags('ellipsis')).toEqual(ICONS.ellipsis.map(([tag]) => tag));

    const rect = render({ name: 'calendar' }).querySelector('rect')!;
    expect(rect.getAttribute('width')).toBe('18');
    expect(rect.hasAttribute('ry')).toBe(false);
  });

  it('is as big as the text around it unless it gets a size', () => {
    const svg = render({ name: 'x' });
    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual(['1em', '1em']);
    expect(render({ name: 'x', size: 48 }).getAttribute('height')).toBe('48');
  });

  it('is hidden from screen readers unless it has a label, which they then read', () => {
    const decorative = render({ name: 'x' });
    expect(decorative.getAttribute('aria-hidden')).toBe('true');
    expect(decorative.hasAttribute('role')).toBe(false);

    const labelled = render({ name: 'x', label: 'Cerrar' });
    expect(labelled.hasAttribute('aria-hidden')).toBe(false);
    expect(labelled.getAttribute('role')).toBe('img');
    expect(labelled.getAttribute('aria-label')).toBe('Cerrar');
  });
});
