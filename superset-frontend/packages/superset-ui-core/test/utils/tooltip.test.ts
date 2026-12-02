/**
 * Licensed to the Apache Software Foundation (ASF) under one
 * or more contributor license agreements.  See the NOTICE file
 * distributed with this work for additional information
 * regarding copyright ownership.  The ASF licenses this file
 * to you under the Apache License, Version 2.0 (the
 * "License"); you may not use this file except in compliance
 * with the License.  You may obtain a copy of the License at
 *
 *   http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing,
 * software distributed under the License is distributed on an
 * "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY
 * KIND, either express or implied.  See the License for the
 * specific language governing permissions and limitations
 * under the License.
 */
import {
  sanitizeHtml,
  tooltipHtml,
  truncateLabel,
  TRUNCATION_MAX_CHARS,
} from '@superset-ui/core';

const TITLE_STYLE =
  'style="font-weight: 700;max-width:300px;overflow:hidden;text-overflow:ellipsis;"';
const DIVIDER_STYLE =
  'style="padding-bottom:4px;margin-bottom:4px;border-style:none none solid none;border-width:0 0 1px 0;border-color:rgba(128,128,128,0.35);"';
const TR_STYLE = 'style="opacity:0.8;"';
const TR_FOCUS_STYLE = 'style="font-weight:700;"';
const TD_TEXT_STYLE =
  'style="text-align:left;padding-left:0px;max-width:300px;overflow:hidden;text-overflow:ellipsis;"';
const TD_NUMBER_STYLE =
  'style="text-align:right;padding-left:16px;max-width:300px;overflow:hidden;text-overflow:ellipsis;"';

const data = [
  ['a', 'b', 'c'],
  ['1', '2', '3'],
];

function removeWhitespaces(text: string) {
  return text.replace(/\s/g, '');
}

test('should return a table with the given data', () => {
  const title = 'Title';
  const html = removeWhitespaces(tooltipHtml(data, title));
  const expectedHtml = removeWhitespaces(
    sanitizeHtml(`
    <div>
        <div ${DIVIDER_STYLE}><span ${TITLE_STYLE}>Title</span></div>
        <table>
            <tr ${TR_STYLE}>
                <td ${TD_TEXT_STYLE}>a</td>
                <td ${TD_NUMBER_STYLE}>b</td>
                <td ${TD_NUMBER_STYLE}>c</td>
            </tr>
            <tr ${TR_STYLE}>
                <td ${TD_TEXT_STYLE}>1</td>
                <td ${TD_NUMBER_STYLE}>2</td>
                <td ${TD_NUMBER_STYLE}>3</td>
            </tr>
        </table>
    </div>`),
  );
  expect(html).toMatch(expectedHtml);
});

test('should return a table with the given data and a focused row', () => {
  const title = 'Title';
  const focusedRow = 1;
  const html = removeWhitespaces(tooltipHtml(data, title, focusedRow));
  const expectedHtml = removeWhitespaces(
    sanitizeHtml(`
    <div>
        <div ${DIVIDER_STYLE}><span ${TITLE_STYLE}>Title</span></div>
        <table>
            <tr ${TR_STYLE}>
                <td ${TD_TEXT_STYLE}>a</td>
                <td ${TD_NUMBER_STYLE}>b</td>
                <td ${TD_NUMBER_STYLE}>c</td>
            </tr>
            <tr ${TR_FOCUS_STYLE}>
                <td ${TD_TEXT_STYLE}>1</td>
                <td ${TD_NUMBER_STYLE}>2</td>
                <td ${TD_NUMBER_STYLE}>3</td>
            </tr>
        </table>
    </div>`),
  );
  expect(html).toMatch(expectedHtml);
});

test('should return a table with no data', () => {
  const title = 'Title';
  const html = removeWhitespaces(tooltipHtml([], title));
  const expectedHtml = removeWhitespaces(
    sanitizeHtml(`
    <div>
        <div ${DIVIDER_STYLE}><span ${TITLE_STYLE}>Title</span></div>
        <table>
            <tr><td>No data</td></tr>
        </table>
    </div>`),
  );
  expect(html).toMatch(expectedHtml);
});

test('should return a table with the given data and no title', () => {
  const html = removeWhitespaces(tooltipHtml(data));
  const expectedHtml = removeWhitespaces(
    sanitizeHtml(`
    <div>
        <table>
            <tr ${TR_STYLE}>
                <td ${TD_TEXT_STYLE}>a</td>
                <td ${TD_NUMBER_STYLE}>b</td>
                <td ${TD_NUMBER_STYLE}>c</td>
            </tr>
            <tr ${TR_STYLE}>
                <td ${TD_TEXT_STYLE}>1</td>
                <td ${TD_NUMBER_STYLE}>2</td>
                <td ${TD_NUMBER_STYLE}>3</td>
            </tr>
        </table>
    </div>`),
  );
  expect(html).toMatch(expectedHtml);
});

test('should sanitize HTML input', () => {
  const title = 'Title<script>alert("message");</script>';
  const data = [
    ['<b onclick="alert(\'message\')">B message</b>', 'message2'],
    ['<img src="x" onerror="alert(\'message\');" />', '<i>Italic</i>'],
  ];

  const html = removeWhitespaces(tooltipHtml(data, title));

  const expectedHtml = removeWhitespaces(
    sanitizeHtml(`
    <div>
        <div ${DIVIDER_STYLE}><span ${TITLE_STYLE}>Titlealert("message");</span></div>
        <table>
            <tr ${TR_STYLE}>
                <td ${TD_TEXT_STYLE}><b>B message</b></td>
                <td ${TD_NUMBER_STYLE}>message2</td>
            </tr>
            <tr ${TR_STYLE}>
                <td ${TD_TEXT_STYLE}><img src="x" /></td>
                <td ${TD_NUMBER_STYLE}><i>Italic</i></td>
            </tr>
        </table>
    </div>`),
  );

  expect(html).toMatch(expectedHtml);
});

test('should preserve table styling after sanitization (fixes ECharts tooltip formatting)', () => {
  const tableWithStyles = `
    <table>
      <tr style="opacity: 0.8;">
        <td style="text-align: left; padding-left: 0px;">Label</td>
        <td style="text-align: right; padding-left: 16px;">Value</td>
      </tr>
    </table>
  `;

  // The `xss` CSS filter normalizes declarations, dropping the space after
  // each colon (e.g. `opacity: 0.8;` becomes `opacity:0.8;`) while preserving
  // the property/value pairs themselves.
  const sanitized = sanitizeHtml(tableWithStyles);
  expect(sanitized).toContain('style="opacity:0.8;"');
  expect(sanitized).toContain('style="text-align:left; padding-left:0px;"');
  expect(sanitized).toContain('style="text-align:right; padding-left:16px;"');

  const data = [
    ['Metric', 'Value'],
    ['Sales', '$1,234'],
  ];
  const html = tooltipHtml(data, 'Test Tooltip');

  expect(html).toContain('style="opacity:0.8;"');
  expect(html).toContain('text-align:left');
  expect(html).toContain('text-align:right');
  expect(html).toContain('padding-left:0px');
  expect(html).toContain('padding-left:16px');
  expect(html).toContain('max-width:300px');
});

describe('truncateLabel', () => {
  const long = 'prod-us-east-1-service-checkout-latency-p99'; // 43 chars

  test('returns text unchanged for off and end', () => {
    expect(truncateLabel(long, 'off')).toBe(long);
    expect(truncateLabel(long, 'end')).toBe(long);
  });

  test('defaults to end, which does not slice', () => {
    expect(truncateLabel(long)).toBe(long);
  });

  test('truncates the start, keeping the distinguishing suffix', () => {
    expect(truncateLabel(long, 'start')).toBe(
      '…-us-east-1-service-checkout-latency-p99',
    );
    expect(truncateLabel(long, 'start')).toHaveLength(TRUNCATION_MAX_CHARS);
  });

  test('truncates the middle, keeping both ends', () => {
    expect(truncateLabel(long, 'middle')).toBe(
      'prod-us-east-1-servi…heckout-latency-p99',
    );
    expect(truncateLabel(long, 'middle')).toHaveLength(TRUNCATION_MAX_CHARS);
  });

  test('leaves text at or under the limit untouched', () => {
    const atLimit = 'x'.repeat(TRUNCATION_MAX_CHARS);
    expect(truncateLabel(atLimit, 'start')).toBe(atLimit);
    expect(truncateLabel(atLimit, 'middle')).toBe(atLimit);
    expect(truncateLabel('short', 'start')).toBe('short');
    expect(truncateLabel('', 'middle')).toBe('');
  });

  test('truncates text one character over the limit', () => {
    const overLimit = 'x'.repeat(TRUNCATION_MAX_CHARS + 1);
    expect(truncateLabel(overLimit, 'start')).toBe(
      `…${'x'.repeat(TRUNCATION_MAX_CHARS - 1)}`,
    );
  });
});

describe('tooltipHtml truncation modes', () => {
  const rows = [['label', 'value']];

  // sanitizeHtml normalizes spacing inside style attributes, and it does so
  // differently across versions, so compare with whitespace stripped.
  const styles = (
    title: string | undefined,
    truncation?: 'off' | 'end' | 'start' | 'middle',
  ) => removeWhitespaces(tooltipHtml(rows, title, undefined, truncation));

  test('emits the 300px cap for end and for the default', () => {
    expect(styles('Title', 'end')).toContain('max-width:300px');
    expect(tooltipHtml(rows, 'Title')).toBe(
      tooltipHtml(rows, 'Title', undefined, 'end'),
    );
  });

  test('emits no truncation style for off', () => {
    const html = styles('Title', 'off');
    expect(html).not.toContain('max-width');
    expect(html).not.toContain('text-overflow');
    expect(html).not.toContain('white-space');
  });

  test.each(['start', 'middle'] as const)(
    'emits nowrap instead of a cap for %s',
    mode => {
      const html = styles('Title', mode);
      expect(html).toContain('white-space:nowrap');
      expect(html).not.toContain('max-width');
    },
  );

  test('never slices cell text itself, whatever the mode', () => {
    const longCell = 'y'.repeat(TRUNCATION_MAX_CHARS + 20);
    (['off', 'end', 'start', 'middle'] as const).forEach(mode => {
      expect(tooltipHtml([[longCell]], undefined, undefined, mode)).toContain(
        longCell,
      );
    });
  });
});

// ZetaIQ (demo review 2026-12-02): the hovered time on top, a thin divider under it, the series below.
test('the title sits above a divider', () => {
  const html = tooltipHtml(data, 'Title');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const head = doc.querySelector('div > div') as HTMLElement;
  expect(head.textContent).toBe('Title');
  expect(head.style.borderBottomStyle).toBe('solid');
  expect(head.style.borderBottomWidth).toBe('1px');
  expect(head.style.borderTopStyle).toBe('none');
  expect(head.nextElementSibling?.tagName).toBe('TABLE');
});

test('no title, no divider', () => {
  const doc = new DOMParser().parseFromString(tooltipHtml(data), 'text/html');
  expect(doc.querySelector('div > div')).toBeNull();
});

// ZetaIQ (live check 2026-12-02): sanitizeHtml drops display/width/height/background, so ECharts' series marker
// (an empty sized span) rendered as nothing and no tooltip row showed its colour. It is drawn as a coloured glyph.
test("a series marker survives sanitising as a coloured glyph", () => {
  const marker =
    '<span style="display:inline-block;margin-right:4px;border-radius:10px;width:10px;height:10px;background-color:#ff8800;"></span>';
  const doc = new DOMParser().parseFromString(
    tooltipHtml([[`${marker}fleet A`, '12']]),
    'text/html',
  );
  const swatch = doc.querySelector('td span') as HTMLElement;
  expect(swatch.textContent).toBe('●');
  expect(swatch.style.color).toBe('rgb(255, 136, 0)');
  expect(doc.querySelector('td')?.textContent).toBe('●fleet A');
});
