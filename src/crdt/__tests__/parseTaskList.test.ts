import { describe, expect, it } from 'vitest';
import { parseInlineSectionPrefix, parsePastedTasks } from '../parseTaskList';

describe('parsePastedTasks', () => {
  it('parses markdown, unicode, dash, and numbered bullet lists', () => {
    const input = [
      '- Apples',
      '* Bananas',
      '+ Carrots',
      '• Dates',
      '– Eggplant',
      '— Figs',
      '1. Grapes',
      '2) Honeydew',
      '(3) Iceberg lettuce',
    ].join('\n');

    expect(parsePastedTasks(input)).toEqual({
      isBulk: true,
      hadBullet: true,
      items: [
        { title: 'Apples', completed: false },
        { title: 'Bananas', completed: false },
        { title: 'Carrots', completed: false },
        { title: 'Dates', completed: false },
        { title: 'Eggplant', completed: false },
        { title: 'Figs', completed: false },
        { title: 'Grapes', completed: false },
        { title: 'Honeydew', completed: false },
        { title: 'Iceberg lettuce', completed: false },
      ],
    });
  });

  it('parses markdown and unicode checkbox markers with completed state', () => {
    const input = [
      '- [ ] Milk',
      '- [x] Eggs',
      '- [X] Butter',
      '☐ Bread',
      '☑ Coffee',
      '✅ Tea',
    ].join('\n');

    expect(parsePastedTasks(input)).toEqual({
      isBulk: true,
      hadBullet: true,
      items: [
        { title: 'Milk', completed: false },
        { title: 'Eggs', completed: true },
        { title: 'Butter', completed: true },
        { title: 'Bread', completed: false },
        { title: 'Coffee', completed: true },
        { title: 'Tea', completed: true },
      ],
    });
  });

  it('parses plain multi-line lists and skips blank or bare-bullet lines', () => {
    const input = '\r\n  Passport  \r\n-\r\n- [ ] \nCharger\n\u200b\u00a0Adapter\r\n';
    expect(parsePastedTasks(input)).toEqual({
      isBulk: true,
      hadBullet: false,
      items: [
        { title: 'Passport', completed: false },
        { title: 'Charger', completed: false },
        { title: 'Adapter', completed: false },
      ],
    });
  });

  it('splits inline • bullet chains only when the line starts with •', () => {
    expect(parsePastedTasks('• Milk • Eggs • Bread')).toEqual({
      isBulk: true,
      hadBullet: true,
      items: [
        { title: 'Milk', completed: false },
        { title: 'Eggs', completed: false },
        { title: 'Bread', completed: false },
      ],
    });

    expect(parsePastedTasks('Meeting • Room 4B')).toEqual({
      isBulk: false,
      hadBullet: false,
      items: [{ title: 'Meeting • Room 4B', completed: false }],
    });
  });

  it('distinguishes single plain text from single bullet item and preserves literals', () => {
    expect(parsePastedTasks('Oat milk')).toEqual({
      isBulk: false,
      hadBullet: false,
      items: [{ title: 'Oat milk', completed: false }],
    });

    expect(parsePastedTasks('- Sourdough')).toEqual({
      isBulk: false,
      hadBullet: true,
      items: [{ title: 'Sourdough', completed: false }],
    });

    expect(parsePastedTasks('2026-12-26')).toEqual({
      isBulk: false,
      hadBullet: false,
      items: [{ title: '2026-12-26', completed: false }],
    });

    expect(parsePastedTasks('-5C jacket')).toEqual({
      isBulk: false,
      hadBullet: false,
      items: [{ title: '-5C jacket', completed: false }],
    });

    expect(parsePastedTasks('v1.2 release notes')).toEqual({
      isBulk: false,
      hadBullet: false,
      items: [{ title: 'v1.2 release notes', completed: false }],
    });

    expect(parsePastedTasks('   \n-\n   ')).toEqual({
      isBulk: false,
      hadBullet: false,
      items: [],
    });
  });

  it('parses structured pasted lists with colon, markdown, and bold section headings', () => {
    const input = [
      'Produce:',
      '- Spinach',
      '- Carrots',
      '## Meat',
      '- [x] Ribeye',
      '**Dairy:**',
      '- Oat milk',
      'Trailing heading:',
    ].join('\n');

    expect(parsePastedTasks(input)).toEqual({
      isBulk: true,
      hadBullet: true,
      items: [
        { title: 'Spinach', completed: false, sectionTitle: 'Produce' },
        { title: 'Carrots', completed: false, sectionTitle: 'Produce' },
        { title: 'Ribeye', completed: true, sectionTitle: 'Meat' },
        { title: 'Oat milk', completed: false, sectionTitle: 'Dairy' },
        { title: 'Trailing heading:', completed: false, sectionTitle: 'Dairy' },
      ],
    });

    // URL with colon is never treated as a heading
    expect(parsePastedTasks('https://example.com:\n- Read article')).toEqual({
      isBulk: true,
      hadBullet: true,
      items: [
        { title: 'https://example.com:', completed: false },
        { title: 'Read article', completed: false },
      ],
    });
  });
});

describe('parseInlineSectionPrefix', () => {
  it('extracts valid section prefixes and ignores schemes, times, and long phrases', () => {
    expect(parseInlineSectionPrefix('Meat: Chicken thighs')).toEqual({
      sectionTitle: 'Meat',
      title: 'Chicken thighs',
    });
    expect(parseInlineSectionPrefix('Fresh Produce: Baby spinach')).toEqual({
      sectionTitle: 'Fresh Produce',
      title: 'Baby spinach',
    });
    expect(parseInlineSectionPrefix('https://example.com')).toBeNull();
    expect(parseInlineSectionPrefix('http: something')).toBeNull();
    expect(parseInlineSectionPrefix('10:30 meeting')).toBeNull();
    expect(parseInlineSectionPrefix('10: 30 meeting')).toBeNull();
    expect(parseInlineSectionPrefix('One two three four: item')).toBeNull();
    expect(parseInlineSectionPrefix('Plain item')).toBeNull();
  });
});
