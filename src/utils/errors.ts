import * as Sentry from '@sentry/vue';
import DOMPurify from 'dompurify';
import { defineComponent, h, markRaw } from 'vue';
import { i18n } from '@/modules/i18n';
import { useToast } from 'vue-toastification';
import { AxiosError } from 'axios';
import createDebug from 'debug';

const debug = createDebug('@ccu:utils:errors');

const TOAST_ALLOWED_TAGS = [
  'a',
  'b',
  'br',
  'code',
  'em',
  'i',
  'li',
  'ol',
  'p',
  'small',
  'span',
  'strong',
  'u',
  'ul',
];
const TOAST_ALLOWED_ATTR = ['href', 'target', 'title'];

const HTML_TAG_PATTERN =
  /<(?:\/?(?:b|code|em|i|li|ol|p|small|span|strong|u|ul)(?:\s+[a-z][\w-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<=>`]+))*\s*>|br\s*\/?>|a(?:\s+[a-z][\w-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<=>`]+))+\s*>|\/a\s*>)/i;

const HtmlToastContent = markRaw(
  defineComponent({
    name: 'HtmlToastContent',
    inheritAttrs: false,
    props: {
      html: {
        type: String,
        required: true,
      },
    },
    setup(props) {
      return () =>
        h('div', {
          class: 'Vue-Toastification__toast-body',
          innerHTML: props.html,
        });
    },
  }),
);

export interface HtmlToastComponentContent {
  component: typeof HtmlToastContent;
  props: { html: string };
  listeners: Record<string, never>;
}

export function sanitizeToastHtml(content: string): string {
  const sanitized = DOMPurify.sanitize(content, {
    ALLOWED_TAGS: TOAST_ALLOWED_TAGS,
    ALLOWED_ATTR: TOAST_ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
  });
  if (typeof document === 'undefined') {
    return sanitized;
  }
  const template = document.createElement('template');
  template.innerHTML = sanitized;
  for (const link of template.content.querySelectorAll(
    'a',
  ) as unknown as Iterable<HTMLAnchorElement>) {
    const target = link.getAttribute('target')?.trim().toLowerCase();
    if (target === '_blank') {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    } else {
      link.removeAttribute('target');
      link.removeAttribute('rel');
    }
  }
  return template.innerHTML;
}

export function formatToastContent<T>(
  content: T,
): T | HtmlToastComponentContent {
  if (typeof content !== 'string' || !HTML_TAG_PATTERN.test(content)) {
    return content;
  }
  return {
    component: HtmlToastContent,
    props: { html: sanitizeToastHtml(content) },
    listeners: {},
  };
}

export function formatToastBeforeCreate<T extends { content: unknown }>(
  toast: T,
): T {
  return {
    ...toast,
    content: formatToastContent(toast.content),
  };
}

const EXPECTED_AXIOS_STATUSES = new Set([400, 403, 404, 409, 422]);
const STALE_ASSET_ERROR_PATTERN =
  /preloaderror|failed to fetch dynamically imported module|importing a module script failed|is not a valid javascript mime type|unable to preload css|unexpected token '<'.*<!doctype/i;
const EXPECTED_AXIOS_MESSAGE_PATTERN = /network error|request aborted/i;
const THIRD_PARTY_SNIPPET_ERROR_PATTERN =
  /new .*InboundFilters|InboundFilters|i is undefined/;

export function shouldReportToSentry(error: any): boolean {
  const message = String(error?.message ?? error ?? '');
  if (STALE_ASSET_ERROR_PATTERN.test(message)) return false;
  if (THIRD_PARTY_SNIPPET_ERROR_PATTERN.test(message)) return false;
  if (error instanceof AxiosError) {
    if (error.code === 'ERR_CANCELED') return false;
    if (!error.response && EXPECTED_AXIOS_MESSAGE_PATTERN.test(error.message)) {
      return false;
    }
    const status = error.response?.status;
    if (status && EXPECTED_AXIOS_STATUSES.has(status)) return false;
  }
  return true;
}

export function getErrorMessage(error: any): string {
  debug('getErrorMessage %o', error);

  if (shouldReportToSentry(error)) {
    if (error instanceof AxiosError) {
      Sentry.withScope((scope) => {
        scope.setContext('axios', {
          method: error.config?.method,
          url: error.config?.url,
          baseURL: error.config?.baseURL,
          status: error.response?.status,
          responseURL: error.request?.responseURL,
        });
        Sentry.captureException(error);
      });
    } else {
      Sentry.captureException(error);
    }
  }
  const t = i18n.global.t;
  // Handle Axios errors
  if (error instanceof AxiosError) {
    if (error.response) {
      const { data, status } = error.response;
      // Handle specific status codes
      switch (status) {
        case 400: {
          debug('Handling bad request %o', { data, status });
          return handleBadRequest(data);
        }
        case 409: {
          return handleBadRequest(data);
        }
        case 404: {
          return t('info.error_404');
        }
        case 500: {
          return t('info.error_500');
        }
        default: {
          debug('Handling default case %o', { data, status });
          return (
            data?.error ??
            data?.message ??
            error.message ??
            t('info.unknown_error')
          );
        }
      }
    } else {
      // Error related to setting up the request
      debug('Fallback network error %o', error);
      return error.message ?? t('info.network_error');
    }
  }
  // Fallback for non-Axios errors
  debug('Fallback %o', error);
  return error.message ?? t('info.unknown_error');
}

function handleBadRequest(data: any): string {
  // Assuming 'data.errors' is an array of error objects
  if (data.errors && Array.isArray(data.errors)) {
    return data.errors
      .map((e: any) => {
        const field = e.field === 'non_field_errors' ? '' : `${e.field}: `;
        return `${field}${e.message}`;
      })
      .join('\n');
  }
  if (typeof data === 'string') {
    return data;
  }
  debug('Fallback bad request %o', data);
  return data.error ?? data.message ?? i18n.global.t('info.error_400');
}

export function getAndToastErrorMessage(error: any) {
  const toast = useToast();
  const message = getErrorMessage(error);
  toast.error(formatToastContent(message));
  return message;
}

export function getAndToastWarningMessage(error: any) {
  const toast = useToast();
  const message = getErrorMessage(error);
  toast.warning(formatToastContent(message));
  return message;
}
