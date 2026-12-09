import { LABEL_COLORS, contrast, textOn } from './color.utils';
import { PriorityLabelPipe } from '../pipes/priority-label.pipe';
import { TaskPriority } from '../interfaces/task.interface';

describe('color utils', () => {
  it('measures contrast as WCAG does', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 1);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrast('#777777', '#777777')).toBe(1);
    expect(contrast('#ffffff', '#6366f1')).toBeLessThan(4.5);   // the old primary, with white text
  });

  it('writes white on dark backgrounds and black on light ones', () => {
    expect(textOn('#1e293b')).toBe('#ffffff');
    expect(textOn('#dc2626')).toBe('#ffffff');
    expect(textOn('#f59e0b')).toBe('#000000');
    expect(textOn('#fde047')).toBe('#000000');
    expect(textOn('#ffffff')).toBe('#000000');
  });

  it('falls back to white for a color it cannot read', () => {
    expect(textOn('')).toBe('#ffffff');
    expect(textOn('red')).toBe('#ffffff');
  });

  it('reaches 4.5:1 with the text it picks, for any color a label may take', () => {
    for (let gray = 0; gray <= 255; gray += 5) {
      const hex = `#${gray.toString(16).padStart(2, '0').repeat(3)}`;
      expect(contrast(textOn(hex), hex)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('offers label colors that all reach 4.5:1 with white text', () => {
    for (const { value } of LABEL_COLORS) {
      expect(textOn(value)).toBe('#ffffff');
      expect(contrast('#ffffff', value)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('shows every priority badge with readable text', () => {
    const priorities: TaskPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
    const pipe = new PriorityLabelPipe();
    for (const priority of priorities) {
      const background = pipe.transform(priority, 'color');
      expect(contrast(textOn(background), background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
