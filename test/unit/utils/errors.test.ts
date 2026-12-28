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

  test('keeps plain text, angle-bracketed placeholders, and comparisons as plain toast strings', () => {
    const samples = [
      'Plain error message',
      'Jane Doe <jane@example.org> already exists',
      'Invalid input: <script> tags are not allowed',
      'Use <email> to invite a user',
      'Expected format: <first_name> <last_name>',
      'Value must satisfy a<b and c>d',
    ];
    for (const sample of samples) {
      expect(formatToastContent(sample)).toBe(sample);
    }
  });

  test('renders sanitized HTML toast content via Vue component with toast body class and strict allowlist', () => {
    const sanitizeSpy = vi.spyOn(DOMPurify, 'sanitize');
    const raw =
      'Already exists. <a href="https://crisiscleanup.org/help" target="_blank">Get help</a>';
    const toast = formatToastBeforeCreate({ content: raw });

    expect(sanitizeSpy).toHaveBeenCalledTimes(1);
    expect(sanitizeSpy.mock.calls[0]?.[0]).toBe(raw);
    const config = sanitizeSpy.mock.calls[0]?.[1] as {
      ALLOWED_TAGS?: string[];
      ALLOWED_ATTR?: string[];
      ALLOW_DATA_ATTR?: boolean;
    };
    expect(config.ALLOWED_TAGS).toEqual(
      expect.arrayContaining(['a', 'b', 'br', 'p']),
    );
    expect(config.ALLOWED_ATTR).toEqual(['href', 'target', 'title']);
    expect(config.ALLOW_DATA_ATTR).toBe(false);
    expect(config.ALLOWED_TAGS).not.toContain('img');
    expect(config.ALLOWED_TAGS).not.toContain('video');
    expect(config.ALLOWED_TAGS).not.toContain('audio');
    expect(config.ALLOWED_TAGS).not.toContain('area');
    expect(config.ALLOWED_TAGS).not.toContain('map');
    expect(config.ALLOWED_TAGS).not.toContain('iframe');

    expect(typeof toast.content).toBe('object');
    const contentObj = toast.content as {
      component: Parameters<typeof mount>[0];
      props: { html: string };
    };
    const wrapper = mount(contentObj.component, { props: contentObj.props });
    expect(wrapper.classes()).toContain('Vue-Toastification__toast-body');
    const link = wrapper.find('a');
    expect(link.exists()).toBe(true);
    expect(link.attributes('href')).toBe('https://crisiscleanup.org/help');
    expect(link.attributes('target')).toBe('_blank');
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    sanitizeSpy.mockRestore();
  });

  test('blocks reverse tabnabbing targets, rel=opener, area links, and external media', () => {
    const namedTarget = sanitizeToastHtml(
      'See <a href="https://evil.example" target="evilWindow">Help</a>',
    );
    expect(namedTarget).not.toContain('target=');
    expect(namedTarget).not.toContain('evilWindow');

    const popupOpener = sanitizeToastHtml(
      'See <a href="https://evil.example" target="popup" rel="opener">Help</a>',
    );
    expect(popupOpener).not.toContain('target=');
    expect(popupOpener).not.toContain('opener');

    const uppercaseBlank = sanitizeToastHtml(
      'See <a href="/help" target="_BLANK" rel="opener">Help</a>',
    );
    expect(uppercaseBlank).toContain('target="_blank"');
    expect(uppercaseBlank).toContain('rel="noopener noreferrer"');
    expect(uppercaseBlank).not.toContain('opener"');

    const areaHtml = sanitizeToastHtml(
      '<area href="https://evil.example" target="_blank">',
    );
    expect(areaHtml).not.toContain('<area');

    const externalImg = sanitizeToastHtml(
      '<img src="https://evil.example/pixel.gif" alt="track">',
    );
    expect(externalImg).not.toContain('<img');

    const externalVideo = sanitizeToastHtml(
      '<video src="https://evil.example/v.mp4" autoplay></video>',
    );
    expect(externalVideo).not.toContain('<video');
  });

  test('leaves already-formatted toast components untouched', () => {
    const formatted = formatToastContent('<b>Bold</b>');
    expect(formatToastContent(formatted)).toBe(formatted);
    expect(
      sanitizeToastHtml('See <a href="/help" target="_blank">Help</a>'),
    ).toContain('rel="noopener noreferrer"');
  });
});
