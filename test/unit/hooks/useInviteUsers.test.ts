import { AxiosError } from 'axios';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import useInviteUsers from '@/hooks/useInviteUsers';
import User from '@/models/User';

const toastMock = {
  error: vi.fn(),
  warning: vi.fn(),
  success: vi.fn(),
};

vi.mock('vue-toastification', () => ({
  useToast: () => toastMock,
}));

function makeAxiosError(status: number, message: string) {
  return new AxiosError(message, undefined, {} as any, undefined, {
    status,
    data: {
      errors: [{ field: 'non_field_errors', message }],
    },
    statusText: '',
    headers: {},
    config: {} as any,
  } as any);
}

describe('hooks > useInviteUsers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('handles mixed batch with existing user as warning and still completes report and success', async () => {
    const existingError = makeAxiosError(
      400,
      'User already exists. <a href="/users" target="_blank">Manage users</a>',
    );
    const inviteUser = vi.fn((email: string) => {
      if (email === 'existing@example.org') {
        return Promise.reject(existingError);
      }
      return Promise.resolve({} as any);
    });
    const sendInvitationReport = vi.fn().mockResolvedValue({} as any);
    vi.spyOn(User, 'api').mockReturnValue({
      inviteUser,
      sendInvitationReport,
    } as any);

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onClose = vi.fn();

    const { inviteUsers } = useInviteUsers();
    await inviteUsers({
      usersToInvite: [
        { tiClasses: [], text: 'existing@example.org' },
        { tiClasses: [], text: 'valid@example.org' },
      ],
      emails: 'third@example.org',
      selectedOrganization: null,
      organizationDoesNotExist: false,
      onSuccess,
      onError,
      onClose,
    });

    expect(inviteUser).toHaveBeenCalledTimes(3);
    expect(sendInvitationReport).toHaveBeenCalledTimes(1);
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    const toastArg = toastMock.warning.mock.calls[0][0];
    expect(typeof toastArg).toBe('object');
    const wrapper = mount(toastArg.component, { props: toastArg.props });
    const link = wrapper.find('a');
    expect(link.exists()).toBe(true);
    expect(link.attributes('href')).toBe('/users');
    expect(link.attributes('rel')).toBe('noopener noreferrer');
    expect(onError).not.toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  test('warns and closes modal without red error when all invitees already exist', async () => {
    const existingError = makeAxiosError(
      400,
      'User existing@example.org already exists',
    );
    const inviteUser = vi.fn().mockRejectedValue(existingError);
    const sendInvitationReport = vi.fn().mockResolvedValue({} as any);
    vi.spyOn(User, 'api').mockReturnValue({
      inviteUser,
      sendInvitationReport,
    } as any);

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onClose = vi.fn();

    const { inviteUsers } = useInviteUsers();
    await inviteUsers({
      usersToInvite: [{ tiClasses: [], text: 'existing@example.org' }],
      emails: '',
      selectedOrganization: null,
      organizationDoesNotExist: false,
      onSuccess,
      onError,
      onClose,
    });

    expect(sendInvitationReport).not.toHaveBeenCalled();
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning).toHaveBeenCalledWith(
      'User existing@example.org already exists',
    );
    expect(onError).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('calls onError and keeps modal open on unexpected server failure', async () => {
    const serverError = makeAxiosError(500, 'Internal Server Error');
    const inviteUser = vi.fn().mockRejectedValue(serverError);
    const sendInvitationReport = vi.fn().mockResolvedValue({} as any);
    vi.spyOn(User, 'api').mockReturnValue({
      inviteUser,
      sendInvitationReport,
    } as any);

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onClose = vi.fn();

    const { inviteUsers } = useInviteUsers();
    await inviteUsers({
      usersToInvite: [{ tiClasses: [], text: 'new@example.org' }],
      emails: '',
      selectedOrganization: null,
      organizationDoesNotExist: false,
      onSuccess,
      onError,
      onClose,
    });

    expect(sendInvitationReport).not.toHaveBeenCalled();
    expect(toastMock.warning).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(serverError);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('does not call onSuccess when a batch has fulfilled invites, expected errors, and an unexpected server failure', async () => {
    const existingError = makeAxiosError(
      409,
      'User already exists. <a href="https://crisiscleanup.org/help" target="_blank">Learn more</a>',
    );
    const serverError = makeAxiosError(500, 'Internal Server Error');
    const inviteUser = vi.fn((email: string) => {
      if (email === 'existing@example.org') {
        return Promise.reject(existingError);
      }
      if (email === 'fail@example.org') {
        return Promise.reject(serverError);
      }
      return Promise.resolve();
    });
    const sendInvitationReport = vi.fn(() => Promise.resolve());
    vi.spyOn(User, 'api').mockReturnValue({
      inviteUser,
      sendInvitationReport,
    } as unknown as ReturnType<typeof User.api>);

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const onClose = vi.fn();

    const { inviteUsers } = useInviteUsers();
    await inviteUsers({
      usersToInvite: [
        { tiClasses: [], text: 'ok@example.org' },
        { tiClasses: [], text: 'existing@example.org' },
        { tiClasses: [], text: 'fail@example.org' },
      ],
      emails: '',
      selectedOrganization: undefined,
      organizationDoesNotExist: false,
      onSuccess,
      onError,
      onClose,
    });

    expect(sendInvitationReport).toHaveBeenCalledTimes(1);
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(serverError);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
