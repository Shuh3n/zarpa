import { useI18n } from "../../i18n/I18n";
import { formatBytes } from "../../lib/format";
import { useState } from "react";
import { Button, Checkbox, Modal } from "../../ui";
import type { IncomingRequest } from "./incomingRequests";

export interface IncomingRequestModalProps {
  request: IncomingRequest | null;
  /** `always`: accepted and let in from now on without asking. */
  onAnswer: (id: string, accept: boolean, always: boolean) => void;
}

/**
 * Presentational: asks whether a device may send files. Closing it declines. A request
 * with no file comes from a phone that opened the page and has not picked anything yet.
 */
export function IncomingRequestModal({ request, onAnswer }: IncomingRequestModalProps) {
  const { t } = useI18n();
  const [always, setAlways] = useState(false);
  // A new question starts unticked.
  const [askedId, setAskedId] = useState(request?.id);
  if (request?.id !== askedId) {
    setAskedId(request?.id);
    setAlways(false);
  }
  const answer = (accept: boolean) => {
    if (request) onAnswer(request.id, accept, accept && always);
  };
  return (
    <Modal
      open={request !== null}
      onClose={() => answer(false)}
      title={
        !request
          ? ""
          : request.file
            ? t("incomingTitle", { from: request.from })
            : t("connectTitle", { from: request.from })
      }
      description={
        !request
          ? undefined
          : request.file
            ? t("incomingBody", { file: request.file, size: formatBytes(request.size) })
            : t("connectBody")
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => answer(false)}>
            {t("decline")}
          </Button>
          <Button onClick={() => answer(true)}>{t("accept")}</Button>
        </>
      }
    >
      {request?.deviceId && (
        <Checkbox
          label={t("alwaysAllow", { from: request.from })}
          checked={always}
          onChange={setAlways}
        />
      )}
    </Modal>
  );
}
