import * as _ from 'lodash-es';
import type { TagInputData } from '@sipec/vue3-tags-input';
import { createTags } from '@sipec/vue3-tags-input';
import { AxiosError } from 'axios';
import User from '@/models/User';
import { EMAIL_REGEX } from '@/utils/form';
import { useToast } from 'vue-toastification';
import { i18n } from '@/modules/i18n';
import { generateUUID } from '@/utils/helpers';
import { formatToastContent, getErrorMessage } from '@/utils/errors';

interface InviteUsersProps {
  usersToInvite: TagInputData[];
  emails: string;
  selectedOrganization: any;
  organizationDoesNotExist: boolean;
  onSuccess: () => void;
  onError: (error: unknown) => void;
  onClose?: () => void;
}

function isExpectedInviteError(error: unknown): boolean {
  if (error instanceof AxiosError) {
    const status = error.response?.status;
    return status === 400 || status === 409;
  }
  return false;
}

const useInviteUsers = () => {
  const $toasted = useToast();

  const inviteUsers = async ({
    usersToInvite,
    emails,
    selectedOrganization,
    organizationDoesNotExist,
    onSuccess,
    onError,
    onClose,
  }: InviteUsersProps) => {
    let tags = _.defaultTo([...usersToInvite], []);
    try {
      if (emails) {
        const emailList = emails.match(EMAIL_REGEX);
        let extTags = _.attempt(createTags, emailList);
        if (_.isError(extTags)) {
          extTags = [];
        }

        tags = _.uniqBy([...tags, ...extTags], 'text');
      }

      if (_.isEmpty(tags)) {
        $toasted.error(i18n.global.t('inviteTeammates.provide_valid_email'));
        return;
      }

      const emailsGroup = tags.map((value) => value.text);
      const invitationUniqueKey = generateUUID();
      const results = await Promise.allSettled(
        emailsGroup.map((email) =>
          User.api().inviteUser(
            email,
            selectedOrganization,
            organizationDoesNotExist,
            invitationUniqueKey,
          ),
        ),
      );

      let fulfilledCount = 0;
      const expectedErrors: unknown[] = [];
      const unexpectedErrors: unknown[] = [];

      for (const result of results) {
        if (result.status === 'fulfilled') {
          fulfilledCount += 1;
        } else if (isExpectedInviteError(result.reason)) {
          expectedErrors.push(result.reason);
        } else {
          unexpectedErrors.push(result.reason);
        }
      }

      const warningMessages = new Set(
        expectedErrors.map((err) => getErrorMessage(err)),
      );
      for (const message of warningMessages) {
        $toasted.warning(formatToastContent(message));
      }

      if (fulfilledCount > 0) {
        try {
          await User.api().sendInvitationReport(invitationUniqueKey);
        } catch (reportError) {
          getErrorMessage(reportError);
        }
        if (unexpectedErrors.length > 0) {
          onError(unexpectedErrors[0]);
          return;
        }
        onSuccess();
        return;
      }

      if (unexpectedErrors.length > 0) {
        onError(unexpectedErrors[0]);
        return;
      }

      onClose?.();
    } catch (error) {
      onError(error);
    }
  };

  return {
    inviteUsers,
  };
};

export default useInviteUsers;
