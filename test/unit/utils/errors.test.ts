import { AxiosError } from 'axios';
import DOMPurify from 'dompurify';
import { mount } from '@vue/test-utils';
import { describe, expect, test, vi } from 'vitest';
import {
  formatToastBeforeCreate,
  formatToastContent,
  sanitizeToastHtml,
  shouldReportToSentry,
} from '@/utils/errors';

function axiosError(message: string, status?: number) {
  return new AxiosError(
    message,
    undefined,
    {} as any,
    undefined,
    status
      ? ({
          status,
          data: {},
          statusText: '',
          headers: {},
          config: {} as any,
        } as any)
      : undefined,
  );
}

describe('utils > errors', () => {
  test('does not report expected axios client noise', () => {
    expect(shouldReportToSentry(axiosError('Network Error'))).toBe(false);
    expect(shouldReportToSentry(axiosError('Request aborted'))).toBe(false);
    expect(shouldReportToSentry(axiosError('not found', 404))).toBe(false);
  });

  test('reports server errors', () => {
    expect(shouldReportToSentry(axiosError('server failed', 500))).toBe(true);
  });

  test('does not report stale asset and third-party snippet errors', () => {
    expect(
      shouldReportToSentry(
        new Error('Unable to preload CSS for /assets/DashboardFooter.css'),
      ),
    ).toBe(false);
    expect(
      shouldReportToSentry(
        new Error('Unexpected token \'<\', "<!DOCTYPE "... is not valid JSON'),
      ),
    ).toBe(false);
    expect(
      shouldReportToSentry(
        new Error(
          "undefined is not an object (evaluating 'new i.InboundFilters')",
        ),
      ),
    ).toBe(false);
  });

  test('keeps plain text and angle-bracketed emails as plain toast strings', () => {
    expect(formatToastContent('Plain error message')).toBe(
      'Plain error message',
    );
    expect(
      formatToastContent('Jane Doe <jane@example.org> already exists'),
    ).toBe('Jane Doe <jane@example.org> already exists');
  });

  test('renders sanitized HTML toast content via Vue component and adds rel to blank links', () => {
    const sanitizeSpy = vi.spyOn(DOMPurify, 'sanitize');
    const raw =
      'Already exists. <a href="https://crisiscleanup.org/help" target="_blank">Get help</a>';
    const toast = formatToastBeforeCreate({ content: raw });

    expect(sanitizeSpy).toHaveBeenCalledWith(
      raw,
      expect.objectContaining({
        USE_PROFILES: { html: true },
        FORBID_TAGS: expect.arrayContaining(['style', 'iframe', 'form']),
        FORBID_ATTR: ['style'],
        ADD_ATTR: ['target'],
      }),
    );
    expect(typeof toast.content).toBe('object');
    const contentObj = toast.content as {
      component: any;
      props: { html: string };
    };
    const wrapper = mount(contentObj.component, { props: contentObj.props });
    const link = wrapper.find('a');
    expect(link.exists()).toBe(true);
    expect(link.attributes('href')).toBe('https://crisiscleanup.org/help');
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    sanitizeSpy.mockRestore();
  });

  test('leaves already-formatted toast components untouched', () => {
    const formatted = formatToastContent('<b>Bold</b>');
    expect(formatToastContent(formatted)).toBe(formatted);
    expect(
      sanitizeToastHtml('See <a href="/help" target="_blank">Help</a>'),
    ).toContain('rel="noopener noreferrer"');
  });
});
